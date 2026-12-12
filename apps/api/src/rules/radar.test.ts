// Tests the plumbing with [placeholder] text. No real or made-up rules appear here.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "./collect";
import type { FoundChange } from "./extract";
import { runRuleRadar } from "./radar";
import { publisherOf, searches } from "./sources";
import { mergeChanges, printsDate, toRuleChange } from "./verify";

const now = new Date("2026-12-12T12:00:00Z");
const page: Page = {
  title: "[page title]", url: "https://www.dgs.ca.gov/placeholder", publisher: "[publisher]",
  text: "**[Placeholder Rule 1]** is a [placeholder sentence] on the page. It takes effect January 1, 2027.",
};
const found: FoundChange = {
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
  assert.equal(record.sources[0].url, page.url);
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

test("the same rule from two pages becomes one record with both sources", () => {
  const a = check({});
  assert.ok(!("dropped" in a));
  const b = { ...a, confidence: 0.95, sources: [{ ...a.sources[0], url: "https://www.ada.gov/placeholder" }] };
  const merged = mergeChanges([a, b, a]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].sources.length, 2);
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
      messages: { parse: async () => (asked++, { stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, parsed_output: { changes: [found] } }) },
    } as any,
  };
}

test("end to end: one page found by every topic is read once, and a failed topic doesn't stop the run", async () => {
  const deps = fakes({ failTopics: 1 });
  const first = await runRuleRadar(deps);
  const second = await runRuleRadar(fakes());
  assert.equal(deps.asked(), 1);
  assert.equal(first.records.length, 1);
  assert.equal(first.records[0].id, second.records[0].id);
  assert.equal(first.topics.filter((t) => t.error).length, 1);
});

test("dead links are removed, and a total outage is an error", async () => {
  assert.equal((await runRuleRadar(fakes({ status: 404 }))).records.length, 0);
  assert.equal((await runRuleRadar(fakes({ status: 403 }))).records.length, 1);
  await assert.rejects(runRuleRadar(fakes({ failTopics: 99 })), /Every topic failed/);
});
