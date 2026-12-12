// Relevance scoring (brief 5.1). Deterministic, pure, no LLM, no I/O, no clock:
// the caller passes `now` so results are reproducible.
import { isRelatedType, matchingIssues } from "./taxonomy";
import type { BusinessProfile, IssueCategory, LawsuitRecord, RuleChange } from "./types";

/** Score at or above which a lawsuit or rule change goes out as an instant alert. */
export const INSTANT_ALERT_THRESHOLD = 60;
/** Score at or above which an item goes into the weekly summary. */
export const WEEKLY_SUMMARY_THRESHOLD = 35;
/** The dashboard "Near you" list shows this many top-scored records regardless of threshold. */
export const NEAR_YOU_COUNT = 5;

/** Point values from brief 5.1, exported so UI and tests can explain a score. */
export const SCORE_POINTS = {
  sameType: 35,
  relatedType: 20,
  within1Mile: 25,
  within3Miles: 15,
  within5Miles: 8,
  sameCity: 5,
  perMatchingIssue: 12,
  maxMatchingIssues: 36,
  filedLast30Days: 10,
  filedLast90Days: 5,
  activeFirm: 10,
  /** Suits by the same firm in the owner's city in the last 90 days that count as active. */
  activeFirmMinSuits: 3,
} as const;

/** Rule-change points (brief 5.1: "type and feature overlap plus jurisdiction match"). */
export const RULE_SCORE_POINTS = {
  /** The rule names the owner's business type. */
  sameType: 35,
  /** The rule names a related type. */
  relatedType: 15,
  /** The rule applies to all business types. */
  allTypes: 15,
  perMatchingIssue: 12,
  maxMatchingIssues: 36,
  /** Local rule for the owner's own city. */
  sameCityJurisdiction: 25,
  /** Federal or California rule (applies everywhere in OC). */
  stateOrFederal: 15,
} as const;

const EARTH_RADIUS_MILES = 3958.8;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Great-circle distance in miles. */
export function haversineMiles(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Case- and whitespace-insensitive city comparison. False if either side is missing. */
export function sameCity(a: string | undefined | null, b: string | undefined | null): boolean {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  return Boolean(a && b) && norm(a!) === norm(b!);
}

/** Whole days elapsed from an ISO date to `now` (rounded down); undefined if missing or unparseable. */
function daysSince(iso: string | undefined, now: Date): number | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return undefined;
  return Math.floor((now.getTime() - t) / DAY_MS);
}

/**
 * Counts suits per plaintiff firm in `city` filed in the 90 days before `now`.
 * Pass the result as `ScoreContext.firmSuitsInOwnerCity`. Computed from records only (brief 4.1).
 */
export function countFirmSuitsInCity(
  records: readonly LawsuitRecord[],
  city: string,
  now: Date,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of records) {
    if (!r.plaintiff_firm || !sameCity(r.city, city)) continue;
    const d = daysSince(r.filed_date, now);
    if (d === undefined || d < -1 || d > 90) continue;
    counts[r.plaintiff_firm] = (counts[r.plaintiff_firm] ?? 0) + 1;
  }
  return counts;
}

export type ScoreContext = {
  /** Reference time for recency. Required so scoring stays pure. */
  now: Date;
  /** Suits per firm in the owner's city in the last 90 days, from countFirmSuitsInCity. */
  firmSuitsInOwnerCity?: Record<string, number>;
};

export type LawsuitScore = {
  /** 0 to 100. */
  score: number;
  breakdown: { type: number; distance: number; issues: number; recency: number; firm: number };
  /** Cited issues that match a feature the owner has. Use these for "why it matters". */
  matched_issues: IssueCategory[];
  /** Miles between owner and record when both have coordinates. */
  distance_miles?: number;
};

export type AlertTier = "instant" | "weekly" | "none";

export function alertTier(score: number): AlertTier {
  if (score >= INSTANT_ALERT_THRESHOLD) return "instant";
  if (score >= WEEKLY_SUMMARY_THRESHOLD) return "weekly";
  return "none";
}

function distancePoints(
  profile: BusinessProfile,
  record: LawsuitRecord,
): { points: number; miles?: number } {
  const cityMatch = sameCity(profile.city, record.city);
  const cityPoints = cityMatch ? SCORE_POINTS.sameCity : 0;
  let tierPoints = 0;
  let miles: number | undefined;
  if (profile.lat != null && profile.lng != null && record.lat != null && record.lng != null) {
    miles = haversineMiles({ lat: profile.lat, lng: profile.lng }, { lat: record.lat, lng: record.lng });
    tierPoints =
      miles <= 1 ? SCORE_POINTS.within1Mile
      : miles <= 3 ? SCORE_POINTS.within3Miles
      : miles <= 5 ? SCORE_POINTS.within5Miles
      : 0;
  }
  let points = Math.max(tierPoints, cityPoints);
  // City-precision pins sit at a city centroid, so their distance is not real:
  // cap distance points at the same-city value.
  if (record.location_precision === "city") points = Math.min(points, SCORE_POINTS.sameCity);
  return { points, miles };
}

/** Relevance of a lawsuit record to a business profile, 0 to 100 (brief 5.1). */
export function scoreLawsuit(
  profile: BusinessProfile,
  record: LawsuitRecord,
  ctx: ScoreContext,
): LawsuitScore {
  const type =
    profile.business_type === record.business_type ? SCORE_POINTS.sameType
    : isRelatedType(profile.business_type, record.business_type) ? SCORE_POINTS.relatedType
    : 0;

  const { points: distance, miles } = distancePoints(profile, record);

  const matched = matchingIssues(profile, record.issues);
  const issues = Math.min(matched.length * SCORE_POINTS.perMatchingIssue, SCORE_POINTS.maxMatchingIssues);

  const age = daysSince(record.filed_date, ctx.now);
  // Allow one day of clock or timezone skew for records dated "today".
  const recency =
    age === undefined || age < -1 ? 0
    : age <= 30 ? SCORE_POINTS.filedLast30Days
    : age <= 90 ? SCORE_POINTS.filedLast90Days
    : 0;

  const firmCount = record.plaintiff_firm ? (ctx.firmSuitsInOwnerCity?.[record.plaintiff_firm] ?? 0) : 0;
  const firm = firmCount >= SCORE_POINTS.activeFirmMinSuits ? SCORE_POINTS.activeFirm : 0;

  const score = Math.min(100, type + distance + issues + recency + firm);
  return {
    score,
    breakdown: { type, distance, issues, recency, firm },
    matched_issues: matched,
    ...(miles !== undefined ? { distance_miles: miles } : {}),
  };
}

export type RuleScore = {
  /** 0 to 100. Always 0 when the rule's jurisdiction doesn't cover the owner. */
  score: number;
  breakdown: { type: number; issues: number; jurisdiction: number };
  matched_issues: IssueCategory[];
  /** False when the rule is local to a different city. */
  applies: boolean;
};

/** Relevance of a rule change to a business profile, 0 to 100. */
export function scoreRuleChange(profile: BusinessProfile, rule: RuleChange): RuleScore {
  const j = rule.jurisdiction.trim().toLowerCase();
  const statewide = j === "federal" || j === "california";
  const local = !statewide && sameCity(rule.jurisdiction, profile.city);
  const matched = matchingIssues(profile, rule.affects_features);
  if (!statewide && !local) {
    return { score: 0, breakdown: { type: 0, issues: 0, jurisdiction: 0 }, matched_issues: matched, applies: false };
  }
  const jurisdiction = local ? RULE_SCORE_POINTS.sameCityJurisdiction : RULE_SCORE_POINTS.stateOrFederal;

  const types = rule.affects_business_types;
  const type =
    types === "all" ? RULE_SCORE_POINTS.allTypes
    : types.includes(profile.business_type) ? RULE_SCORE_POINTS.sameType
    : types.some((t) => isRelatedType(profile.business_type, t)) ? RULE_SCORE_POINTS.relatedType
    : 0;

  const issues = Math.min(matched.length * RULE_SCORE_POINTS.perMatchingIssue, RULE_SCORE_POINTS.maxMatchingIssues);
  return {
    score: Math.min(100, type + issues + jurisdiction),
    breakdown: { type, issues, jurisdiction },
    matched_issues: matched,
    applies: true,
  };
}

/**
 * Alert tier for a rule change. Only passed, effective and program_open changes can be instant
 * (brief 4.2); proposed ones go to the weekly summary at most, labeled "Proposed, not law yet".
 */
export function ruleAlertTier(rule: RuleChange, score: number): AlertTier {
  const tier = alertTier(score);
  return tier === "instant" && rule.status === "proposed" ? "weekly" : tier;
}
