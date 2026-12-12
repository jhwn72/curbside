// Unit-test inputs only; nothing here is a real business, lawsuit or rule.
import { describe, expect, it } from "vitest";
import {
  ApplicabilitySchema,
  BUSINESS_TYPES,
  BusinessProfileSchema,
  ISSUE_CATEGORIES,
  LawsuitRecordSchema,
  RuleChangeSchema,
} from "../src/schemas";
import {
  BUSINESS_TYPE_LABELS,
  ISSUE_FEATURE_MAP,
  ISSUE_LABELS,
  RELATED_BUSINESS_TYPES,
  isRelatedType,
  profileFeatureIssues,
} from "../src/taxonomy";

const minimalProfile = {
  id: "p",
  business_type: "restaurant",
  facility: {},
  online: {},
  languages: [],
  owner_language: "en",
  source_quotes: {},
  confidence: {},
};

const minimalRecord = {
  id: "r",
  business_name: "Synthetic test business",
  business_type: "retail",
  city: "Santa Ana",
  location_precision: "city",
  issues: ["parking"],
  issues_quoted: [],
  laws_cited: [],
  sources: [{ title: "t", url: "https://example.com/x", publisher: "p" }],
  confidence: 0.8,
  first_seen: "2026-12-01",
  last_seen: "2026-12-01",
};

describe("schemas", () => {
  it("accept minimal valid objects and nulls for unknown facility fields", () => {
    expect(BusinessProfileSchema.parse(minimalProfile)).toBeTruthy();
    expect(
      BusinessProfileSchema.parse({
        ...minimalProfile,
        owns_building: null,
        facility: { customer_parking: null, entrance: null, customer_restroom: null, lodging_rooms: null },
      }).facility.customer_parking,
    ).toBeNull();
    expect(LawsuitRecordSchema.parse(minimalRecord)).toBeTruthy();
  });
  it("reject a lawsuit record with no source, no city, or an unknown issue", () => {
    expect(LawsuitRecordSchema.safeParse({ ...minimalRecord, sources: [] }).success).toBe(false);
    expect(LawsuitRecordSchema.safeParse({ ...minimalRecord, city: "" }).success).toBe(false);
    expect(LawsuitRecordSchema.safeParse({ ...minimalRecord, issues: ["stairs"] }).success).toBe(false);
    expect(LawsuitRecordSchema.safeParse({ ...minimalRecord, sources: [{ title: "t", url: "nope", publisher: "p" }] }).success).toBe(false);
  });
  it("reject confidence outside 0..1 and unknown business types", () => {
    expect(LawsuitRecordSchema.safeParse({ ...minimalRecord, confidence: 1.2 }).success).toBe(false);
    expect(BusinessProfileSchema.safeParse({ ...minimalProfile, business_type: "bakery" }).success).toBe(false);
  });
  it("rule change accepts 'all' or a list of types", () => {
    const base = {
      id: "x", title: "t", jurisdiction: "Irvine", kind: "guidance", status: "proposed",
      summary_plain: "s", affects_features: [], sources: minimalRecord.sources, confidence: 0.9,
    };
    expect(RuleChangeSchema.safeParse({ ...base, affects_business_types: "all" }).success).toBe(true);
    expect(RuleChangeSchema.safeParse({ ...base, affects_business_types: ["bar"] }).success).toBe(true);
    expect(RuleChangeSchema.safeParse({ ...base, affects_business_types: "some" }).success).toBe(false);
  });
  it("applicability needs 1 to 3 checks", () => {
    const check = { text: "Check the sign height.", source_index: 0 };
    const base = { record_id: "r", why_it_matters: "You have a 12-space lot.", language: "en" };
    expect(ApplicabilitySchema.safeParse({ ...base, checks: [] }).success).toBe(false);
    expect(ApplicabilitySchema.safeParse({ ...base, checks: [check] }).success).toBe(true);
    expect(ApplicabilitySchema.safeParse({ ...base, checks: [check, check, check, check] }).success).toBe(false);
  });
});

describe("taxonomy", () => {
  it("has a label for every issue and business type", () => {
    for (const i of ISSUE_CATEGORIES) expect(ISSUE_LABELS[i]).toMatch(/\S/);
    for (const t of BUSINESS_TYPES) expect(BUSINESS_TYPE_LABELS[t]).toMatch(/\S/);
  });
  it("labels avoid the banned words", () => {
    const all = [...Object.values(ISSUE_LABELS), ...Object.values(BUSINESS_TYPE_LABELS)].join(" ").toLowerCase();
    for (const w of ["shakedown", "scam", "extortion", "serial plaintiff"]) expect(all).not.toContain(w);
  });
  it("related types are symmetric and never include the type itself", () => {
    for (const a of BUSINESS_TYPES) {
      expect(RELATED_BUSINESS_TYPES[a]).not.toContain(a);
      for (const b of RELATED_BUSINESS_TYPES[a]) expect(isRelatedType(b, a)).toBe(true);
    }
    expect(isRelatedType("restaurant", "cafe_bakery")).toBe(true);
    expect(isRelatedType("restaurant", "restaurant")).toBe(false);
    expect(RELATED_BUSINESS_TYPES.other).toEqual([]);
  });
  it("maps brief 5.1 features to issues and ignores unknown (null) answers", () => {
    const p = BusinessProfileSchema.parse({
      ...minimalProfile,
      facility: { customer_parking: { has_lot: true }, customer_restroom: true, seating: { outdoor_seating: true } },
      online: { website_url: "https://example.com" },
    });
    expect([...profileFeatureIssues(p)].sort()).toEqual(
      ["dining_surfaces", "parking", "path_of_travel", "restroom", "website"].sort(),
    );
    expect(profileFeatureIssues(BusinessProfileSchema.parse(minimalProfile)).size).toBe(0);
    expect(ISSUE_FEATURE_MAP.parking?.feature).toBe("a customer parking lot");
  });
});
