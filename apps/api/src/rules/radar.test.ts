// Tests the plumbing with [placeholder] text. No real or made-up rules appear here.
import assert from "node:assert/strict";
import { BusinessProfileSchema } from "@curbside/shared";
import { test } from "vitest";
import { testContext } from "../../test/helpers.js";
import { createApp } from "../app.js";
import { cleanUrl, pageTitle, type Page } from "./collect.js";
import type { FoundChange } from "./extract.js";
import { runRuleRadar } from "./radar.js";
import rulesModule from "./routes.js";
import { publisherOf, searches } from "./sources.js";
import { listRules, refreshIsDue, refreshRules, removeDeadBills, rulesFor, saveRules } from "./store.js";
import { mergeChanges, printsDate, sessionStart, toRuleChange } from "./verify.js";

const now = new Date("2026-12-12T12:00:00Z");
const page: Page = {
  title: "[page title]", url: "https://www.dgs.ca.gov/placeholder", publisher: "[publisher]",
  text: "**[Placeholder Rule 1]** is a [placeholder sentence] on the page. It takes effect January 1, 2027.",
};
const found: FoundChange = {
  known_id: null,
  title: "[title]", identifier: "[Placeholder Rule 1]", jurisdiction: "california", kind: "guidance", status: "effective",
  effective_date: "2027-01-01", effective_date_quote: { source: 1, quote: "It takes effect January 1, 2027." },
  latest_action_date: null, latest_action_quote: null, summary_plain: "[summary]",
  evidence: [{ source: 1, quote: "[Placeholder Rule 1] is a [placeholder sentence]" }],
  affects_all_business_types: true, affects_business_types: [], affects_features: [], confidence: 0.9,
};
const check = (changes: Partial<FoundChange>) => toRuleChange({ ...found, ...changes }, [page], now, 24);

test("a supported change keeps the page's own URL, and the calendar sets its status", () => {
  const record = check({});
  assert.ok(!("dropped" in record));
  assert.equal(record.sources[0]!.url, page.url);
  assert.equal(record.status, "passed"); // the model said effective, but the date is in the future
});

test("unsupported changes are dropped", () => {
  const reason = (changes: Partial<FoundChange>) => (check(changes) as { dropped: string }).dropped;
  assert.match(reason({ evidence: [{ source: 1, quote: "words that are not on the page" }] }), /no quote/);
  assert.match(reason({ evidence: [{ source: 9, quote: "[Placeholder Rule 1] is a" }] }), /no quote/);
  assert.match(reason({ identifier: "[Other Rule]" }), /official name/);
  assert.match(reason({ confidence: 0.5 }), /low confidence/);
  assert.match(reason({ effective_date: "2027-02-01" }), /no date/);
});

test("dates must be printed in full", () => {
  assert.ok(printsDate("Effective 1/1/2026", "2026-01-01"));
  assert.ok(printsDate("on jan. 1, 2026", "2026-01-01"));
  assert.ok(!printsDate("Effective January 2026", "2026-01-01"));
  assert.ok(!printsDate("January 11, 2026", "2026-01-01"));
});

test("old changes are dropped", () => {
  const old = { ...page, text: page.text.replace("2027", "2019") };
  const result = toRuleChange({ ...found, effective_date: "2019-01-01", effective_date_quote: { source: 1, quote: "It takes effect January 1, 2019." } }, [old], now, 24);
  assert.match((result as { dropped: string }).dropped, /too old/);
});

test("California bills that were only proposed when their session ended are dead", () => {
  assert.equal(sessionStart(new Date("2026-11-30T12:00:00Z")), "2024-12-01");
  assert.equal(sessionStart(now), "2026-12-01");
  assert.equal(sessionStart(new Date("2027-06-01T12:00:00Z")), "2026-12-01");

  const text = "[Placeholder Rule 1] is a [placeholder sentence]. Amended May 1, 2026.";
  const bill = { ...found, kind: "bill" as const, status: "proposed" as const, effective_date: null, effective_date_quote: null, latest_action_date: "2026-05-01", latest_action_quote: { source: 1, quote: "Amended May 1, 2026." } };
  const on = (day: string, changes: Partial<FoundChange> = {}) => toRuleChange({ ...bill, ...changes }, [{ ...page, text }], new Date(day), 24);
  assert.match((on("2026-12-12") as { dropped: string }).dropped, /session that has ended/);
  assert.ok(!("dropped" in on("2026-12-12", { status: "passed" })));
  assert.ok(!("dropped" in on("2026-12-12", { kind: "amendment" })));

  const record = on("2026-06-01");
  assert.ok(!("dropped" in record));
  const { db } = testContext();
  saveRules(db, [record], "2026-06-01T00:00:00Z");
  assert.equal(removeDeadBills(db, new Date("2026-11-30T12:00:00Z")), 0);
  assert.equal(removeDeadBills(db, now), 1);
  assert.equal(listRules(db, now).length, 0);
});

test("the same rule from two pages becomes one record with both sources", () => {
  const a = check({});
  assert.ok(!("dropped" in a));
  const b = { ...a, confidence: 0.95, sources: [{ ...a.sources[0]!, url: "https://www.ada.gov/placeholder" }] };
  const merged = mergeChanges([a, b, a]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]!.sources.length, 2);
});

test("a rule on file keeps its id under a new name, but only in the same place", () => {
  const known = [{ id: "on-file", title: "[earlier title]", jurisdiction: "california" }];
  const id = (changes: Partial<FoundChange>) => (toRuleChange({ ...found, ...changes }, [page], now, 24, known) as { id: string }).id;
  assert.equal(id({ known_id: "on-file" }), "on-file");
  assert.equal(id({ known_id: "made-up" }), id({}));
  assert.notEqual(id({ known_id: "on-file", jurisdiction: "Irvine" }), "on-file");
});

test("links and titles are tidied without changing which page they lead to", () => {
  assert.equal(cleanUrl("https://www.dgs.ca.gov/placeholder?search=a+b"), "https://www.dgs.ca.gov/placeholder");
  assert.equal(cleanUrl("https://www.ada.gov/placeholder?id=7"), "https://www.ada.gov/placeholder?id=7");
  const pdf = "https://www.yorbalindaca.gov/DocumentCenter/View/1/Placeholder-Document-PDF";
  assert.equal(pageTitle(pdf, pdf), "Placeholder Document");
  assert.equal(pageTitle("[page title]", pdf), "[page title]");
});

test("only official sites count, including lookalikes", () => {
  assert.equal(publisherOf("https://www.ada.gov/x"), "U.S. Department of Justice, ADA.gov");
  for (const url of ["https://notada.gov/x", "https://ada.gov.example.com/x", "javascript:alert(1)", "nonsense"]) assert.equal(publisherOf(url), undefined);
  for (const s of searches(now)) assert.ok(s.query.length < 400 && s.domains.length <= 300);
});

function fakes({ status = 200, failTopics = 0 } = {}) {
  let searched = 0;
  let asked = 0;
  return {
    now,
    asked: () => asked,
    fetch: (async () => new Response(null, { status })) as unknown as typeof fetch,
    tavily: {
      search: async () => {
        if (searched++ < failTopics) throw new Error("placeholder outage");
        return { results: [{ title: page.title, url: page.url, rawContent: page.text }, { title: "x", url: "https://example.com/", rawContent: "x" }] };
      },
      extract: async () => ({ results: [], failedResults: [] }),
    } as any,
    claude: {
      structured: async () => (asked++, { data: { changes: [found] }, source: "live", attempts: 1 }),
    } as any,
  };
}

test("end to end: one page found by every topic is read once, and a failed topic doesn't stop the run", async () => {
  const deps = fakes({ failTopics: 1 });
  const first = await runRuleRadar(deps);
  const second = await runRuleRadar(fakes());
  assert.equal(deps.asked(), 1);
  assert.equal(first.records.length, 1);
  assert.equal(first.records[0]!.id, second.records[0]!.id);
  assert.equal(first.topics.filter((t) => t.error).length, 1);
});

test("dead links are removed, and a total outage is an error", async () => {
  assert.equal((await runRuleRadar(fakes({ status: 404 }))).records.length, 0);
  assert.equal((await runRuleRadar(fakes({ status: 403 }))).records.length, 1);
  await assert.rejects(runRuleRadar(fakes({ failTopics: 99 })), /Every topic failed/);
});

test("a second run adds nothing, keeps earlier sources and dates, and isn't due again for a day", async () => {
  const { tavily, claude, fetch } = fakes();
  const ctx = Object.assign(testContext(), { tavily, claude });
  assert.ok(refreshIsDue(ctx.db));
  assert.equal((await refreshRules(ctx, { fetch, now })).added, 1);
  const again = await refreshRules(ctx, { fetch, now });
  assert.deepEqual([again.added, again.updated], [0, 1]);
  assert.ok(!refreshIsDue(ctx.db));
  assert.ok(refreshIsDue(ctx.db, new Date(Date.now() + 25 * 3_600_000)));

  const { effective_date: _, ...undated } = again.records[0]!;
  saveRules(ctx.db, [{ ...undated, sources: [{ ...undated.sources[0]!, url: "https://www.ada.gov/placeholder" }] }]);
  const [stored] = listRules(ctx.db, now);
  assert.equal(stored!.effective_date, "2027-01-01");
  assert.equal(stored!.sources.length, 2);
});

test("a passed rule becomes effective when its date arrives", () => {
  const record = check({});
  assert.ok(!("dropped" in record));
  const { db } = testContext();
  saveRules(db, [record]);
  assert.equal(listRules(db, now)[0]!.status, "passed");
  assert.equal(listRules(db, new Date("2027-01-02T12:00:00Z"))[0]!.status, "effective");
});

test("routes: everyone sees all rules, relevant ones need a known business, refresh needs an admin", async () => {
  const record = check({});
  assert.ok(!("dropped" in record));
  const ctx = testContext({ ADMIN_TOKEN: "test" });
  saveRules(ctx.db, [record, { ...record, id: "other-city", jurisdiction: "Irvine", affects_business_types: ["hotel_motel"] }]);
  const profile = BusinessProfileSchema.parse({
    id: "b1", business_type: "restaurant", city: "Westminster", facility: {}, online: {}, languages: [], owner_language: "en", source_quotes: {}, confidence: {},
  });
  ctx.db.prepare("INSERT INTO businesses (id, profile) VALUES (?, ?)").run(profile.id, JSON.stringify(profile));
  const app = createApp(ctx, [rulesModule]);
  const rules = async (path: string) => ((await (await app.request(path)).json()) as { rules: { id: string }[] }).rules;

  assert.equal((await rules("/v1/rules")).length, 2);
  const relevant = await rules("/v1/rules?relevant=1&business_id=b1");
  assert.deepEqual(relevant.map((r) => r.id), rulesFor(profile, listRules(ctx.db)).map((r) => r.id));
  assert.ok(!relevant.some((r) => r.id === "other-city"));
  assert.equal((await app.request("/v1/rules?relevant=1")).status, 401);
  assert.equal((await app.request("/v1/admin/refresh?job=rules", { method: "POST" })).status, 401);
});
