// Header stats (brief 3.2): "N accessibility suits in Orange County in the last 12 months ·
// M against [restaurants] · K within 5 miles of you". Counted from the database only.
// Each stat carries the /v1/map/lawsuits query that shows the same records.
//
// What counts: a lawsuit row with a filed_date in the window, confidence at or above
// MIN_RECORD_CONFIDENCE and at least one source not known to be dead. The lawsuit radar
// only collects Orange County records, so the table is the OC set. "Within 5 miles"
// leaves out city-level records, whose pin sits at a city centroid (distance not real).
import { haversineMiles, MIN_RECORD_CONFIDENCE, type BusinessProfile, type BusinessType } from "@curbside/shared";
import type { DB } from "../db/index.js";

export const STATS_WINDOW_DAYS = 365;
export const STATS_RADIUS_MILES = 5;

export type MapFilter = {
  /** ISO date for /v1/map/lawsuits?since= */
  since: string;
  /** For ?type= */
  type?: BusinessType[];
  /** For ?bbox=minLng,minLat,maxLng,maxLat: the square around the circle; filter by `near` for the exact circle. */
  bbox?: [number, number, number, number];
  /** Exact radius filter the map applies on the client. */
  near?: { lat: number; lng: number; miles: number; exclude_approximate: true };
};

export type Stat = { count: number; filter: MapFilter };

export type HeaderStats = {
  window: { since: string; until: string; days: number };
  oc_last_12_months: Stat;
  /** Absent without a signed-in owner. */
  same_type?: Stat & { business_type: BusinessType };
  /** Absent without a signed-in owner, or when the business has no coordinates yet. */
  within_radius?: Stat & { miles: number };
};

type Row = { business_type: string; lat: number | null; lng: number | null; location_precision: string };

export function isoDateDaysBefore(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
}

export function bboxAround(lat: number, lng: number, miles: number): [number, number, number, number] {
  const dLat = miles / 69.0;
  const dLng = miles / (69.0 * Math.cos((lat * Math.PI) / 180));
  const r = (n: number) => Math.round(n * 1e5) / 1e5;
  return [r(lng - dLng), r(lat - dLat), r(lng + dLng), r(lat + dLat)];
}

/** `profile` undefined: signed-out caller, OC total only. */
export function headerStats(db: DB, profile: BusinessProfile | undefined, now = new Date()): HeaderStats {
  const since = isoDateDaysBefore(now, STATS_WINDOW_DAYS);
  const until = now.toISOString().slice(0, 10);
  const rows = db
    .prepare(
      `SELECT l.business_type, l.lat, l.lng, l.location_precision FROM lawsuits l
       WHERE l.filed_date IS NOT NULL AND l.filed_date >= ? AND substr(l.filed_date, 1, 10) <= ?
         AND l.confidence >= ?
         AND EXISTS (SELECT 1 FROM lawsuit_sources s WHERE s.lawsuit_id = l.id AND s.link_status != 'dead')`,
    )
    .all(since, until, MIN_RECORD_CONFIDENCE) as Row[];

  const stats: HeaderStats = {
    window: { since, until, days: STATS_WINDOW_DAYS },
    oc_last_12_months: { count: rows.length, filter: { since } },
  };
  if (!profile) return stats;
  stats.same_type = {
    business_type: profile.business_type,
    count: rows.filter((r) => r.business_type === profile.business_type).length,
    filter: { since, type: [profile.business_type] },
  };
  if (profile.lat != null && profile.lng != null) {
    const me = { lat: profile.lat, lng: profile.lng };
    const count = rows.filter(
      (r) =>
        r.location_precision !== "city" &&
        r.lat != null &&
        r.lng != null &&
        haversineMiles(me, { lat: r.lat, lng: r.lng }) <= STATS_RADIUS_MILES,
    ).length;
    stats.within_radius = {
      miles: STATS_RADIUS_MILES,
      count,
      filter: {
        since,
        bbox: bboxAround(me.lat, me.lng, STATS_RADIUS_MILES),
        near: { ...me, miles: STATS_RADIUS_MILES, exclude_approximate: true },
      },
    };
  }
  return stats;
}
