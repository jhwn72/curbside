import { afterEach, describe, expect, it } from "vitest";
import { INSTANT_ALERT_THRESHOLD, type Applicability } from "@curbside/shared";
import { createApp } from "../src/app.js";
import matchingModule from "../src/matching/routes.js";
import { alertItemsFor, markAlerted } from "../src/matching/alerts.js";
import { setApplicabilityProvider, type ApplicabilityProvider } from "../src/matching/applicability.js";
import { getMatchesFor, matchBusiness, runMatching } from "../src/matching/job.js";
import { testContext } from "./helpers.js";
import { HOME, MILE, NOW, daysAgo, insertBusiness, insertLawsuit, insertRule, lawsuit, profile, rule } from "./matching-fixtures.js";

afterEach(() => setApplicabilityProvider(undefined));

function rows(db: ReturnType<typeof testContext>["db"]) {
  return db
    .prepare("SELECT record_kind, record_id, score, created_at, applicability FROM matches ORDER BY record_id")
    .all() as { record_kind: string; record_id: string; score: number; created_at: string; applicability: string | null }[];
}

const fakeApplicability = (recordId: string): Applicability => ({
  record_id: recordId,
  why_it_matters: "Test text that names your 12-space lot.",
  checks: [{ text: "Test check.", source_index: 1 }],
  language: "en",
});

function countingProvider(fn: (id: string) => Applicability | null = fakeApplicability) {
  const calls: string[] = [];
  const p: ApplicabilityProvider = {
    async applicabilityFor(req) {
      calls.push(req.record.id);
      return fn(req.record.id);
    },
  };
  return { p, calls };
}

describe("matching job", () => {
  it("scores businesses against lawsuits and rule changes and upserts matches", () => {
    const { db } = testContext();
    insertBusiness(db, profile());
    const near = insertLawsuit(db, lawsuit({ issues: ["parking", "restroom"] }));
    const r = insertRule(db, rule());
    const report = runMatching(db, { now: NOW });
    expect(report).toMatchObject({ businesses: 1, lawsuits: 1, rules: 1, changed: 2, removed: 0 });
    const m = rows(db);
    expect(m.map((x) => [x.record_kind, x.record_id])).toEqual([
      ["rule", r.id],
      ["lawsuit", near.id],
    ].sort((a, b) => a[1]!.localeCompare(b[1]!)));
    // same type 35 + within 1 mile 25 + 2 issues 24 + filed in 30 days 10 = 94
    expect(m.find((x) => x.record_id === near.id)!.score).toBe(94);
  });

  it("is idempotent: a second run changes nothing", () => {
    const { db } = testContext();
    insertBusiness(db, profile());
    insertLawsuit(db, lawsuit());
    insertRule(db, rule());
    runMatching(db, { now: NOW });
    const before = rows(db);
    const again = runMatching(db, { now: NOW });
    expect(again.changed).toBe(0);
    expect(again.removed).toBe(0);
    expect(rows(db)).toEqual(before);
  });

  it("must not match: rule local to another city, rule for nothing the owner has", () => {
    const { db } = testContext();
    insertBusiness(db, profile());
    insertRule(db, rule({ jurisdiction: "Othertown" }));
    runMatching(db, { now: NOW });
    expect(rows(db)).toEqual([]);
  });

  it("must not reach alerts: different type, different city, issues the owner doesn't have", () => {
    const { db } = testContext();
    insertBusiness(db, profile({}, { customer_restroom: false, customer_parking: { has_lot: false } }));
    const far = insertLawsuit(
      db,
      lawsuit({ business_type: "auto_service", city: "Othertown", lat: HOME.lat + 20 * MILE, issues: ["parking", "pool_spa"] }),
    );
    runMatching(db, { now: NOW });
    const [m] = getMatchesFor(db, "biz-test-1", { now: NOW });
    // Only recency points: no type, distance or issue overlap.
    expect(m?.record.id).toBe(far.id);
    expect(m?.score).toBe(10);
    expect(m?.matched_issues).toEqual([]);
    expect(m?.tier).toBe("none");
  });

  it("skips records that fail the shared schema or have only dead sources", () => {
    const { db } = testContext();
    insertBusiness(db, profile());
    insertLawsuit(db, lawsuit(), "dead");
    insertLawsuit(db, lawsuit({ confidence: 0.5 }));
    const report = runMatching(db, { now: NOW });
    expect(report.lawsuits).toBe(0);
    expect(report.skipped_invalid.lawsuits).toHaveLength(2);
    expect(rows(db)).toEqual([]);
  });

  it("removes matches whose record is gone and clears applicability when the profile changes", () => {
    const { db } = testContext();
    insertBusiness(db, profile());
    const a = insertLawsuit(db, lawsuit());
    const b = insertLawsuit(db, lawsuit());
    runMatching(db, { now: NOW });
    db.prepare("UPDATE matches SET applicability = ? WHERE record_id = ?").run(JSON.stringify(fakeApplicability(a.id)), a.id);

    db.prepare("DELETE FROM lawsuits WHERE id = ?").run(b.id);
    let report = matchBusiness(db, "biz-test-1", NOW);
    expect(report.removed).toBe(1);
    expect(rows(db)[0]!.applicability).not.toBeNull();

    insertBusiness(db, profile({ name: "Renamed test shop" }));
    report = matchBusiness(db, "biz-test-1", NOW);
    expect(report.profiles_changed).toBe(1);
    expect(rows(db)[0]!.applicability).toBeNull();
  });

  it("getMatchesFor honors threshold, limit and kind", () => {
    const { db } = testContext();
    insertBusiness(db, profile());
    for (let i = 0; i < 4; i++) insertLawsuit(db, lawsuit());
    insertLawsuit(db, lawsuit({ business_type: "gym_studio", city: "Othertown", lat: HOME.lat + 30 * MILE, issues: [] }));
    insertRule(db, rule());
    runMatching(db, { now: NOW });
    expect(getMatchesFor(db, "biz-test-1", { now: NOW })).toHaveLength(6);
    expect(getMatchesFor(db, "biz-test-1", { now: NOW, threshold: INSTANT_ALERT_THRESHOLD })).toHaveLength(5);
    expect(getMatchesFor(db, "biz-test-1", { now: NOW, limit: 2 })).toHaveLength(2);
    expect(getMatchesFor(db, "biz-test-1", { now: NOW, kind: "rule" }).map((m) => m.kind)).toEqual(["rule"]);
  });
});

describe("alert items for Jerry", () => {
  it("returns AlertItems with applicability and holds the rest", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    const a = insertLawsuit(ctx.db, lawsuit());
    const b = insertLawsuit(ctx.db, lawsuit());
    runMatching(ctx.db, { now: NOW });
    const { p, calls } = countingProvider((id) => (id === b.id ? null : fakeApplicability(id)));

    const res = await alertItemsFor(ctx, "biz-test-1", { tier: "instant", now: NOW, provider: p });
    expect(res!.items.map((i) => i.record.id)).toEqual([a.id]);
    expect(res!.held).toEqual([{ kind: "lawsuit", record_id: b.id, score: expect.any(Number), reason: "dashboard_only" }]);
    expect(calls.sort()).toEqual([a.id, b.id].sort());

    markAlerted(ctx.db, "biz-test-1", res!.items);
    const again = await alertItemsFor(ctx, "biz-test-1", { tier: "instant", now: NOW, provider: p });
    expect(again!.items).toEqual([]);
    // dashboard_only is cached: the provider is not asked again.
    expect(calls).toHaveLength(2);
  });

  it("without a provider nothing is emailed and items are flagged not_available", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    insertLawsuit(ctx.db, lawsuit());
    runMatching(ctx.db, { now: NOW });
    const res = await alertItemsFor(ctx, "biz-test-1", { tier: "weekly", now: NOW, provider: null });
    expect(res!.items).toEqual([]);
    expect(res!.held[0]!.reason).toBe("not_available");
  });

  it("proposed rules never go out as instant", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    const proposed = insertRule(ctx.db, rule({ status: "proposed", affects_features: ["parking", "restroom"] }));
    runMatching(ctx.db, { now: NOW });
    const [m] = getMatchesFor(ctx.db, "biz-test-1", { now: NOW });
    expect(m!.score).toBeGreaterThanOrEqual(INSTANT_ALERT_THRESHOLD);
    expect(m!.tier).toBe("weekly");
    const { p } = countingProvider();
    expect((await alertItemsFor(ctx, "biz-test-1", { tier: "instant", provider: p }))!.items).toEqual([]);
    expect((await alertItemsFor(ctx, "biz-test-1", { tier: "weekly", provider: p }))!.items[0]!.record.id).toBe(proposed.id);
  });
});

describe("GET /v1/feed/near-me", () => {
  const app = (ctx: ReturnType<typeof testContext>) => createApp(ctx, [matchingModule]);

  it("needs a business", async () => {
    const ctx = testContext();
    expect((await app(ctx).request("/v1/feed/near-me")).status).toBe(401);
    expect((await app(ctx).request("/v1/feed/near-me", { headers: { "x-curbside-business": "nope" } })).status).toBe(404);
  });

  it("returns the top 5 lawsuits regardless of threshold, matching on first request", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    for (let i = 0; i < 6; i++) insertLawsuit(ctx.db, lawsuit({ filed_date: daysAgo(200 + i) }));
    insertLawsuit(ctx.db, lawsuit({ business_type: "gym_studio", city: "Othertown", lat: HOME.lat + 30 * MILE, issues: [] }));
    insertRule(ctx.db, rule());
    setApplicabilityProvider(null);
    const res = await app(ctx).request("/v1/feed/near-me", { headers: { "x-curbside-business": "biz-test-1" } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: { kind: string; score: number; applicability_status: string; applicability?: unknown }[]; disclaimer: string };
    expect(body.items).toHaveLength(5);
    expect(body.items.every((i) => i.kind === "lawsuit")).toBe(true);
    expect(body.items.every((i) => i.applicability === undefined && i.applicability_status === "not_available")).toBe(true);
    expect(body.disclaimer).toMatch(/not legal advice/);
  });

  it("attaches applicability from the provider and caches it", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    const s = insertLawsuit(ctx.db, lawsuit());
    const { p, calls } = countingProvider();
    setApplicabilityProvider(p);
    const get = () => app(ctx).request("/v1/feed/near-me?business_id=biz-test-1");
    const body = (await (await get()).json()) as { items: { applicability_status: string; applicability: Applicability }[] };
    expect(body.items[0]!.applicability_status).toBe("ready");
    expect(body.items[0]!.applicability.record_id).toBe(s.id);
    await get();
    expect(calls).toEqual([s.id]);
  });

  it("rejects provider output for the wrong record instead of showing it", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    insertLawsuit(ctx.db, lawsuit());
    setApplicabilityProvider(countingProvider(() => fakeApplicability("some-other-record")).p);
    const body = (await (await createApp(ctx, [matchingModule]).request("/v1/feed/near-me?business_id=biz-test-1")).json()) as {
      items: { applicability_status: string; applicability?: unknown }[];
    };
    expect(body.items[0]).toMatchObject({ applicability_status: "failed" });
    expect(body.items[0]!.applicability).toBeUndefined();
  });
});

describe("with the lawsuit radar's real store", () => {
  it("matches records the radar saved, follows link-check results and removals", async () => {
    const { SqliteRadarStore, emptyState } = await import("../src/radar/store.js");
    const { db } = testContext();
    insertBusiness(db, profile());
    const store = new SqliteRadarStore(db);
    const a = lawsuit({ issues: ["parking"], address: "Test address 1" });
    const b = lawsuit({ issues: ["restroom"], plaintiff_firm: "Test Firm" });
    const state = emptyState();
    state.records = { [a.id]: a, [b.id]: b };
    state.meta = { [b.id]: { links: { [b.sources[0]!.url]: { status: "live", checked_at: NOW.toISOString() } } } };
    await store.save(state);

    expect(runMatching(db, { now: NOW })).toMatchObject({ lawsuits: 2, changed: 2, skipped_invalid: { lawsuits: [] } });
    expect(getMatchesFor(db, "biz-test-1", { now: NOW }).map((m) => m.record.id).sort()).toEqual([a.id, b.id].sort());

    // The link checker marks a's only source dead, and the radar drops b.
    state.meta[a.id] = { links: { [a.sources[0]!.url]: { status: "dead", checked_at: NOW.toISOString() } } };
    delete state.records[b.id];
    await store.save(state);
    expect(runMatching(db, { now: NOW }).removed).toBe(2);
    expect(rows(db)).toEqual([]);
  });
});
