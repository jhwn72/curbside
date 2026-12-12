// GET /v1/map/lawsuits?bbox=&type=&issue=&since=  (brief 6.3)
// GeoJSON FeatureCollection of lawsuits that have coordinates, read straight
// from the lawsuits table. Empty table → empty collection.
//   bbox  minLng,minLat,maxLng,maxLat
//   type  one or more BusinessType, comma-separated
//   issue one or more IssueCategory, comma-separated (any match)
//   since ISO date; filed_date on or after it
import { Hono } from "hono";
import { z } from "zod";
import type { BusinessType, IssueCategory } from "@curbside/shared";
import { defineModule, type AppEnv } from "../modules.js";
import { sendJson, validate } from "../lib/http.js";
import { parseJson, type DB } from "../db/index.js";

// Mirrors packages/shared/src/types.ts. Swap for the shared Zod enums once they land.
const BUSINESS_TYPES = [
  "restaurant", "cafe_bakery", "bar", "retail", "grocery_market", "salon_nail_spa", "medical_dental",
  "auto_service", "hotel_motel", "gym_studio", "professional_office", "gas_station", "other",
] as const satisfies readonly BusinessType[];
const ISSUES = [
  "parking", "path_of_travel", "entrance_ramp", "door_hardware", "door_width_threshold", "restroom",
  "counter_height", "dining_surfaces", "signage", "fitting_room", "pool_spa", "lodging_room", "website",
  "service_animal", "other",
] as const satisfies readonly IssueCategory[];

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
  issue: csvOf(ISSUES).optional(),
  since: z.iso.date().optional(),
});

const SourceOut = z.object({
  title: z.string(),
  url: z.url(),
  publisher: z.string(),
  published_at: z.string().nullable(),
});

const FeatureProps = z.object({
  id: z.string(),
  business_name: z.string(),
  business_type: z.enum(BUSINESS_TYPES),
  address: z.string().nullable(),
  city: z.string(),
  zip: z.string().nullable(),
  location_precision: z.enum(["address", "street", "city"]),
  /** True for city-level records placed at the city centroid ("Exact address not in source"). */
  approximate: z.boolean(),
  filed_date: z.string().nullable(),
  court: z.string().nullable(),
  case_number: z.string().nullable(),
  plaintiff: z.string().nullable(),
  plaintiff_firm: z.string().nullable(),
  issues: z.array(z.enum(ISSUES)),
  laws_cited: z.array(z.string()),
  outcome: z
    .object({ status: z.enum(["settled", "dismissed", "judgment", "pending"]), amount: z.string().optional(), source_index: z.number() })
    .nullable(),
  /** 0.1..1 for the heat layer: newer filings weigh more (24-month window). */
  recency_weight: z.number().min(0).max(1),
  sources: z.array(SourceOut).min(1),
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
  plaintiff_firm: string | null; issues: string; laws_cited: string; outcome: string | null;
};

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
        id: r.id,
        business_name: r.business_name,
        business_type: r.business_type as BusinessType,
        address: r.address,
        city: r.city,
        zip: r.zip,
        location_precision: r.location_precision,
        approximate: r.location_precision === "city",
        filed_date: r.filed_date,
        court: r.court,
        case_number: r.case_number,
        plaintiff: r.plaintiff,
        plaintiff_firm: r.plaintiff_firm,
        issues: parseJson<IssueCategory[]>(r.issues, []),
        laws_cited: parseJson<string[]>(r.laws_cited, []),
        outcome: parseJson(r.outcome, null),
        recency_weight: recencyWeight(r.filed_date, now),
        sources: sourcesFor.all(r.id) as z.infer<typeof SourceOut>[],
      },
    })),
  };
}

const router = new Hono<AppEnv>().get("/v1/map/lawsuits", validate("query", MapQuery), (c) => {
  const geo = queryLawsuitGeoJson(c.get("ctx").db, c.req.valid("query"));
  return sendJson(c, LawsuitFeatureCollection, geo, 200, "application/geo+json");
});

export default defineModule({ name: "map", router });
