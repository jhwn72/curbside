// Lawsuit records for the map and list, from GET /v1/map/lawsuits (brief 6.3: a GeoJSON
// FeatureCollection). Each feature's properties are a LawsuitRecord; geometry is its point
// (the city centroid when location_precision is "city").
import { z } from "zod";
import {
  LawsuitRecordSchema,
  haversineMiles,
  matchingIssues,
  type BusinessProfile,
  type BusinessType,
  type IssueCategory,
  type LawsuitRecord,
} from "@curbside/shared";
import { getJson, type ApiResult } from "@/lib/api";
import type { PartialProfile } from "@/onboarding/extract";

/** API features may also carry `recency_weight` (0.1..1) and `approximate`; unknown fields come as null. */
export type MapRecord = LawsuitRecord & { coords?: [number, number]; recency_weight?: number };

type FeatureCollection = {
  type: "FeatureCollection";
  features: { type: "Feature"; geometry: { type: "Point"; coordinates: [number, number] } | null; properties: unknown }[];
};

/**
 * The map endpoint's feature properties: the shared LawsuitRecord schema minus the fields
 * the endpoint doesn't send (issues_quoted, confidence, first/last_seen; lat/lng are the geometry),
 * plus its heat weight. The endpoint sends null for unknown fields; those become undefined first.
 */
const MapFeatureProps = LawsuitRecordSchema.omit({
  issues_quoted: true,
  confidence: true,
  first_seen: true,
  last_seen: true,
  lat: true,
  lng: true,
}).extend({ recency_weight: z.number().min(0).max(1).optional() });

const nullsToUndefined = (v: unknown): unknown =>
  v === null
    ? undefined
    : Array.isArray(v)
      ? v.map(nullsToUndefined)
      : v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, nullsToUndefined(x)]))
        : v;

export async function fetchLawsuits(sinceDays: number): Promise<ApiResult<MapRecord[]>> {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString().slice(0, 10);
  const res = await getJson<FeatureCollection>(`/v1/map/lawsuits?since=${since}`);
  if (res.state !== "ok") return res;
  const features = Array.isArray(res.data?.features) ? res.data.features : [];
  const data: MapRecord[] = [];
  let rejected = 0;
  for (const f of features) {
    const parsed = MapFeatureProps.safeParse(nullsToUndefined(f?.properties));
    if (!parsed.success) {
      rejected++;
      continue;
    }
    const coords = f.geometry?.coordinates;
    data.push({ ...parsed.data, issues_quoted: [], confidence: 1, first_seen: "", last_seen: "", coords });
  }
  if (rejected && import.meta.env.DEV) console.warn(`[map] ${rejected} feature(s) failed the shared LawsuitRecord schema`);
  return { state: "ok", data };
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
  return records.filter((r) => {
    if (f.type !== "all" && r.business_type !== f.type) return false;
    if (f.issue !== "all" && !r.issues?.includes(f.issue)) return false;
    const age = ageDays(r);
    if (age !== undefined && age > f.sinceDays) return false;
    if (f.radiusMiles && you) {
      if (!r.coords || milesBetween(you, r.coords) > f.radiusMiles) return false;
    }
    if (party && !`${r.plaintiff ?? ""} ${r.plaintiff_firm ?? ""}`.toLowerCase().includes(party)) return false;
    if (f.similar) {
      if (!profile.business_type || r.business_type !== profile.business_type) return false;
      if (matchingIssues(asProfile(profile), r.issues ?? []).length === 0) return false;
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
