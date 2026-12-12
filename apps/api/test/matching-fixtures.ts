// Test-only builders for the matching tests. Everything here is synthetic and obviously so
// ("Test Shop A", example.test URLs, "Testville"): not lawsuits, rules or costs, and never shipped as data.
import type { BusinessProfile, LawsuitRecord, RuleChange } from "@curbside/shared";
import type { DB } from "../src/db/index.js";
import type { AppContext } from "../src/context.js";
import { SESSION_COOKIE, sessionToken } from "../src/onboarding/session.js";

/** Headers carrying a real signed onboarding session for `profileId`. */
export function bearer(ctx: AppContext, profileId = "biz-test-1"): Record<string, string> {
  return { authorization: `Bearer ${sessionToken(ctx.env, profileId)}` };
}

/** The same session as the HttpOnly cookie the browser sends. */
export function sessionCookie(ctx: AppContext, profileId = "biz-test-1"): Record<string, string> {
  return { cookie: `${SESSION_COOKIE}=${sessionToken(ctx.env, profileId)}` };
}

export const NOW = new Date("2026-12-01T12:00:00Z");
/** Owner location used by most tests. 0.0145 degrees of latitude is about 1 mile. */
export const HOME = { lat: 33.7, lng: -117.9 };
export const MILE = 1 / 69;

export function daysAgo(n: number): string {
  return new Date(NOW.getTime() - n * 86_400_000).toISOString().slice(0, 10);
}

export function profile(over: Partial<BusinessProfile> = {}, facility: Partial<BusinessProfile["facility"]> = {}): BusinessProfile {
  return {
    id: "biz-test-1",
    name: "Test Owner Shop",
    business_type: "restaurant",
    city: "Testville",
    lat: HOME.lat,
    lng: HOME.lng,
    facility: { customer_parking: { has_lot: true, spaces: 12 }, customer_restroom: true, ...facility },
    online: {},
    languages: ["en"],
    owner_language: "en",
    source_quotes: {},
    confidence: {},
    ...over,
  };
}

let n = 0;
export function lawsuit(over: Partial<LawsuitRecord> = {}): LawsuitRecord {
  n++;
  return {
    id: `suit-test-${n}`,
    business_name: `Test Shop ${n}`,
    business_type: "restaurant",
    city: "Testville",
    lat: HOME.lat + 0.5 * MILE,
    lng: HOME.lng,
    location_precision: "address",
    filed_date: daysAgo(20),
    issues: ["parking"],
    issues_quoted: [],
    laws_cited: [],
    sources: [{ title: `Test source ${n}`, url: `https://example.test/suit/${n}`, publisher: "example.test" }],
    confidence: 0.9,
    first_seen: NOW.toISOString(),
    last_seen: NOW.toISOString(),
    ...over,
  };
}

export function rule(over: Partial<RuleChange> = {}): RuleChange {
  n++;
  return {
    id: `rule-test-${n}`,
    title: `Test rule ${n}`,
    jurisdiction: "california",
    kind: "amendment",
    status: "effective",
    summary_plain: "Test summary.",
    affects_business_types: ["restaurant"],
    affects_features: ["parking"],
    sources: [{ title: `Test rule source ${n}`, url: `https://example.test/rule/${n}`, publisher: "example.test" }],
    confidence: 0.9,
    ...over,
  };
}

export function insertBusiness(db: DB, p: BusinessProfile): void {
  db.prepare(
    `INSERT INTO businesses (id, profile, business_type, city, lat, lng, owner_language, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT (id) DO UPDATE SET profile = excluded.profile, updated_at = excluded.updated_at`,
  ).run(p.id, JSON.stringify(p), p.business_type, p.city ?? null, p.lat ?? null, p.lng ?? null, p.owner_language);
}

export function insertLawsuit(db: DB, r: LawsuitRecord, linkStatus: "ok" | "dead" | "unchecked" = "ok"): LawsuitRecord {
  db.prepare(
    `INSERT INTO lawsuits (id, business_name, business_type, address, city, zip, lat, lng, location_precision,
       filed_date, court, case_number, plaintiff, plaintiff_firm, issues, issues_quoted, laws_cited, outcome,
       confidence, first_seen, last_seen)
     VALUES (@id, @business_name, @business_type, @address, @city, @zip, @lat, @lng, @location_precision,
       @filed_date, @court, @case_number, @plaintiff, @plaintiff_firm, @issues, @issues_quoted, @laws_cited, @outcome,
       @confidence, @first_seen, @last_seen)`,
  ).run({
    address: null, zip: null, court: null, case_number: null, plaintiff: null, plaintiff_firm: null,
    ...r,
    lat: r.lat ?? null,
    lng: r.lng ?? null,
    filed_date: r.filed_date ?? null,
    issues: JSON.stringify(r.issues),
    issues_quoted: JSON.stringify(r.issues_quoted),
    laws_cited: JSON.stringify(r.laws_cited),
    outcome: r.outcome ? JSON.stringify(r.outcome) : null,
    sources: undefined,
  } as Record<string, unknown>);
  for (const s of r.sources) {
    db.prepare("INSERT INTO lawsuit_sources (lawsuit_id, url, title, publisher, link_status) VALUES (?, ?, ?, ?, ?)").run(
      r.id, s.url, s.title, s.publisher, linkStatus,
    );
  }
  return r;
}

export function insertRule(db: DB, r: RuleChange): RuleChange {
  db.prepare(
    "INSERT INTO rule_changes (id, title, jurisdiction, kind, status, record, confidence) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(r.id, r.title, r.jurisdiction, r.kind, r.status, JSON.stringify(r), r.confidence);
  return r;
}
