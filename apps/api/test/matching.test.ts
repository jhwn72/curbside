import { afterEach, describe, expect, it } from "vitest";
import { INSTANT_ALERT_THRESHOLD, type Applicability } from "@curbside/shared";
import { createApp } from "../src/app.js";
import matchingModule from "../src/matching/routes.js";
import { alertItemsFor, markAlerted } from "../src/matching/alerts.js";
import { setApplicabilityProvider, setSourcesFor, type ApplicabilityProvider } from "../src/matching/applicability.js";
import { getMatchesFor, matchBusiness, runMatching } from "../src/matching/job.js";
import { loadLawsuits } from "../src/matching/records.js";
import { testContext, TEST_SECRET } from "./helpers.js";
import { HOME, MILE, NOW, bearer, daysAgo, insertBusiness, insertLawsuit, insertRule, lawsuit, profile, rule, sessionCookie } from "./matching-fixtures.js";
import { SESSION_COOKIE, sessionToken } from "../src/onboarding/session.js";

afterEach(() => {
  setApplicabilityProvider(undefined);
  setSourcesFor(undefined);
});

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

  it("renumbers the outcome's source after dead sources are dropped, and drops an outcome whose source is dead", () => {
    const { db } = testContext();
    const src = (n: number) => ({ title: `Report ${n}`, url: `https://news.example.org/${n}`, publisher: "Example News" });
    const r = insertLawsuit(db, lawsuit({ sources: [src(1), src(2), src(3)], outcome: { status: "settled", source_index: 2 } }));
    const r2 = insertLawsuit(db, lawsuit({ sources: [src(4), src(5)], outcome: { status: "dismissed", source_index: 0 } }));
    db.prepare("UPDATE lawsuit_sources SET link_status = 'dead' WHERE url IN (?, ?)").run(src(1).url, src(4).url);

    const byId = new Map(loadLawsuits(db).items.map((x) => [x.id, x]));
    const kept = byId.get(r.id)!;
    expect(kept.sources.map((s) => s.url)).toEqual([src(2).url, src(3).url]);
    expect(kept.outcome).toEqual({ status: "settled", source_index: 1 });
    expect(kept.sources[kept.outcome!.source_index]!.url).toBe(src(3).url);
    expect(byId.get(r2.id)!.outcome).toBeUndefined();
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
    // A valid session whose profile was deleted.
    expect((await app(ctx).request("/v1/feed/near-me", { headers: bearer(ctx, "nope") })).status).toBe(404);
  });

  it("returns the top 5 lawsuits regardless of threshold, matching on first request", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    for (let i = 0; i < 6; i++) insertLawsuit(ctx.db, lawsuit({ filed_date: daysAgo(200 + i) }));
    insertLawsuit(ctx.db, lawsuit({ business_type: "gym_studio", city: "Othertown", lat: HOME.lat + 30 * MILE, issues: [] }));
    insertRule(ctx.db, rule());
    setApplicabilityProvider(null);
    const res = await app(ctx).request("/v1/feed/near-me", { headers: bearer(ctx) });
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
    const get = () => app(ctx).request("/v1/feed/near-me", { headers: sessionCookie(ctx) });
    const body = (await (await get()).json()) as { items: { applicability_status: string; applicability: Applicability }[] };
    expect(body.items[0]!.applicability_status).toBe("ready");
    expect(body.items[0]!.applicability.record_id).toBe(s.id);
    await get();
    expect(calls).toEqual([s.id]);
  });

  it("sends check_sources with applicability: the list sourcesFor gives", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    const s = insertLawsuit(ctx.db, lawsuit());
    insertLawsuit(ctx.db, lawsuit({ filed_date: daysAgo(300) }));
    const { p } = countingProvider();
    setApplicabilityProvider(p);
    type Body = { items: { applicability?: unknown; check_sources?: { url: string }[]; record: { id: string; sources: { url: string }[] } }[] };
    const get = async () => (await (await app(ctx).request("/v1/feed/near-me", { headers: bearer(ctx) })).json()) as Body;
    const first = await get();
    for (const i of first.items) expect(i.check_sources).toEqual(i.record.sources);

    const official = { ...s.sources[0]!, url: "https://rules.example.org/official" };
    const seen: string[] = [];
    setSourcesFor((_db, businessId, kind, record) => (seen.push(`${businessId}:${kind}`), [...record.sources, official]));
    const second = await get();
    expect(second.items[0]!.check_sources!.at(-1)!.url).toBe(official.url);
    expect(seen.every((x) => x === `${profile().id}:lawsuit`)).toBe(true);
  });

  it("leaves check_sources out when there is no applicability", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    insertLawsuit(ctx.db, lawsuit());
    setApplicabilityProvider(null);
    const body = (await (await app(ctx).request("/v1/feed/near-me", { headers: bearer(ctx) })).json()) as { items: { check_sources?: unknown }[] };
    expect(body.items[0]!.check_sources).toBeUndefined();
  });

  it("rejects provider output for the wrong record instead of showing it", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile());
    insertLawsuit(ctx.db, lawsuit());
    setApplicabilityProvider(countingProvider(() => fakeApplicability("some-other-record")).p);
    const body = (await (await createApp(ctx, [matchingModule]).request("/v1/feed/near-me", { headers: bearer(ctx) })).json()) as {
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

describe("matching routes trust only the signed onboarding session", () => {
  const routes: [string, RequestInit][] = [
    ["/v1/feed/near-me", {}],
    ["/v1/checklist", {}],
    ["/v1/checklist", { method: "PATCH", body: JSON.stringify({ item_key: "issue:parking", checked: true }) }],
  ];
  const json = { "content-type": "application/json" };

  it("a bare business id in a cookie, header or query gets 401", async () => {
    const ctx = testContext({ NODE_ENV: "production", SESSION_SECRET: TEST_SECRET });
    insertBusiness(ctx.db, profile());
    const app = createApp(ctx, [matchingModule]);
    const idOnly: [string, Record<string, string>][] = [
      ["", { cookie: "curbside_business=biz-test-1" }],
      ["", { "x-curbside-business": "biz-test-1" }],
      ["?business_id=biz-test-1", {}],
      ["", { cookie: `${SESSION_COOKIE}=biz-test-1` }],
      ["", { authorization: "Bearer biz-test-1" }],
    ];
    for (const [path, init] of routes) {
      for (const [query, headers] of idOnly) {
        const res = await app.request(path + query, { ...init, headers: { ...json, ...headers } });
        expect(res.status, `${init.method ?? "GET"} ${path}${query} ${JSON.stringify(headers)}`).toBe(401);
      }
    }
    expect(ctx.db.prepare("SELECT COUNT(*) AS n FROM checklist_state").get()).toEqual({ n: 0 });
  });

  it("a forged or expired token gets 401", async () => {
    const ctx = testContext({ SESSION_SECRET: "test-secret-not-real" });
    insertBusiness(ctx.db, profile());
    const other = testContext({ SESSION_SECRET: "a-different-test-secret" });
    const forged = sessionToken(other.env, "biz-test-1");
    const res = await createApp(ctx, [matchingModule]).request("/v1/feed/near-me", { headers: { authorization: `Bearer ${forged}` } });
    expect(res.status).toBe(401);
  });

  it("a session for profile A only ever sees profile A", async () => {
    const ctx = testContext();
    insertBusiness(ctx.db, profile({ id: "biz-test-A" }));
    insertBusiness(ctx.db, profile({ id: "biz-test-B", business_type: "retail" }));
    insertLawsuit(ctx.db, lawsuit());
    const app = createApp(ctx, [matchingModule]);
    const asA = bearer(ctx, "biz-test-A");
    // Naming B anywhere in the request changes nothing: the session decides.
    const sneaky = { ...asA, ...json, "x-curbside-business": "biz-test-B", cookie: "curbside_business=biz-test-B" };

    const feed = (await (await app.request("/v1/feed/near-me?business_id=biz-test-B", { headers: sneaky })).json()) as { business_id: string };
    expect(feed.business_id).toBe("biz-test-A");
    const list = (await (await app.request("/v1/checklist?business_id=biz-test-B", { headers: sneaky })).json()) as { business_id: string };
    expect(list.business_id).toBe("biz-test-A");
    const stats = (await (await app.request("/v1/stats?business_id=biz-test-B", { headers: sneaky })).json()) as {
      same_type: { business_type: string };
    };
    expect(stats.same_type.business_type).toBe("restaurant");

    await app.request("/v1/checklist?business_id=biz-test-B", {
      method: "PATCH",
      headers: sneaky,
      body: JSON.stringify({ item_key: "issue:parking", checked: true }),
    });
    expect(ctx.db.prepare("SELECT business_id FROM checklist_state").all()).toEqual([{ business_id: "biz-test-A" }]);
  });
});

describe("cached applicability follows the record", () => {
  function setup() {
    const { db } = testContext();
    insertBusiness(db, profile());
    const r = insertRule(db, rule({ status: "proposed" }));
    const s = insertLawsuit(db, lawsuit());
    runMatching(db, { now: NOW });
    db.prepare("UPDATE matches SET applicability = ? WHERE record_id = ?").run(JSON.stringify(fakeApplicability(r.id)), r.id);
    db.prepare("UPDATE matches SET applicability = ? WHERE record_id = ?").run(JSON.stringify(fakeApplicability(s.id)), s.id);
    const text = (id: string) =>
      (db.prepare("SELECT applicability FROM matches WHERE record_id = ?").get(id) as { applicability: string | null }).applicability;
    const updateRule = (next: typeof r) =>
      db.prepare("UPDATE rule_changes SET status = ?, record = ?, confidence = ? WHERE id = ?").run(next.status, JSON.stringify(next), next.confidence, r.id);
    return { db, r, s, text, updateRule };
  }

  it("clears the text when a rule goes from proposed to effective", () => {
    const { db, r, s, text, updateRule } = setup();
    updateRule({ ...r, status: "effective", effective_date: "2027-01-01" });
    const report = runMatching(db, { now: NOW });
    expect(report.records_changed).toBe(1);
    expect(text(r.id)).toBeNull();
    expect(text(s.id)).not.toBeNull();
  });

  it("clears the text when a lawsuit's content changes", () => {
    const { db, s, text } = setup();
    db.prepare("UPDATE lawsuits SET outcome = ? WHERE id = ?").run(JSON.stringify({ status: "settled", source_index: 0 }), s.id);
    expect(runMatching(db, { now: NOW }).records_changed).toBe(1);
    expect(text(s.id)).toBeNull();
  });

  it("keeps the text when only last_seen, first_seen, confidence or sources change", () => {
    const { db, r, s, text, updateRule } = setup();
    updateRule({ ...r, confidence: 0.95, sources: [...r.sources, { title: "Another test source", url: "https://example.test/rule/more", publisher: "example.test" }] });
    db.prepare("UPDATE lawsuits SET last_seen = ?, first_seen = ?, confidence = ? WHERE id = ?").run("2026-12-02T00:00:00Z", "2026-11-01T00:00:00Z", 0.99, s.id);
    db.prepare("INSERT INTO lawsuit_sources (lawsuit_id, url, title, publisher, link_status) VALUES (?, ?, ?, ?, 'ok')").run(
      s.id, "https://example.test/suit/more", "Another test source", "example.test",
    );
    db.prepare("UPDATE lawsuit_sources SET link_status = 'unchecked' WHERE lawsuit_id = ? AND url = ?").run(s.id, s.sources[0]!.url);
    const report = runMatching(db, { now: NOW });
    expect(report.records_changed).toBe(0);
    expect(text(r.id)).not.toBeNull();
    expect(text(s.id)).not.toBeNull();
  });

  it("also resets dashboard_only so the provider gets another try", () => {
    const { db, r, updateRule } = setup();
    db.prepare("UPDATE matches SET applicability = NULL, dashboard_only = 1 WHERE record_id = ?").run(r.id);
    updateRule({ ...r, status: "passed" });
    runMatching(db, { now: NOW });
    expect(db.prepare("SELECT dashboard_only FROM matches WHERE record_id = ?").get(r.id)).toEqual({ dashboard_only: 0 });
  });
});
