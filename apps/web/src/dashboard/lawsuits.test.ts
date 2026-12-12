// Unit tests for parsing /v1/map/lawsuits and the map filters.
// Inputs are synthetic shapes ("Test business", example.org), not lawsuit records; nothing here ships.
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyFilters, fetchLawsuits, type Filters } from "./lawsuits";

// The shape the API sends: a full LawsuitRecord with unknown fields omitted, plus recency_weight and approximate.
const feature = (over: Record<string, unknown> = {}) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [-117.99, 33.75] },
  properties: {
    id: "t1",
    business_name: "Test business",
    business_type: "restaurant",
    city: "Test City",
    lat: 33.75,
    lng: -117.99,
    location_precision: "city",
    approximate: true,
    filed_date: new Date().toISOString().slice(0, 10),
    issues: ["parking"],
    issues_quoted: [],
    laws_cited: [],
    confidence: 0.9,
    first_seen: "2026-12-01T00:00:00Z",
    last_seen: "2026-12-01T00:00:00Z",
    recency_weight: 0.9,
    sources: [{ title: "t", url: "https://example.org/a", publisher: "example.org" }],
    ...over,
  },
});

const stubFetch = (features: unknown[]) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ type: "FeatureCollection", features }), { headers: { "content-type": "application/json" } })),
  );

afterEach(() => vi.unstubAllGlobals());

describe("fetchLawsuits", () => {
  it("parses the endpoint's features with the full shared LawsuitRecord schema", async () => {
    stubFetch([feature()]);
    const res = await fetchLawsuits(730);
    expect(res.state).toBe("ok");
    if (res.state !== "ok") return;
    expect(res.data).toHaveLength(1);
    const r = res.data[0];
    expect(r.court).toBeUndefined();
    expect(r.outcome).toBeUndefined();
    expect(r.coords).toEqual([-117.99, 33.75]);
    expect(r.recency_weight).toBe(0.9);
  });

  it("rejects null for an unknown field: the contract is 'omitted', and the API omits it", async () => {
    stubFetch([feature({ id: "t5", court: null }), feature()]);
    const res = await fetchLawsuits(730);
    expect(res.state === "ok" && res.data.map((r) => r.id)).toEqual(["t1"]);
  });

  it("drops features with no source (brief 4.1: no source, no record)", async () => {
    stubFetch([feature({ id: "t2", sources: [] }), feature()]);
    const res = await fetchLawsuits(730);
    expect(res.state === "ok" && res.data.map((r) => r.id)).toEqual(["t1"]);
  });
});

describe("applyFilters", () => {
  const base: Filters = { type: "all", issue: "all", sinceDays: 730, radiusMiles: 0, party: "", similar: false };

  it("'Similar to you' needs the same type and a cited issue the owner has", async () => {
    stubFetch([feature(), feature({ id: "t3", issues: ["website"] }), feature({ id: "t4", business_type: "retail" })]);
    const res = await fetchLawsuits(730);
    if (res.state !== "ok") throw new Error("fetch failed");
    const profile = { business_type: "restaurant" as const, facility: { customer_parking: { has_lot: true } } };
    expect(applyFilters(res.data, { ...base, similar: true }, profile).map((r) => r.id)).toEqual(["t1"]);
    // Unknown features never match.
    expect(applyFilters(res.data, { ...base, similar: true }, { business_type: "restaurant" })).toHaveLength(0);
  });

  it("'Within N miles' leaves out city-level records, like the header stat", async () => {
    stubFetch([feature(), feature({ id: "t6", location_precision: "address", approximate: false })]);
    const res = await fetchLawsuits(730);
    if (res.state !== "ok") throw new Error("fetch failed");
    const near = { lat: 33.75, lng: -117.99, business_type: "restaurant" as const };
    expect(applyFilters(res.data, { ...base, radiusMiles: 5 }, near).map((r) => r.id)).toEqual(["t6"]);
    expect(applyFilters(res.data, base, near)).toHaveLength(2);
  });
});
