import type { AlertEmailInput, BusinessProfile, LawsuitRecord } from "@curbside/shared";
import { matchLocale, STRINGS } from "./strings";
import type { SuitGroup, WrittenDate } from "./strings/types";

/** Writes an ISO date in a language, such as "November 3, 2026". Returns undefined when it isn't a date. */
export function writeDate(iso: string | undefined, tag: string): WrittenDate | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  // "2026" and "2026-11" parse as the 1st. Show only what the source gave, never a made-up day.
  const day = !/^\d{4}(-\d{2})?$/.test(iso);
  return {
    day,
    text: date.toLocaleDateString(tag, {
      year: "numeric",
      month: iso.length > 4 ? "long" : undefined,
      day: day ? "numeric" : undefined,
      // Date-only strings parse as UTC, so print in UTC or the day can shift by one.
      timeZone: "UTC",
    }),
  };
}

/** Straight-line miles, or undefined unless both addresses are known exactly. */
export function milesAway(profile: BusinessProfile, record: LawsuitRecord): number | undefined {
  if (record.location_precision !== "address") return undefined;
  if (profile.lat == null || profile.lng == null || record.lat == null || record.lng == null) return undefined;
  const rad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(record.lat - profile.lat) / 2) ** 2 +
    Math.cos(rad(profile.lat)) * Math.cos(rad(record.lat)) * Math.sin(rad(record.lng - profile.lng) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(a));
}

function summarize(records: LawsuitRecord[]): SuitGroup {
  const [first] = records;
  return {
    count: records.length,
    type: records.every((r) => r.business_type === first.business_type) ? first.business_type : "other",
    city: records.every((r) => r.city === first.city) ? first.city : undefined,
    // Name an issue only when every suit in the email cites it.
    issues: first.issues.filter((i) => i !== "other" && records.every((r) => r.issues.includes(i))).slice(0, 2),
  };
}

/** Subject naming the specific thing. Built only from record fields, so it can't overstate. */
export function buildSubject({ items, profile }: AlertEmailInput): string {
  const t = STRINGS[matchLocale(profile.owner_language)];
  const suits = items.flatMap((i) => (i.kind === "lawsuit" ? [i.record] : []));
  const rules = items.flatMap((i) => (i.kind === "rule" ? [i.record] : []));
  if (suits.length && rules.length) return t.suitAndRuleSubject(summarize(suits), rules.length);
  if (suits.length) return t.suitSubject(summarize(suits));
  if (rules.length === 1) return `${t.ruleStatus[rules[0].status]}: ${rules[0].title}`;
  if (rules.length) return t.rulesSubject(rules.length);
  return t.nothingSubject;
}
