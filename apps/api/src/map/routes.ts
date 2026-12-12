// GET /v1/map/lawsuits?bbox=&type=&issue=&since=  (brief 6.3)
// GeoJSON FeatureCollection of lawsuits that have coordinates, read straight
// from the lawsuits table. Empty table → empty collection.
//   bbox  minLng,minLat,maxLng,maxLat
//   type  one or more BusinessType, comma-separated
//   issue one or more IssueCategory, comma-separated (any match)
//   since ISO date; filed_date on or after it
import { Hono } from "hono";
import { z } from "zod";
import { BUSINESS_TYPES, ISSUE_CATEGORIES, LawsuitRecordSchema, type LawsuitRecord } from "@curbside/shared";
import { defineModule, type AppEnv } from "../modules.js";
import { sendJson, validate } from "../lib/http.js";
import { parseJson, type DB } from "../db/index.js";

const csvOf = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .transform((s) => s.split(",").map((v) => v.trim()).filter(Boolean))
    .pipe(z.array(z.enum(values)).min(1));

export const MapQuery = z.object({
  bbox: z
    .string()
    .transform((s) => s.split(",").map(Number))
    .pipe(
      z
        .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90), z.number().min(-180).max(180), z.number().min(-90).max(90)])
        .refine(([w, s, e, n]) => w <= e && s <= n, "bbox must be minLng,minLat,maxLng,maxLat"),
    )
    .optional(),
  type: csvOf(BUSINESS_TYPES).optional(),
  issue: csvOf(ISSUE_CATEGORIES).optional(),
  since: z.iso.date().optional(),
});

/**
 * Feature properties are a full shared LawsuitRecord (unknown fields are omitted, never null,
 * so clients validate with the shared schema as is), plus two map-only fields.
 */
export const FeatureProps = LawsuitRecordSchema.extend({
  /** True for city-level records placed at the city centroid ("Exact address not in source"). */
  approximate: z.boolean(),
  /** 0.1..1 for the heat layer: newer filings weigh more (24-month window). */
  recency_weight: z.number().min(0).max(1),
});

export const LawsuitFeatureCollection = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      id: z.string(),
      geometry: z.object({ type: z.literal("Point"), coordinates: z.tuple([z.number(), z.number()]) }),
      properties: FeatureProps,
    }),
  ),
});
export type LawsuitFeatureCollection = z.infer<typeof LawsuitFeatureCollection>;

type Row = {
  id: string; business_name: string; business_type: string; address: string | null; city: string;
  zip: string | null; lat: number; lng: number; location_precision: "address" | "street" | "city";
  filed_date: string | null; court: string | null; case_number: string | null; plaintiff: string | null;
  plaintiff_firm: string | null; issues: string; issues_quoted: string; laws_cited: string; outcome: string | null;
  confidence: number; first_seen: string; last_seen: string;
};
type SourceRow = { url: string; title: string; publisher: string; published_at: string | null };

/** Drops keys whose value is null or undefined (SQLite NULL = unknown = absent in the contract). */
export function omitNulls<T extends Record<string, unknown>>(o: T): { [K in keyof T]?: Exclude<T[K], null> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], null>;
  };
}

export function recencyWeight(filed: string | null, now = Date.now()): number {
  if (!filed) return 0.3;
  const days = (now - Date.parse(filed)) / 86_400_000;
  if (!Number.isFinite(days)) return 0.3;
  return Math.max(0.1, Math.min(1, 1 - days / 730));
}

export function queryLawsuitGeoJson(db: DB, q: z.output<typeof MapQuery>): LawsuitFeatureCollection {
  const where = ["l.lat IS NOT NULL", "l.lng IS NOT NULL"];
  const args: (string | number)[] = [];
  if (q.bbox) {
    const [w, s, e, n] = q.bbox;
    where.push("l.lng BETWEEN ? AND ?", "l.lat BETWEEN ? AND ?");
    args.push(w, e, s, n);
  }
  if (q.type) {
    where.push(`l.business_type IN (${q.type.map(() => "?").join(",")})`);
    args.push(...q.type);
  }
  if (q.issue) {
    where.push(`EXISTS (SELECT 1 FROM json_each(l.issues) j WHERE j.value IN (${q.issue.map(() => "?").join(",")}))`);
    args.push(...q.issue);
  }
  if (q.since) {
    where.push("l.filed_date >= ?");
    args.push(q.since);
  }
  // Only records with at least one source that isn't known dead.
  where.push("EXISTS (SELECT 1 FROM lawsuit_sources s WHERE s.lawsuit_id = l.id AND s.link_status != 'dead')");

  const rows = db
    .prepare(`SELECT l.* FROM lawsuits l WHERE ${where.join(" AND ")} ORDER BY l.filed_date DESC LIMIT 5000`)
    .all(...args) as Row[];

  const sourcesFor = db.prepare(
    `SELECT url, title, publisher, published_at FROM lawsuit_sources
     WHERE lawsuit_id = ? AND link_status != 'dead' ORDER BY added_at`,
  );
  const now = Date.now();
  return {
    type: "FeatureCollection",
    features: rows.map((r) => ({
      type: "Feature" as const,
      id: r.id,
      geometry: { type: "Point" as const, coordinates: [r.lng, r.lat] as [number, number] },
      properties: {
        ...(omitNulls({
          id: r.id,
          business_name: r.business_name,
          business_type: r.business_type,
          address: r.address,
          city: r.city,
          zip: r.zip,
          lat: r.lat,
          lng: r.lng,
          location_precision: r.location_precision,
          filed_date: r.filed_date,
          court: r.court,
          case_number: r.case_number,
          plaintiff: r.plaintiff,
          plaintiff_firm: r.plaintiff_firm,
          issues: parseJson<string[]>(r.issues, []),
          issues_quoted: parseJson<string[]>(r.issues_quoted, []),
          laws_cited: parseJson<string[]>(r.laws_cited, []),
          outcome: parseJson<LawsuitRecord["outcome"] | null>(r.outcome, null),
          confidence: r.confidence,
          first_seen: r.first_seen,
          last_seen: r.last_seen,
          sources: (sourcesFor.all(r.id) as SourceRow[]).map((src) => omitNulls(src)),
        }) as unknown as LawsuitRecord),
        approximate: r.location_precision === "city",
        recency_weight: recencyWeight(r.filed_date, now),
      },
    })),
  };
}

const router = new Hono<AppEnv>().get("/v1/map/lawsuits", validate("query", MapQuery), (c) => {
  const geo = queryLawsuitGeoJson(c.get("ctx").db, c.req.valid("query"));
  return sendJson(c, LawsuitFeatureCollection, geo, 200, "application/geo+json");
});

export default defineModule({ name: "map", router });
