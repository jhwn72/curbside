// Unit-test inputs only. Every profile and record below is a synthetic test input built
// in this file; none is a real business or lawsuit, and none ships as data.
import { describe, expect, it } from "vitest";
import {
  INSTANT_ALERT_THRESHOLD,
  WEEKLY_SUMMARY_THRESHOLD,
  alertTier,
  countFirmSuitsInCity,
  haversineMiles,
  ruleAlertTier,
  scoreLawsuit,
  scoreRuleChange,
} from "../src/scoring";
import { BusinessProfileSchema, LawsuitRecordSchema, RuleChangeSchema } from "../src/schemas";
import type { BusinessProfile, LawsuitRecord, RuleChange } from "../src/types";

const NOW = new Date("2026-12-12T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString().slice(0, 10);
const HOME = { lat: 33.75, lng: -117.99 };
/** A point `miles` due north of HOME. */
const north = (miles: number) => ({ lat: HOME.lat + miles / 69.09, lng: HOME.lng });

function profile(over: Partial<BusinessProfile> = {}): BusinessProfile {
  return BusinessProfileSchema.parse({
    id: "test-profile",
    business_type: "restaurant",
    ...HOME,
    city: "Westminster",
    facility: {
      customer_parking: { has_lot: true, spaces: 12 },
      customer_restroom: true,
      seating: { indoor_seats: 40, outdoor_seating: false },
    },
    online: { website_url: "https://example.com" },
    languages: ["vi", "en"],
    owner_language: "vi",
    source_quotes: {},
    confidence: {},
    ...over,
  });
}

function record(over: Partial<LawsuitRecord> = {}): LawsuitRecord {
  return LawsuitRecordSchema.parse({
    id: "test-record",
    business_name: "Synthetic test business",
    business_type: "restaurant",
    city: "Westminster",
    ...north(0.5),
    location_precision: "address",
    filed_date: daysAgo(200),
    issues: [],
    issues_quoted: [],
    laws_cited: [],
    sources: [{ title: "Test source", url: "https://example.com/test", publisher: "Test" }],
    confidence: 0.9,
    first_seen: daysAgo(10),
    last_seen: daysAgo(1),
    ...over,
  });
}

function rule(over: Partial<RuleChange> = {}): RuleChange {
  return RuleChangeSchema.parse({
    id: "test-rule",
    title: "Synthetic test rule",
    jurisdiction: "california",
    kind: "amendment",
    status: "effective",
    summary_plain: "Test",
    affects_business_types: "all",
    affects_features: [],
    sources: [{ title: "Test source", url: "https://example.com/rule", publisher: "Test" }],
    confidence: 0.9,
    ...over,
  });
}

const score = (p: BusinessProfile, r: LawsuitRecord, firms?: Record<string, number>) =>
  scoreLawsuit(p, r, { now: NOW, firmSuitsInOwnerCity: firms });

describe("haversineMiles", () => {
  it("is 0 for the same point and symmetric", () => {
    expect(haversineMiles(HOME, HOME)).toBe(0);
    expect(haversineMiles(HOME, north(2))).toBeCloseTo(haversineMiles(north(2), HOME), 9);
  });
  it("matches a known distance (Westminster to Santa Ana, about 8 miles)", () => {
    const d = haversineMiles({ lat: 33.7592, lng: -117.9897 }, { lat: 33.7455, lng: -117.8677 });
    expect(d).toBeGreaterThan(6.5);
    expect(d).toBeLessThan(7.5);
  });
});

describe("scoreLawsuit: business type", () => {
  it("same type +35, related +20, unrelated 0", () => {
    const far = { ...north(20), city: "Fullerton" };
    expect(score(profile(), record({ ...far, business_type: "restaurant" })).breakdown.type).toBe(35);
    expect(score(profile(), record({ ...far, business_type: "cafe_bakery" })).breakdown.type).toBe(20);
    expect(score(profile(), record({ ...far, business_type: "auto_service" })).breakdown.type).toBe(0);
  });
});

describe("scoreLawsuit: distance tiers", () => {
  const d = (miles: number, city = "Westminster") =>
    score(profile(), record({ ...north(miles), city })).breakdown.distance;
  it("within 1 mile +25, 3 miles +15, 5 miles +8", () => {
    expect(d(0)).toBe(25);
    expect(d(0.99)).toBe(25);
    expect(d(1.01)).toBe(15);
    expect(d(2.99)).toBe(15);
    expect(d(3.01)).toBe(8);
    expect(d(4.99)).toBe(8);
  });
  it("beyond 5 miles: same city +5, other city 0", () => {
    expect(d(5.01)).toBe(5);
    expect(d(5.01, "Irvine")).toBe(0);
  });
  it("same city without coordinates still gets +5; city match ignores case and spacing", () => {
    const r = record({ lat: undefined, lng: undefined, city: "  westminster " });
    expect(score(profile(), r).breakdown.distance).toBe(5);
    expect(score(profile({ lat: undefined, lng: undefined }), record()).breakdown.distance).toBe(5);
  });
  it("city-precision records are capped at the same-city value", () => {
    expect(score(profile(), record({ ...north(0.2), location_precision: "city" })).breakdown.distance).toBe(5);
    // Close centroid in a neighboring city: capped to 5, never 25.
    expect(
      score(profile(), record({ ...north(0.2), city: "Garden Grove", location_precision: "city" })).breakdown.distance,
    ).toBe(5);
  });
  it("reports distance_miles only when both sides have coordinates", () => {
    expect(score(profile(), record({ ...north(2) })).distance_miles).toBeCloseTo(2, 2);
    expect(score(profile(), record({ lat: undefined, lng: undefined })).distance_miles).toBeUndefined();
  });
});

describe("scoreLawsuit: issue overlap", () => {
  it("+12 per cited issue the owner has, max +36, duplicates counted once", () => {
    const p = profile({
      facility: {
        customer_parking: { has_lot: true },
        customer_restroom: true,
        seating: { outdoor_seating: true },
      },
    });
    expect(score(p, record({ issues: ["parking"] })).breakdown.issues).toBe(12);
    expect(score(p, record({ issues: ["parking", "parking"] })).breakdown.issues).toBe(12);
    expect(score(p, record({ issues: ["parking", "restroom", "website"] })).breakdown.issues).toBe(36);
    const four = score(p, record({ issues: ["parking", "restroom", "website", "dining_surfaces", "path_of_travel"] }));
    expect(four.breakdown.issues).toBe(36);
    expect(four.matched_issues).toEqual(["parking", "restroom", "website", "dining_surfaces", "path_of_travel"]);
  });
  it("issues the owner doesn't have, or didn't mention, score 0", () => {
    const p = profile({
      facility: { customer_parking: null, customer_restroom: false, seating: null },
      online: {},
    });
    const s = score(p, record({ issues: ["parking", "restroom", "website", "door_hardware", "signage"] }));
    expect(s.breakdown.issues).toBe(0);
    expect(s.matched_issues).toEqual([]);
  });
  it("a shared lot with has_lot false is not a parking lot", () => {
    const p = profile({ facility: { customer_parking: { has_lot: false, shared_lot: true } } });
    expect(score(p, record({ issues: ["parking"] })).breakdown.issues).toBe(0);
  });
});

describe("scoreLawsuit: recency", () => {
  const r = (filed?: string) => score(profile(), record({ filed_date: filed })).breakdown.recency;
  it("last 30 days +10, last 90 days +5, older 0", () => {
    expect(r(daysAgo(0))).toBe(10);
    expect(r(daysAgo(30))).toBe(10);
    expect(r(daysAgo(31))).toBe(5);
    expect(r(daysAgo(90))).toBe(5);
    expect(r(daysAgo(91))).toBe(0);
  });
  it("missing or unparseable dates score 0", () => {
    expect(r(undefined)).toBe(0);
    expect(r("not a date")).toBe(0);
  });
  it("future dates beyond a day of skew score 0", () => {
    expect(r("2027-03-01")).toBe(0);
  });
});

describe("scoreLawsuit: active firm", () => {
  const recent = (firm: string, city = "Westminster", days = 10) =>
    record({ plaintiff_firm: firm, city, filed_date: daysAgo(days) });

  it("counts suits per firm in the owner's city in the last 90 days", () => {
    const counts = countFirmSuitsInCity(
      [
        recent("Firm A"), recent("Firm A"), recent("Firm A"),
        recent("Firm A", "Irvine"),
        recent("Firm A", "Westminster", 120),
        recent("Firm B"),
        record({ plaintiff_firm: undefined }),
      ],
      "westminster",
      NOW,
    );
    expect(counts).toEqual({ "Firm A": 3, "Firm B": 1 });
  });
  it("+10 at 3 or more suits, 0 at 2", () => {
    expect(score(profile(), recent("Firm A"), { "Firm A": 3 }).breakdown.firm).toBe(10);
    expect(score(profile(), recent("Firm A"), { "Firm A": 2 }).breakdown.firm).toBe(0);
    expect(score(profile(), record({ plaintiff_firm: undefined }), { "Firm A": 9 }).breakdown.firm).toBe(0);
    expect(score(profile(), recent("Firm A")).breakdown.firm).toBe(0);
  });
});

describe("scoreLawsuit: totals and thresholds", () => {
  it("caps at 100", () => {
    const s = score(
      profile({ facility: { customer_parking: { has_lot: true }, customer_restroom: true } }),
      record({ issues: ["parking", "restroom", "website"], filed_date: daysAgo(3), plaintiff_firm: "Firm A" }),
      { "Firm A": 5 },
    );
    expect(s.breakdown).toEqual({ type: 35, distance: 25, issues: 36, recency: 10, firm: 10 });
    expect(s.score).toBe(100);
  });

  it("brief example: same-type restaurant 0.8 miles away sued over parking, owner has a lot -> instant", () => {
    const s = score(profile(), record({ ...north(0.8), issues: ["parking"], filed_date: daysAgo(200) }));
    expect(s.score).toBe(35 + 25 + 12);
    expect(alertTier(s.score)).toBe("instant");
  });

  it("thresholds are exported and inclusive", () => {
    expect(INSTANT_ALERT_THRESHOLD).toBe(60);
    expect(WEEKLY_SUMMARY_THRESHOLD).toBe(35);
    expect(alertTier(60)).toBe("instant");
    expect(alertTier(59)).toBe("weekly");
    expect(alertTier(35)).toBe("weekly");
    expect(alertTier(34)).toBe("none");
    expect(alertTier(0)).toBe("none");
  });

  it("boundary: same type, close, one matching issue, filed 31 days ago -> exactly 77", () => {
    const s = score(profile(), record({ ...north(0.9), issues: ["restroom"], filed_date: daysAgo(31) }));
    expect(s.score).toBe(35 + 25 + 12 + 5);
  });

  it("boundary: related type 3 miles away, two issues, no recency -> 59, weekly not instant", () => {
    const s = score(
      profile(),
      record({ business_type: "cafe_bakery", ...north(2.5), issues: ["parking", "restroom"] }),
    );
    expect(s.score).toBe(20 + 15 + 24);
    expect(alertTier(s.score)).toBe("weekly");
  });
});

describe("scoreLawsuit: must not alert", () => {
  it("different type: unrelated business in the owner's city, issue the owner lacks", () => {
    const s = score(profile(), record({ business_type: "hotel_motel", ...north(6), issues: ["pool_spa"] }));
    expect(s.score).toBeLessThan(WEEKLY_SUMMARY_THRESHOLD);
    expect(alertTier(s.score)).toBe("none");
  });

  it("different type nearby with only an unmapped issue (signage) stays out of alerts", () => {
    const s = score(profile(), record({ business_type: "auto_service", ...north(2), issues: ["signage"] }));
    expect(s.score).toBe(15);
    expect(alertTier(s.score)).toBe("none");
  });

  it("different city: unrelated business 15 miles away in another city, recent, one shared issue", () => {
    const s = score(
      profile(),
      record({ business_type: "medical_dental", city: "Irvine", ...north(15), issues: ["parking"], filed_date: daysAgo(5) }),
    );
    expect(s.breakdown.distance).toBe(0);
    expect(s.score).toBe(12 + 10);
    expect(alertTier(s.score)).toBe("none");
  });

  it("issues the owner doesn't have: related type in another city sued over fitting rooms and a pool", () => {
    const s = score(
      profile(),
      record({ business_type: "bar", city: "Anaheim", ...north(12), issues: ["fitting_room", "pool_spa", "lodging_room"] }),
    );
    expect(s.breakdown.issues).toBe(0);
    expect(alertTier(s.score)).toBe("none");
  });

  it("owner without a lot or website is not matched on parking or website suits nearby (unrelated type)", () => {
    const p = profile({ facility: { customer_parking: null }, online: {} });
    const s = score(p, record({ business_type: "retail", ...north(4), issues: ["parking", "website"] }));
    expect(s.score).toBe(8);
    expect(alertTier(s.score)).toBe("none");
  });

  it("documented edge: same type anywhere in OC with nothing else in common lands exactly on weekly (35)", () => {
    const s = score(profile(), record({ city: "Irvine", ...north(15), issues: ["fitting_room"] }));
    expect(s.score).toBe(35);
    expect(alertTier(s.score)).toBe("weekly");
  });
});

describe("scoreRuleChange", () => {
  it("statewide rule for the owner's type with two matching features -> instant", () => {
    const s = scoreRuleChange(profile(), rule({ affects_business_types: ["restaurant"], affects_features: ["parking", "restroom"] }));
    expect(s.breakdown).toEqual({ type: 35, issues: 24, jurisdiction: 15 });
    expect(s.score).toBe(74);
    expect(s.applies).toBe(true);
  });
  it("local rule for the owner's city gets +25; federal and california +15", () => {
    expect(scoreRuleChange(profile(), rule({ jurisdiction: "Westminster" })).breakdown.jurisdiction).toBe(25);
    expect(scoreRuleChange(profile(), rule({ jurisdiction: "federal" })).breakdown.jurisdiction).toBe(15);
    expect(scoreRuleChange(profile(), rule({ jurisdiction: "California" })).breakdown.jurisdiction).toBe(15);
  });
  it("must not alert: local rule for a different city scores 0 and does not apply", () => {
    const s = scoreRuleChange(
      profile(),
      rule({ jurisdiction: "Irvine", affects_business_types: ["restaurant"], affects_features: ["parking"] }),
    );
    expect(s).toMatchObject({ score: 0, applies: false });
  });
  it("must not alert: rule for other business types about features the owner lacks", () => {
    const s = scoreRuleChange(profile(), rule({ affects_business_types: ["hotel_motel"], affects_features: ["pool_spa", "lodging_room"] }));
    expect(s.score).toBe(15);
    expect(ruleAlertTier(rule(), s.score)).toBe("none");
  });
  it("must not alert: rule for all businesses with no matching feature stays below weekly", () => {
    const s = scoreRuleChange(profile(), rule({ affects_business_types: "all", affects_features: ["fitting_room"] }));
    expect(s.score).toBe(30);
    expect(alertTier(s.score)).toBe("none");
  });
  it("related type counts +15", () => {
    expect(scoreRuleChange(profile(), rule({ affects_business_types: ["bar"] })).breakdown.type).toBe(15);
  });
  it("proposed rules are never instant, at most weekly", () => {
    const r = rule({ status: "proposed", affects_business_types: ["restaurant"], affects_features: ["parking", "restroom"] });
    const s = scoreRuleChange(profile(), r);
    expect(s.score).toBeGreaterThanOrEqual(INSTANT_ALERT_THRESHOLD);
    expect(ruleAlertTier(r, s.score)).toBe("weekly");
    expect(ruleAlertTier(rule({ status: "effective" }), s.score)).toBe("instant");
  });
});
