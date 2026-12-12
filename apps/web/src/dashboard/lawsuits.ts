// Lawsuit records for the map and list, from GET /v1/map/lawsuits (brief 6.3: a GeoJSON
// FeatureCollection). Each feature's properties are a LawsuitRecord; geometry is its point
// (the city centroid when location_precision is "city").
import { z } from "zod";
import {
  LawsuitRecordSchema,
  haversineMiles,
  scoreLawsuit,
  type BusinessProfile,
  type BusinessType,
  type IssueCategory,
  type LawsuitRecord,
} from "@curbside/shared";
import { getJson, type ApiResult } from "@/lib/api";
import type { PartialProfile } from "@/onboarding/extract";

/** A shared LawsuitRecord plus the map-only fields the endpoint adds. */
export type MapRecord = LawsuitRecord & { coords?: [number, number]; recency_weight?: number; approximate?: boolean };

type FeatureCollection = {
  type: "FeatureCollection";
  features: { type: "Feature"; geometry: { type: "Point"; coordinates: [number, number] } | null; properties: unknown }[];
};

/**
 * Each feature's properties: a full shared LawsuitRecord (the API omits unknown fields, never
 * sends null) plus `approximate` and `recency_weight`.
 */
export const MapFeatureProps = LawsuitRecordSchema.extend({
  approximate: z.boolean().optional(),
  recency_weight: z.number().min(0).max(1).optional(),
});

export function parseFeatures(fc: FeatureCollection | undefined): { records: MapRecord[]; rejected: number } {
  const features = Array.isArray(fc?.features) ? fc.features : [];
  const records: MapRecord[] = [];
  let rejected = 0;
  for (const f of features) {
    const parsed = MapFeatureProps.safeParse(f?.properties);
    if (!parsed.success) {
      rejected++;
      continue;
    }
    records.push({ ...parsed.data, coords: f.geometry?.coordinates });
  }
  return { records, rejected };
}

export async function fetchLawsuits(sinceDays: number): Promise<ApiResult<MapRecord[]>> {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString().slice(0, 10);
  const res = await getJson<FeatureCollection>(`/v1/map/lawsuits?since=${since}`);
  if (res.state !== "ok") return res;
  const { records, rejected } = parseFeatures(res.data);
  if (rejected && import.meta.env.DEV) console.warn(`[map] ${rejected} feature(s) failed the shared LawsuitRecord schema`);
  return { state: "ok", data: records };
}

export type Filters = {
  type: BusinessType | "all";
  issue: IssueCategory | "all";
  sinceDays: 90 | 365 | 730;
  radiusMiles: 0 | 1 | 3 | 5 | 10; // 0 = anywhere
  party: string;
  similar: boolean;
};

export const ageDays = (r: LawsuitRecord): number | undefined => {
  const d = r.filed_date ?? r.first_seen;
  if (!d) return undefined;
  const ms = Date.now() - new Date(d).getTime();
  return Number.isFinite(ms) ? ms / 86_400_000 : undefined;
};

/** Heat weight by recency: 1 for today, fading to 0.15 at 24 months (brief 3.2). */
export const recencyWeight = (r: MapRecord) => {
  if (typeof r.recency_weight === "number") return r.recency_weight;
  const a = ageDays(r);
  return a === undefined ? 0.3 : Math.max(0.15, 1 - a / 730);
};

/**
 * "Recent" (amber on the map) = filed in the last 12 months. This cut-off is a placeholder
 * choice; the brief only says amber is for recent suits.
 */
export const isRecent = (r: LawsuitRecord) => (ageDays(r) ?? Infinity) <= 365;

/** Miles between two [lng, lat] points (shared haversine). */
export const milesBetween = (a: [number, number], b: [number, number]) =>
  haversineMiles({ lng: a[0], lat: a[1] }, { lng: b[0], lat: b[1] });

/** The shared matcher needs facility/online objects; a partial profile may not have them yet. */
const asProfile = (p: PartialProfile) =>
  ({ ...p, facility: p.facility ?? {}, online: p.online ?? {} }) as BusinessProfile;

export function youCoords(p: PartialProfile): [number, number] | undefined {
  return p.lat != null && p.lng != null ? [p.lng, p.lat] : undefined;
}

export function applyFilters(records: MapRecord[], f: Filters, profile: PartialProfile): MapRecord[] {
  const you = youCoords(profile);
  const party = f.party.trim().toLowerCase();
  const now = new Date();
  return records.filter((r) => {
    if (f.type !== "all" && r.business_type !== f.type) return false;
    if (f.issue !== "all" && !r.issues?.includes(f.issue)) return false;
    const age = ageDays(r);
    if (age !== undefined && age > f.sinceDays) return false;
    if (f.radiusMiles && you) {
      // A city-level record sits at the city centroid, so its distance isn't real (same rule as /v1/stats).
      if (r.location_precision === "city" || !r.coords || milesBetween(you, r.coords) > f.radiusMiles) return false;
    }
    if (party && !`${r.plaintiff ?? ""} ${r.plaintiff_firm ?? ""}`.toLowerCase().includes(party)) return false;
    if (f.similar) {
      // Brief 3.2: same business type, and at least one cited issue maps to a feature the owner has,
      // read from the shared relevance score so the map agrees with matching and alerts.
      if (!profile.business_type || r.business_type !== profile.business_type) return false;
      if (scoreLawsuit(asProfile(profile), r, { now }).matched_issues.length === 0) return false;
    }
    return true;
  });
}

/** Approximate circle (for city-precision records' dashed outline). */
export function circlePolygon(center: [number, number], miles: number, steps = 48): [number, number][] {
  const [lng, lat] = center;
  const dLat = miles / 69;
  const dLng = miles / (69 * Math.cos((lat * Math.PI) / 180));
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    pts.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return pts;
}
