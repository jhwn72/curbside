import type { AlertEmailInput, AlertItem, BusinessProfile, LawsuitRecord } from "@curbside/shared";
import { BUSINESS, ISSUE, RULE_STATUS } from "./strings.ts";

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function joinList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** Formats an ISO date as "November 3, 2026". Returns undefined when it isn't a date. */
export function formatDate(iso?: string): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  // Date-only strings parse as UTC, so print in UTC or the day can shift by one.
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

/** Straight-line miles, or undefined when either location isn't known precisely. */
export function milesAway(profile: BusinessProfile, record: LawsuitRecord): number | undefined {
  if (record.location_precision === "city") return undefined;
  if (profile.lat == null || profile.lng == null || record.lat == null || record.lng == null) return undefined;
  const rad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(record.lat - profile.lat) / 2) ** 2 +
    Math.cos(rad(profile.lat)) * Math.cos(rad(record.lat)) * Math.sin(rad(record.lng - profile.lng) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(a));
}

const isLawsuit = (i: AlertItem) => i.kind === "lawsuit";

function lawsuitPhrase(records: LawsuitRecord[]): string {
  const types = new Set(records.map((r) => r.business_type));
  const label = BUSINESS[types.size === 1 ? records[0].business_type : "other"];
  const cities = new Set(records.map((r) => r.city));
  const place = cities.size === 1 ? records[0].city : "Orange County";
  // Name an issue only when every suit in the email cites it.
  const shared = records[0].issues.filter((i) => i !== "other" && records.every((r) => r.issues.includes(i)));
  const over = shared.length ? joinList(shared.slice(0, 2).map((i) => ISSUE[i])) : "accessibility";
  return records.length === 1
    ? `${capitalize(label.one)} in ${place} was sued over ${over}`
    : `${records.length} ${label.many} in ${place} were sued over ${over}`;
}

/** Subject naming the specific thing. Built only from record fields, so it can't overstate. */
export function buildSubject({ items }: AlertEmailInput): string {
  const suits = items.filter(isLawsuit).map((i) => i.record as LawsuitRecord);
  const rules = items.flatMap((i) => (i.kind === "rule" ? [i.record] : []));
  if (suits.length && rules.length) {
    return `${lawsuitPhrase(suits)}, plus ${rules.length} rule ${rules.length === 1 ? "update" : "updates"}`;
  }
  if (suits.length) return lawsuitPhrase(suits);
  if (rules.length === 1) return `${RULE_STATUS[rules[0].status]}: ${rules[0].title}`;
  if (rules.length) return `${rules.length} accessibility rule updates for your business`;
  return "Nothing new matched your business";
}
