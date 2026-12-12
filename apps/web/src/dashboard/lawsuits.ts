// Lawsuit records for the map and list, from GET /v1/map/lawsuits (brief 6.3: a GeoJSON
// FeatureCollection). Each feature's properties are a LawsuitRecord; geometry is its point
// (the city centroid when location_precision is "city").
import type { BusinessType, IssueCategory, LawsuitRecord } from "@curbside/shared";
import { getJson, type ApiResult } from "@/lib/api";
import type { PartialProfile } from "@/onboarding/extract";

/** API features may also carry `recency_weight` (0.1..1) and `approximate`; unknown fields come as null. */
export type MapRecord = LawsuitRecord & { coords?: [number, number]; recency_weight?: number };

type FeatureCollection = {
  type: "FeatureCollection";
  features: { type: "Feature"; geometry: { type: "Point"; coordinates: [number, number] } | null; properties: LawsuitRecord }[];
};

export async function fetchLawsuits(sinceDays: number): Promise<ApiResult<MapRecord[]>> {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString().slice(0, 10);
  const res = await getJson<FeatureCollection>(`/v1/map/lawsuits?since=${since}`);
  if (res.state !== "ok") return res;
  const features = Array.isArray(res.data?.features) ? res.data.features : [];
  return {
    state: "ok",
    data: features
      .filter((f) => f?.properties?.id && f.properties.business_name)
      .map((f) => {
        const p = f.properties;
        const coords =
          f.geometry?.coordinates ?? (p.lng != null && p.lat != null ? ([p.lng, p.lat] as [number, number]) : undefined);
        return { ...p, coords };
      }),
  };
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

export function milesBetween(a: [number, number], b: [number, number]): number {
  const R = 3958.8;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Which cited issues match something the owner told us they have (brief 5.1 mapping).
 * Mirrors the shared taxonomy's ISSUE_FEATURE_MAP; switch to it once packages/shared exports it.
 * Only an explicit yes counts; unknown never matches.
 */
export function profileHasFeatureFor(p: PartialProfile, issue: IssueCategory): boolean {
  const f = p.facility ?? {};
  switch (issue) {
    case "parking":
      return f.customer_parking?.has_lot === true;
    case "restroom":
      return f.customer_restroom === true;
    case "website":
      return !!p.online?.website_url;
    case "path_of_travel":
      return f.seating?.outdoor_seating === true;
    case "dining_surfaces":
      return f.seating?.outdoor_seating === true || (f.seating?.indoor_seats ?? 0) > 0;
    case "entrance_ramp":
      return f.entrance?.steps === true || f.entrance?.ramp === true;
    case "counter_height":
      return f.sales_counter === true || f.seating?.counter_service === true;
    case "fitting_room":
      return f.fitting_rooms === true;
    case "pool_spa":
      return f.pool_or_spa === true;
    case "lodging_room":
      return (f.lodging_rooms ?? 0) > 0;
    default:
      return false;
  }
}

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
      if (!r.issues?.some((i) => profileHasFeatureFor(profile, i))) return false;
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
