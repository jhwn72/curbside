// Unit tests for the lawsuit radar. All providers are mocks.
// TEST PLACEHOLDERS ONLY: every business, person, case number and URL below is made up for the test
// (example.com / example.org hosts, "Placeholder" names, case numbers in the 99999 range). None of it
// is lawsuit data and none of it ships: it never reaches the store used by the app.
import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { z } from "zod";
import { BudgetExhausted, CourtListenerClient, parseSearchHit, splitCaseName, Throttle } from "../src/radar/courtlistener.js";
import { isRejection, keywordIssues, lawsCited, numberedSources, validateExtracted, type Extracted } from "../src/radar/extract.js";
import { checkRecords } from "../src/radar/linkcheck.js";
import { normCaseNumber, partyCounts, stableId, upsert } from "../src/radar/merge.js";
import { normalizeOcCity } from "../src/radar/oc.js";
import type { LlmClient, SearchHit, WebSearch } from "../src/radar/providers.js";
import { createApp } from "../src/app.js";
import { openDb } from "../src/db/index.js";
import { discoverModules } from "../src/modules.js";
import { testContext } from "./helpers.js";
import { refreshLawsuits } from "../src/radar/run.js";
import type { Candidate } from "../src/radar/schema.js";
import { canonicalUrl, collectCourtListener, isUsableUrl, parseCcdaPage } from "../src/radar/sources.js";
import { SqliteRadarStore } from "../src/radar/store.js";

const NOW = "2026-12-12T12:00:00.000Z";

const ARTICLE_TEXT =
  "Placeholder Pho House, a restaurant at 99999 Example Avenue, Westminster, was sued in federal court on Nov. 3, 2026. " +
  "The complaint says the parking lot had no van accessible space and the restroom mirror was mounted too high. " +
  "The plaintiff, Pat Placeholder, is represented by Example Access Law Group. The case number is 8:26-cv-99999.";

const newsCandidate = (): Candidate => ({
  source: "tavily_news",
  key: "https://news.example.com/placeholder-story",
  docs: [{ url: "https://news.example.com/placeholder-story", title: "Placeholder story", publisher: "Example News", published_at: "2026-11-05", text: ARTICLE_TEXT }],
});

const goodExtraction = (): Extracted => ({
  business_name: "Placeholder Pho House",
  business_type: "restaurant",
  name_quote: { source: 1, quote: "Placeholder Pho House, a restaurant at 99999 Example Avenue" },
  address: "99999 Example Avenue",
  city: "Westminster",
  zip: null,
  location_quote: { source: 1, quote: "99999 Example Avenue, Westminster" },
  filed_date: "2026-11-03",
  filed_date_quote: { source: 1, quote: "was sued in federal court on Nov. 3, 2026" },
  case_number: "8:26-cv-99999",
  plaintiff: "Pat Placeholder",
  plaintiff_firm: "Example Access Law Group",
  issues_quoted: [
    { source: 1, quote: "the parking lot had no van accessible space" },
    { source: 1, quote: "the restroom mirror was mounted too high" },
    { source: 1, quote: "a quote the model made up" },
  ],
  outcome: null,
  confidence: 0.9,
});

describe("OC cities", () => {
  it("normalizes OC cities and rejects others", () => {
    assert.equal(normalizeOcCity("SANTA ANA, CA 92701"), "Santa Ana");
    assert.equal(normalizeOcCity("City of Orange"), "Orange");
    assert.equal(normalizeOcCity("Midway City"), "Midway City");
    assert.equal(normalizeOcCity("Long Beach"), null);
    assert.equal(normalizeOcCity("Pomona"), null);
    assert.equal(normalizeOcCity(""), null);
  });
});

describe("CourtListener", () => {
  it("throttle waits for the per-minute window and stops at the hourly cap", async () => {
    let t = 1_000_000;
    const slept: number[] = [];
    const th = new Throttle([], { perMinute: 2, perHour: 3, perDay: 10 }, { now: () => t, sleep: async (ms) => { slept.push(ms); t += ms; } });
    await th.take();
    await th.take();
    await th.take(); // third in the same minute waits ~60 s
    assert.equal(slept.length, 1);
    assert.ok(slept[0]! >= 59_000 && slept[0]! <= 61_000);
    await assert.rejects(th.take(), BudgetExhausted); // hourly cap of 3 reached
  });

  it("parses search hits in both field styles and splits case names", () => {
    const a = parseSearchHit({ docket_id: 1, caseName: "Pat Placeholder v. Example Owner LLC et al", docketNumber: "8:26-cv-99999", dateFiled: "2026-11-03T00:00:00-08:00", docket_absolute_url: "/docket/1/x/" });
    assert.equal(a?.date_filed, "2026-11-03");
    assert.equal(a?.url, "https://www.courtlistener.com/docket/1/x/");
    const b = parseSearchHit({ id: 2, case_name: "A v. B", docket_number: "2:26-cv-99998" });
    assert.equal(b?.docket_number, "2:26-cv-99998");
    assert.equal(parseSearchHit({ foo: 1 }), null);
    assert.deepEqual(splitCaseName("Pat Placeholder v. Example Owner LLC et al"), { plaintiff: "Pat Placeholder", defendant: "Example Owner LLC" });
  });

  it("sends token auth and the documented search parameters", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchMock = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return Response.json({ count: 0, next: null, results: [] });
    };
    const cl = new CourtListenerClient("test-token", new Throttle([], { perMinute: 99, perHour: 99, perDay: 99 }), fetchMock);
    await cl.searchAdaDockets({ from: "2024-12-12", to: "2026-12-12" });
    const u = new URL(calls[0]!.url);
    assert.equal(u.pathname, "/api/rest/v4/search/");
    assert.equal(u.searchParams.get("type"), "d");
    assert.equal(u.searchParams.get("order_by"), "dateFiled desc");
    assert.match(u.searchParams.get("q")!, /court_id:cacd AND suitNature:"446 Civil Rights: Americans with Disabilities - Other" AND dateFiled:\[2024-12-12 TO 2026-12-12\]/);
    assert.equal((calls[0]!.init!.headers as Record<string, string>).Authorization, "Token test-token");
  });

  it("keeps only Southern Division dockets and parks those without a sourced city", async () => {
    const fake = {
      searchAdaDockets: async () => ({
        hits: [
          { docket_id: 11, case_name: "P v. Placeholder Market", docket_number: "8:26-cv-99991", date_filed: "2026-11-01", parties: [], attorneys: [], firms: [], url: "https://www.courtlistener.com/docket/11/" },
          { docket_id: 12, case_name: "P v. Placeholder Diner", docket_number: "8:26-cv-99992", date_filed: "2026-11-02", parties: [], attorneys: [], firms: [], url: "https://www.courtlistener.com/docket/12/" },
          { docket_id: 13, case_name: "P v. LA Placeholder", docket_number: "2:26-cv-99993", date_filed: "2026-11-02", parties: [], attorneys: [], firms: [], url: "https://www.courtlistener.com/docket/13/" },
        ],
      }),
      complaintText: async (id: number) => (id === 11 ? { text: "x".repeat(300), url: "https://www.courtlistener.com/docket/11/1/", description: "Complaint" } : null),
    } as unknown as CourtListenerClient;
    const cursor = { source: "courtlistener" as const, seen_keys: [] as string[] };
    const res = await collectCourtListener(fake, { from: "2024-12-12", to: "2026-12-12", cursor, log: () => {} });
    assert.equal(res.counts.dockets_found, 3);
    assert.equal(res.counts.southern_division, 2);
    assert.equal(res.candidates.length, 1);
    assert.equal(res.candidates[0]!.docket?.case_number, "8:26-cv-99991");
    assert.ok(res.pending?.["cl:12"]);
    assert.equal(res.newest, "2026-11-02");
  });
});

describe("extraction checks", () => {
  it("numbers sources without exposing URLs to the model", () => {
    const s = numberedSources(newsCandidate().docs);
    assert.match(s, /<source index="1">/);
    assert.doesNotMatch(s, /news\.example\.com/);
  });

  it("accepts a well-sourced record and drops quotes not in the source", () => {
    const d = validateExtracted(goodExtraction(), newsCandidate());
    assert.ok(!isRejection(d));
    if (isRejection(d)) return;
    assert.equal(d.city, "Westminster");
    assert.equal(d.location_precision, "address");
    assert.equal(d.filed_date, "2026-11-03");
    assert.deepEqual(d.issues_quoted, ["the parking lot had no van accessible space", "the restroom mirror was mounted too high"]);
    assert.deepEqual(d.sources.map((s) => s.url), ["https://news.example.com/placeholder-story"]);
    assert.ok(d.laws_cited.length === 0); // the article names no statute
  });

  it("rejects low confidence, non-OC cities, unsourced names and unsourced cities", () => {
    const c = newsCandidate();
    assert.match((validateExtracted({ ...goodExtraction(), confidence: 0.5 }, c) as any).reason, /confidence/);
    assert.match((validateExtracted({ ...goodExtraction(), city: "Long Beach", location_quote: { source: 1, quote: "Westminster" } }, c) as any).reason, /not in Orange County/);
    assert.match((validateExtracted({ ...goodExtraction(), name_quote: { source: 1, quote: "Invented Bistro was sued" } }, c) as any).reason, /not found/);
    assert.match((validateExtracted({ ...goodExtraction(), city: "Irvine" }, c) as any).reason, /does not contain the city/);
    assert.match((validateExtracted({ ...goodExtraction(), name_quote: { source: 7, quote: "Placeholder Pho House" } }, c) as any).reason, /not found/);
  });

  it("drops an unsourced filing date and address", () => {
    const d = validateExtracted({ ...goodExtraction(), filed_date: "2026-10-01", filed_date_quote: { source: 1, quote: "filed Oct 1" }, address: "1 Other Street" }, newsCandidate());
    assert.ok(!isRejection(d));
    if (isRejection(d)) return;
    assert.equal(d.filed_date, undefined);
    assert.equal(d.address, undefined);
    assert.equal(d.location_precision, "city");
  });

  it("docket facts override the model", () => {
    const c: Candidate = {
      ...newsCandidate(),
      source: "courtlistener",
      docket: { docket_id: 5, court: "C.D. Cal.", case_number: "8:26-cv-99999", case_name: "Pat Placeholder v. Owner", filed_date: "2026-11-02", plaintiff: "Pat Placeholder", defendants: ["Owner"] },
    };
    const d = validateExtracted({ ...goodExtraction(), case_number: "8:26-cv-11111", filed_date: null, filed_date_quote: null }, c);
    assert.ok(!isRejection(d));
    if (isRejection(d)) return;
    assert.equal(d.case_number, "8:26-cv-99999");
    assert.equal(d.filed_date, "2026-11-02");
    assert.equal(d.court, "C.D. Cal.");
  });

  it("finds laws and issue keywords deterministically", () => {
    assert.deepEqual(lawsCited(["violated the Americans with Disabilities Act and the Unruh Civil Rights Act; see 11B-502.2"]), ["ADA Title III", "Unruh Act", "CBC 11B-502.2"]);
    assert.deepEqual(keywordIssues(["no van accessible parking", "website lacks alt text"]).sort(), ["parking", "website"]);
  });
});

describe("merge and dedupe", () => {
  const draft = () => {
    const d = validateExtracted(goodExtraction(), newsCandidate());
    if (isRejection(d)) throw new Error(d.reason);
    return { ...d, issues: ["parking", "restroom"] as ("parking" | "restroom")[] };
  };

  it("uses a stable id from court and normalized case number", () => {
    assert.equal(normCaseNumber("8:26-cv-99999-ABC-DEF"), "8:26-cv-99999");
    assert.equal(normCaseNumber("8:26cv99999"), "8:26-cv-99999");
    const a = draft();
    assert.equal(stableId(a), stableId({ ...a, case_number: "8:26cv99999" }));
  });

  it("merges the same case from two sources instead of duplicating", () => {
    const records = {};
    const first = upsert(records, draft(), NOW);
    const second = upsert(records, {
      ...draft(),
      location_precision: "city",
      address: undefined,
      issues: ["website"],
      sources: [{ title: "Other", url: "https://other.example.org/story", publisher: "Other Example" }],
    }, NOW);
    assert.equal(first.created, true);
    assert.equal(second.created, false);
    const all = Object.values(records) as any[];
    assert.equal(all.length, 1);
    assert.equal(all[0].sources.length, 2);
    assert.deepEqual(all[0].issues.sort(), ["parking", "restroom", "website"]);
    assert.equal(all[0].location_precision, "address"); // most precise kept
  });

  it("merges same business + month + firm when there is no case number", () => {
    const records = {};
    const base = { ...draft(), case_number: undefined, court: undefined };
    upsert(records, base, NOW);
    upsert(records, { ...base, sources: [{ title: "x", url: "https://other.example.org/2", publisher: "x" }] }, NOW);
    upsert(records, { ...base, filed_date: "2026-08-01" }, NOW); // different month → separate suit
    assert.equal(Object.keys(records).length, 2);
  });

  it("counts firms and plaintiffs from records only", () => {
    const records: Record<string, any> = {};
    upsert(records, draft(), NOW);
    const counts = partyCounts(Object.values(records), "plaintiff_firm");
    assert.equal(counts[0]!.name, "Example Access Law Group");
    assert.equal(counts[0]!.total, 1);
    assert.deepEqual(counts[0]!.by_city, { Westminster: 1 });
    assert.deepEqual(Object.keys(counts[0]!), ["name", "total", "by_month", "by_city", "record_ids"]);
  });
});

describe("link checker", () => {
  it("removes dead sources and drops records with none left", async () => {
    const records: any[] = [
      { id: "a", business_name: "A", sources: [{ url: "https://dead.example.com/x" }, { url: "https://live.example.com/y" }] },
      { id: "b", business_name: "B", sources: [{ url: "https://dead.example.com/z" }] },
      { id: "c", business_name: "C", sources: [{ url: "https://blocked.example.com/w" }] },
    ];
    const fetchMock = async (url: string) =>
      new Response(null, { status: url.includes("dead") ? 404 : url.includes("blocked") ? 403 : 200 });
    const res = await checkRecords(records, {}, { fetchImpl: fetchMock, nowIso: NOW });
    assert.deepEqual(res.kept.map((r) => r.id), ["a"]);
    assert.equal(res.kept[0]!.sources.length, 1);
    assert.deepEqual(res.dropped.map((d) => [d.id, d.reason]).sort(), [["b", "all sources dead"], ["c", "no source could be verified"]]);
  });

  it("treats URLs a provider just returned as verified", async () => {
    const records: any[] = [{ id: "c", business_name: "C", sources: [{ url: "https://www.courtlistener.com/docket/1/" }] }];
    const res = await checkRecords(records, {}, { fetchImpl: async () => new Response(null, { status: 403 }), nowIso: NOW, apiVerifiedUrls: new Set(["https://www.courtlistener.com/docket/1/"]) });
    assert.equal(res.kept.length, 1);
  });
});

describe("source helpers", () => {
  it("filters social and archive URLs and canonicalizes", () => {
    assert.equal(isUsableUrl("https://www.facebook.com/x"), false);
    assert.equal(isUsableUrl("https://web.archive.org/web/1/https://news.example.com"), false);
    assert.equal(isUsableUrl("https://news.example.com/a"), true);
    assert.equal(canonicalUrl("https://www.news.example.com/a/?utm_source=x#top"), "https://news.example.com/a");
  });

  it("parses CCDA tables deterministically", () => {
    const md = [
      "# Top Ten Alleged Construction-Related Disability Access Violations Example Period",
      "| **Rank** | **Violation Description** | **Total Selected** |",
      "| --- | --- | --- |",
      "| **1** | **Parking:** Example description | 10 |",
      "| **2** | **Restrooms:** Example description | 7 |",
    ].join("\n");
    const stats = parseCcdaPage("https://www.dgs.ca.gov/example", "", md, NOW);
    assert.equal(stats.length, 2);
    assert.deepEqual([stats[0]!.rank, stats[0]!.count, stats[0]!.label, stats[0]!.period], [1, 10, "Parking: Example description", "Example Period"]);
  });
});

// ---------------- end-to-end with mocks ----------------

function fakeLlm(): LlmClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async structured<S extends z.ZodType>({ toolName, schema }: { toolName: string; schema: S }): Promise<z.infer<S>> {
      calls.push(toolName);
      const out =
        toolName === "screen_page" ? { about_accessibility_suit: true, in_orange_county_ca: true, names_specific_business: true, reason: "test" }
        : toolName === "report_lawsuits" ? { records: [goodExtraction()] }
        : { items: [{ index: 1, categories: ["parking"] }, { index: 2, categories: ["restroom"] }] };
      return schema.parse(out) as z.infer<S>;
    },
  };
}

function fakeSearch(): WebSearch {
  const hit: SearchHit = { url: "https://news.example.com/placeholder-story", title: "Placeholder story", content: ARTICLE_TEXT, publishedDate: "2026-11-05" };
  return {
    search: async (q, opts) => (opts?.includeDomains?.includes("dgs.ca.gov") ? [] : q.includes("Orange County restaurant") ? [hit] : []),
    extract: async () => [],
  };
}

describe("refresh job", () => {
  it("creates records, and a second run creates no duplicates", async () => {
    const db = openDb(":memory:");
    const store = new SqliteRadarStore(db);
    const llm = fakeLlm();
    const deps = {
      store, llm, search: fakeSearch(), fetchImpl: async () => new Response(null, { status: 200 }), now: () => new Date(NOW),
      geocode: async () => ({ lat: 33.75, lng: -117.99 }),
    };
    const r1 = await refreshLawsuits(deps, { months: 24 });
    assert.equal(r1.totals.records, 1);
    assert.equal(r1.totals.created_this_run, 1);
    assert.equal(r1.sources.find((s) => s.source === "courtlistener")?.skipped, "COURTLISTENER_TOKEN missing");
    const state = await store.load();
    const rec = Object.values(state.records)[0]!;
    assert.deepEqual(rec.issues, ["parking", "restroom"]);
    assert.equal(rec.sources[0]!.url, "https://news.example.com/placeholder-story");
    assert.equal(rec.lat, 33.75); // from the fake geocoder
    assert.equal(state.cursors.tavily_news?.last_seen, "2026-11-05");
    assert.equal((db.prepare("SELECT link_status FROM lawsuit_sources").get() as any).link_status, "ok");
    assert.equal((db.prepare("SELECT name FROM firms").get() as any).name, "Example Access Law Group");

    const callsBefore = llm.calls.length;
    const r2 = await refreshLawsuits(deps, { months: 24 });
    assert.equal(r2.totals.records, 1);
    assert.equal(r2.totals.created_this_run, 0);
    assert.equal(llm.calls.length, callsBefore, "seen items are not re-sent to Claude");
    assert.equal((db.prepare("SELECT count(*) AS n FROM lawsuits").get() as any).n, 1);
    assert.equal((db.prepare("SELECT count(*) AS n FROM lawsuit_sources").get() as any).n, 1);
  });

  it("admin route checks the token, runs job=lawsuits and passes other jobs on", async () => {
    const ctx = testContext({ ADMIN_TOKEN: "secret" });
    const app = createApp(ctx, await discoverModules());
    const post = (q: string, auth?: string) =>
      app.request(`/v1/admin/refresh${q}`, { method: "POST", headers: auth ? { authorization: auth } : {} });
    assert.equal((await post("?job=lawsuits")).status, 401);
    assert.equal((await post("?job=lawsuits", "Bearer wrong")).status, 401);
    assert.equal((await post("", "Bearer secret")).status, 400);
    assert.equal((await post("?job=not-a-job", "Bearer secret")).status, 404); // no other module claims it here
    const ok = await post("?job=lawsuits&sources=ccda", "Bearer secret");
    assert.equal(ok.status, 200);
    const body = (await ok.json()) as any;
    assert.equal(body.sources.length, 1);
    assert.equal(body.sources[0].skipped, "TAVILY_API_KEY missing");
  });
});
