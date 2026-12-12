import { describe, expect, it } from "vitest";
import type { TavilySearchResponse } from "@tavily/core";
import { createApp } from "../src/app.js";
import { rankChecklist, buildChecklist } from "../src/matching/checklist.js";
import { figureInText, lookupReference } from "../src/matching/references.js";
import matchingModule from "../src/matching/routes.js";
import { headerStats } from "../src/matching/stats.js";
import type { TavilyTransport } from "../src/lib/tavily.js";
import { fakeClaude, testContext, toolReply } from "./helpers.js";
import { HOME, MILE, NOW, bearer, daysAgo, insertBusiness, insertLawsuit, lawsuit, profile, sessionCookie } from "./matching-fixtures.js";

describe("header stats", () => {
  it("counts from the database: window, type, radius, and leaves out what it can't stand behind", () => {
    const { db } = testContext();
    const p = profile();
    insertBusiness(db, p);
    insertLawsuit(db, lawsuit({ filed_date: daysAgo(10) })); // all three
    insertLawsuit(db, lawsuit({ filed_date: daysAgo(300), lat: HOME.lat + 4 * MILE })); // all three
    insertLawsuit(db, lawsuit({ business_type: "retail", lat: HOME.lat + 2 * MILE })); // OC + radius
    insertLawsuit(db, lawsuit({ lat: HOME.lat + 8 * MILE })); // OC + type, too far
    insertLawsuit(db, lawsuit({ location_precision: "city" })); // OC + type, approximate: not in radius
    insertLawsuit(db, lawsuit({ lat: undefined, lng: undefined, location_precision: "city" })); // OC + type
    // Not counted anywhere:
    insertLawsuit(db, lawsuit({ filed_date: daysAgo(400) })); // outside 12 months
    insertLawsuit(db, lawsuit({ filed_date: undefined })); // date unknown
    insertLawsuit(db, lawsuit(), "dead"); // no live source
    insertLawsuit(db, lawsuit({ confidence: 0.4 })); // below MIN_RECORD_CONFIDENCE

    const s = headerStats(db, p, NOW);
    expect(s.oc_last_12_months.count).toBe(6);
    expect(s.same_type!.count).toBe(5);
    expect(s.within_radius!.count).toBe(3);
    expect(s.window).toEqual({ since: daysAgo(365), until: "2026-12-01", days: 365 });
    expect(s.oc_last_12_months.filter).toEqual({ since: daysAgo(365) });
    expect(s.same_type!.filter).toEqual({ since: daysAgo(365), type: ["restaurant"] });
    const [w, so, e, n] = s.within_radius!.filter.bbox!;
    expect(w).toBeLessThan(HOME.lng);
    expect(e).toBeGreaterThan(HOME.lng);
    expect(n - so).toBeCloseTo(10 * MILE, 3);
    expect(s.within_radius!.filter.near).toEqual({ ...HOME, miles: 5, exclude_approximate: true });
  });

  it("signed out: only the public OC total", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    insertLawsuit(ctx.db, lawsuit({ filed_date: new Date().toISOString().slice(0, 10) }));
    const app = createApp(ctx, [matchingModule]);
    const idOnly: Record<string, string>[] = [{}, { cookie: "curbside_business=biz-test-1" }, { "x-curbside-business": "biz-test-1" }];
    for (const headers of idOnly) {
      const res = await app.request("/v1/stats?business_id=biz-test-1", { headers });
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.oc_last_12_months).toMatchObject({ count: 1 });
      expect(body.same_type).toBeUndefined();
      expect(body.within_radius).toBeUndefined();
    }
  });

  it("has no radius stat without coordinates", () => {
    const { db } = testContext();
    const p = profile({ lat: undefined, lng: undefined });
    expect(headerStats(db, p, NOW).within_radius).toBeUndefined();
  });

  it("GET /v1/stats answers for the session's business", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    insertLawsuit(ctx.db, lawsuit({ filed_date: new Date().toISOString().slice(0, 10) }));
    const res = await createApp(ctx, [matchingModule]).request("/v1/stats", { headers: sessionCookie(ctx) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { oc_last_12_months: { count: number }; within_radius: { count: number } };
    expect(body.oc_last_12_months.count).toBe(1);
    expect(body.within_radius.count).toBe(1);
  });
});

describe("checklist ranking", () => {
  it("ranks only the owner's features by suits against similar businesses in 12 months", () => {
    const { db } = testContext();
    const p = profile(); // parking lot + restroom
    insertBusiness(db, p);
    insertLawsuit(db, lawsuit({ issues: ["restroom"], issues_quoted: ["Test quote: restroom line"] }));
    insertLawsuit(db, lawsuit({ issues: ["restroom", "parking"], issues_quoted: ["Test quote about the toilet", "Test quote about parking"] }));
    insertLawsuit(db, lawsuit({ business_type: "cafe_bakery", issues: ["restroom"] })); // related type counts
    insertLawsuit(db, lawsuit({ business_type: "auto_service", issues: ["parking", "parking"] })); // unrelated type
    insertLawsuit(db, lawsuit({ filed_date: daysAgo(500), issues: ["parking"] })); // too old
    insertLawsuit(db, lawsuit({ issues: ["pool_spa"] })); // owner has no pool

    const list = rankChecklist(db, p, NOW);
    expect(list.similar_types).toEqual(["restaurant", "cafe_bakery", "bar"]);
    expect(list.items.map((i) => [i.issue, i.suits_count, i.rank])).toEqual([
      ["restroom", 3, 1],
      ["parking", 1, 2],
    ]);
    const restroom = list.items[0]!;
    // Multi-issue suits contribute only quotes that mention the issue.
    expect(restroom.suits_cite.map((q) => q.quote).sort()).toEqual(["Test quote about the toilet", "Test quote: restroom line"]);
    expect(list.items[1]!.suits_cite.map((q) => q.quote)).toEqual(["Test quote about parking"]);
    expect(restroom.suits_cite[0]!.source.url).toMatch(/^https:\/\/example\.test\//);
    expect(restroom.feature).toBe("a customer restroom");
  });

  it("PATCH /v1/checklist toggles the checked state", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    const app = createApp(ctx, [matchingModule]);
    const patch = (body: unknown) =>
      app.request("/v1/checklist", {
        method: "PATCH",
        headers: { "content-type": "application/json", ...bearer(ctx) },
        body: JSON.stringify(body),
      });
    expect((await patch({ item_key: "issue:nonsense", checked: true })).status).toBe(400);
    const on = (await (await patch({ item_key: "issue:parking", checked: true })).json()) as { checked: boolean; checked_at?: string };
    expect(on.checked).toBe(true);
    expect(on.checked_at).toBeTruthy();
    expect(rankChecklist(ctx.db, profile(), NOW).items.find((i) => i.issue === "parking")!.checked).toBe(true);
    await patch({ item_key: "issue:parking", checked: false });
    expect(rankChecklist(ctx.db, profile(), NOW).items.find((i) => i.issue === "parking")!.checked).toBe(false);
  });

  it("GET /v1/checklist without provider keys returns items with reference_status not_configured", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    const res = await createApp(ctx, [matchingModule]).request("/v1/checklist", { headers: bearer(ctx) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: { reference_status: string; reference?: unknown }[] };
    expect(body.items).toHaveLength(2);
    expect(body.items.every((i) => i.reference_status === "not_configured" && i.reference === undefined)).toBe(true);
  });
});

// Test-only page text. Not real rule text or real prices.
const OFFICIAL_TEXT = "Test official page. Section 999.1 Test Parking Heading. Test requirement text.";
const COST_TEXT = "Test cost page says the job ran from $1,234 to $5,678 in this test.";

function fakeTavily(): TavilyTransport {
  const result = (url: string, content: string) => ({ title: "Test page", url, content, score: 1, publishedDate: "" });
  return {
    async search(_q, opts): Promise<TavilySearchResponse> {
      const official = Array.isArray(opts.includeDomains) && opts.includeDomains.length > 0;
      return {
        query: _q,
        responseTime: 0,
        images: [],
        requestId: "test",
        results: official
          ? [result("https://www.ada.gov/test-page", OFFICIAL_TEXT), result("https://not-official.example.test/x", "Test unofficial")]
          : [result("https://costs.example.test/guide", COST_TEXT)],
      } as unknown as TavilySearchResponse;
    },
    extract: async () => { throw new Error("not used"); },
    crawl: async () => { throw new Error("not used"); },
  };
}

describe("sourced references", () => {
  it("keeps only claims backed by the cited source text", async () => {
    const claude = fakeClaude([
      toolReply("record_checklist_reference", {
        rules: [
          { ref: "999.1", title: "Test Parking Heading", says: "Test plain summary.", source_index: 1 },
          { ref: "123.4", title: "Not in the source", says: "Invented.", source_index: 1 },
        ],
        how_to_check: [{ text: "Test step.", source_index: 1 }],
        cost: { low: 1234, high: 5678, what: "Test job", source_index: 2 },
      }),
    ]);
    const ctx = testContext({ TAVILY_API_KEY: "test" }, { tavilyTransport: fakeTavily(), claudeTransport: claude.transport });
    const ref = await lookupReference(ctx, "parking", "en");
    expect(ref!.rules.map((r) => r.ref)).toEqual(["999.1"]);
    expect(ref!.rules[0]!.source.url).toBe("https://www.ada.gov/test-page");
    expect(ref!.cost).toMatchObject({ low: 1234, high: 5678, currency: "USD", source: { url: "https://costs.example.test/guide" } });
    // The non-official search result never reaches the prompt as a rule source.
    expect(JSON.stringify(claude.calls[0])).not.toContain("not-official.example.test");
    expect(JSON.stringify(claude.calls[0])).not.toContain("https://");
  });

  it("drops a cost whose figures are not in the cited source", async () => {
    const claude = fakeClaude([
      toolReply("record_checklist_reference", {
        rules: [{ ref: "999.1", title: "Test", says: "Test.", source_index: 1 }],
        how_to_check: [],
        cost: { low: 100, high: 5678, what: "Test job", source_index: 2 },
      }),
    ]);
    const ctx = testContext({ TAVILY_API_KEY: "test" }, { tavilyTransport: fakeTavily(), claudeTransport: claude.transport });
    const ref = await lookupReference(ctx, "parking", "en");
    expect(ref!.cost).toBeUndefined();
    expect(ref!.rules).toHaveLength(1);
  });

  it("is cached: a second checklist load makes no provider calls", async () => {
    const claude = fakeClaude([
      toolReply("record_checklist_reference", { rules: [{ ref: "999.1", title: "T", says: "T.", source_index: 1 }], how_to_check: [], cost: null }),
    ]);
    const ctx = testContext({ TAVILY_API_KEY: "test" }, { tavilyTransport: fakeTavily(), claudeTransport: claude.transport });
    const p = profile({}, { customer_restroom: false }); // parking only: one lookup
    insertBusiness(ctx.db, p);
    const first = await buildChecklist(ctx, p, NOW);
    expect(first.items[0]).toMatchObject({ issue: "parking", reference_status: "ok" });
    expect(first.items[0]!.reference!.cost).toBeUndefined();
    const second = await buildChecklist(ctx, p, NOW);
    expect(second.items[0]!.reference).toEqual(first.items[0]!.reference);
    expect(claude.calls).toHaveLength(1);
  });

  it("figureInText matches whole dollar figures only", () => {
    expect(figureInText(1234, "about $1,234 total")).toBe(true);
    expect(figureInText(234, "about $1,234 total")).toBe(false);
    expect(figureInText(12, "$120")).toBe(false);
  });
});
