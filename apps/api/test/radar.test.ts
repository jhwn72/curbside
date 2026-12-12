// Unit tests for the lawsuit radar. All providers are mocks.
// TEST PLACEHOLDERS ONLY: every business, person, case number and URL below is made up for the test
// (example.com / example.org hosts, "Placeholder" names, case numbers in the 99999 range). None of it
// is lawsuit data and none of it ships: it never reaches the store used by the app.
import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { z } from "zod";
import { BudgetExhausted, CourtListenerClient, docketFacts, parseSearchHit, splitCaseName, Throttle } from "../src/radar/courtlistener.js";
import { businessDefendants, isLocated, locateDocket, looksLikePerson, lookupQuery, namesDefendant, stripEntitySuffix, validateMatch, type Match } from "../src/radar/locate.js";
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
  it("throttle spaces requests evenly, with a margin, and stops at the hourly cap", async () => {
    let t = 1_000_000;
    const slept: number[] = [];
    const th = new Throttle([], { perMinute: 5, perHour: 3, perDay: 10 }, { now: () => t, sleep: async (ms) => { slept.push(ms); t += ms; } });
    await th.take();
    await th.take(); // 60 s / 5 + 2 s margin
    await th.take();
    assert.deepEqual(slept, [14_000, 14_000]);
    await assert.rejects(th.take(), BudgetExhausted); // hourly cap of 3 reached
  });

  it("throttle never fires at the exact edge of the minute window", async () => {
    let t = 1_000_000;
    const th = new Throttle([t - 59_000, t - 58_000], { perMinute: 2, perHour: 99, perDay: 99 }, { now: () => t, sleep: async (ms) => { t += ms; } });
    await th.take();
    // Oldest request in the window was at t0 - 59 s; the slot opens 60 s later, plus the 2 s margin.
    assert.equal(th.timestamps.at(-1), 1_000_000 - 59_000 + 60_000 + 2_000);
  });

  it("on 429 sleeps off a short Retry-After and retries; a long one stops the source", async () => {
    let t = 1_000_000;
    const slept: number[] = [];
    const responses = [new Response("", { status: 429, headers: { "Retry-After": "20" } }), Response.json({ count: 0, next: null, results: [] })];
    const cl = new CourtListenerClient("test-token", new Throttle([], { perMinute: 99, perHour: 99, perDay: 99 }, { now: () => t, sleep: async (ms) => { t += ms; } }),
      async () => responses.shift()!, undefined, { now: () => t, sleep: async (ms) => { slept.push(ms); t += ms; } });
    const ok = await cl.searchAdaDockets({ from: "2024-12-12", to: "2026-12-12" });
    assert.equal(ok.hits.length, 0);
    assert.deepEqual(slept, [21_000]);

    const cl2 = new CourtListenerClient("test-token", new Throttle([], { perMinute: 99, perHour: 99, perDay: 99 }),
      async () => new Response("", { status: 429, headers: { "Retry-After": "3600" } }), undefined, { sleep: async () => {} });
    await assert.rejects(cl2.searchAdaDockets({ from: "2024-12-12", to: "2026-12-12" }), BudgetExhausted);
  });

  it("reads the usage endpoint and reports the tightest user window", async () => {
    const body = { current_usage: [
      { scope: "user", rate: "50/hour", used: 11, limit: 50, remaining: 39, reset_at: "2026-12-12T20:00:00+00:00", blocked: false },
      { scope: "api_usage", rate: "10/min", used: 9, limit: 10, remaining: 1, reset_at: null, blocked: false },
      { scope: "user", rate: "5/min", used: 5, limit: 5, remaining: 0, reset_at: "2026-12-12T19:20:47+00:00", blocked: true },
    ] };
    const cl = new CourtListenerClient("test-token", new Throttle([], { perMinute: 5, perHour: 50, perDay: 125 }), async () => Response.json(body));
    const u = await cl.usage();
    assert.deepEqual(u, { used: 5, remaining: 0, resetAt: "2026-12-12T19:20:47+00:00", blocked: true, scope: "5/min" });
  });

  it("resumes from the cursor only after a sweep covered the whole window", async () => {
    const froms: string[] = [];
    let fail = false;
    const fake = {
      usage: async () => undefined,
      searchAdaDockets: async (a: { from: string }) => {
        froms.push(a.from);
        if (fail) throw new BudgetExhausted("hourly", new Date());
        return { hits: [{ docket_id: 21, case_name: "P v. Placeholder Cafe", docket_number: "8:26-cv-99921", date_filed: "2026-11-30", parties: [], attorneys: [], firms: [], url: "https://www.courtlistener.com/docket/21/" }] };
      },
    } as unknown as CourtListenerClient;
    const ctx = (cursor: any) => ({ from: "2024-12-12", to: "2026-12-12", cursor, log: () => {} });
    // A cursor left by a sweep that stopped early (newest date set, window never covered): full sweep.
    const stale = { source: "courtlistener" as const, seen_keys: [] as string[], last_seen: "2026-11-07" };
    fail = true;
    const r0 = await collectCourtListener(fake, ctx(stale));
    assert.ok(r0.stopped);
    assert.equal(r0.newest, undefined, "a stopped sweep does not move the cursor");
    assert.equal((stale as any).swept_from, undefined);
    fail = false;
    await collectCourtListener(fake, ctx(stale));
    assert.equal(froms[1], "2024-12-12");
    assert.equal((stale as any).swept_from, "2024-12-12");
    const done = { ...stale, last_seen: "2026-11-30" };
    await collectCourtListener(fake, ctx(done));
    assert.equal(froms[2], "2026-11-23");
  });

  it("reads defendants and the plaintiff's firm from a docket hit", () => {
    const hit = parseSearchHit({
      docket_id: 5, caseName: "Garcia v. Placeholder Teriyaki Inc", docketNumber: "8:26-cv-99990",
      party: ["Placeholder Teriyaki Inc", "DOES 1 to 10,", "Pat Garcia", "Example Plaza, LLC", "Does"],
      firm: ["Example Access Law", "The Example Access Law"],
    })!;
    const f = docketFacts(hit);
    assert.equal(f.plaintiff, "Pat Garcia");
    assert.deepEqual(f.defendants, ["Placeholder Teriyaki Inc", "Example Plaza, LLC"]);
    assert.equal(f.plaintiff_firm, "Example Access Law");
    const later = docketFacts({ ...hit, firms: ["Example Access Law", "Example Defense LLP"] });
    assert.equal(later.plaintiff_firm, undefined, "two firms: the plaintiff's is not known");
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
    assert.match(u.searchParams.get("q")!, /court_id:cacd AND suitNature:"446 Civil Rights: Americans with Disabilities - Other" AND dateFiled:\[2024-12-12 TO 2026-12-12\] AND docketNumber:8\*$/);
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
      usage: async () => undefined,
    } as unknown as CourtListenerClient;
    const cursor = { source: "courtlistener" as const, seen_keys: [] as string[] };
    const res = await collectCourtListener(fake, { from: "2024-12-12", to: "2026-12-12", cursor, log: () => {} }, { complaints: true });
    assert.equal(res.counts.dockets_found, 3);
    assert.equal(res.counts.southern_division, 2);
    assert.equal(res.candidates.length, 1);
    assert.equal(res.candidates[0]!.docket?.case_number, "8:26-cv-99991");
    assert.ok(res.pending?.["cl:12"]);
    assert.equal(res.newest, "2026-11-02");
  });
});

// ---------------- defendant lookup ----------------

const docket = () => ({
  docket_id: 77, court: "C.D. Cal.", case_number: "8:26-cv-99977", case_name: "Pat Placeholder v. Placeholder Teriyaki Inc",
  filed_date: "2026-11-20", plaintiff: "Pat Placeholder", plaintiff_firm: "Example Access Law",
  defendants: ["Placeholder Teriyaki Inc", "Example Plaza, LLC", "Jordan Q Example"],
  nature_of_suit: "446 Civil Rights: Americans with Disabilities - Other", cause: "42:12101 Americans With Disabilities Act",
});
const LISTING = "Placeholder Teriyaki - Placentia, CA | Example Listings\nPlaceholder Teriyaki. Japanese restaurant. 99999 Example Blvd, Placentia, CA 92870.";
const docsFor = () => [
  { url: "https://www.courtlistener.com/docket/77/x/", title: "docket", publisher: "CourtListener", text: "Defendants: Placeholder Teriyaki Inc" },
  { url: "https://listings.example.com/biz/placeholder-teriyaki-placentia", title: "Placeholder Teriyaki", publisher: "listings.example.com", text: LISTING },
];
const goodMatch = (): Match => ({
  match: true, source: 2, page_kind: "directory_listing", defendant: "Placeholder Teriyaki Inc", business_name: "Placeholder Teriyaki",
  name_quote: "Placeholder Teriyaki. Japanese restaurant.", location_quote: "99999 Example Blvd, Placentia, CA 92870",
  address: "99999 Example Blvd", city: "Placentia", zip: "92870", business_type: "restaurant", ambiguous: false, confidence: 0.85, reason: "test",
});

describe("defendant lookup", () => {
  it("cleans names, skips individuals and builds one query", () => {
    assert.equal(stripEntitySuffix("Placeholder Teriyaki Inc"), "Placeholder Teriyaki");
    assert.equal(stripEntitySuffix("Example Plaza, LLC,"), "Example Plaza");
    assert.ok(looksLikePerson("Jordan Q Example"));
    assert.ok(!looksLikePerson("Placeholder Teriyaki Inc"));
    assert.deepEqual(businessDefendants(docket()), ["Placeholder Teriyaki Inc", "Example Plaza, LLC"]);
    assert.equal(lookupQuery(docket()), "Placeholder Teriyaki Example Plaza Orange County CA");
    assert.equal(lookupQuery({ ...docket(), defendants: ["Jordan Q Example"] }), null);
    assert.ok(namesDefendant("Visit placeholder teriyaki today", "Placeholder Teriyaki Inc"));
    assert.ok(!namesDefendant("Placeholder Teriyakiya", "Placeholder Teriyaki Inc"));
  });

  it("accepts a listing that names the defendant in an OC city, with docket and listing as sources", () => {
    const r = validateMatch(goodMatch(), docket(), docsFor());
    assert.ok(isLocated(r));
    if (!isLocated(r)) return;
    assert.equal(r.draft.city, "Placentia");
    assert.equal(r.draft.location_precision, "address");
    assert.equal(r.draft.zip, "92870");
    assert.equal(r.draft.case_number, "8:26-cv-99977");
    assert.deepEqual(r.draft.sources.map((s) => s.url), ["https://www.courtlistener.com/docket/77/x/", "https://listings.example.com/biz/placeholder-teriyaki-placentia"]);
    assert.deepEqual(r.draft.laws_cited, []); // docket doc in this test has no cause line
    const cityOnly = validateMatch({ ...goodMatch(), address: null, location_quote: "Placentia, CA" }, docket(), docsFor());
    assert.ok(isLocated(cityOnly) && cityOnly.draft.location_precision === "city");
  });

  it("drops uncertain, non-OC, unquoted and non-listing matches", () => {
    const why = (m: Partial<Match>) => (validateMatch({ ...goodMatch(), ...m }, docket(), docsFor()) as any).reason as string;
    assert.match(why({ match: false }), /no clear listing/);
    assert.match(why({ ambiguous: true }), /more than one/);
    assert.match(why({ page_kind: "registry" }), /not a listing/);
    assert.match(why({ page_kind: "property_or_landlord" }), /not a listing/);
    assert.match(why({ confidence: 0.5 }), /confidence/);
    assert.match(why({ city: "Long Beach" }), /not Orange County/);
    assert.match(why({ location_quote: "99999 Example Blvd, Anaheim" }), /location quote not found/);
    assert.match(why({ name_quote: "Japanese restaurant." }), /does not match the defendant/);
    assert.match(why({ defendant: "Jordan Q Example" }), /not a business defendant/);
    assert.match(why({ source: 1 }), /not a listing/);
  });

  it("looks up a docket with one search and one Claude call; drops when no result names the defendant", async () => {
    const queries: string[] = [];
    const search: WebSearch = {
      search: async (q) => {
        queries.push(q);
        return [
          { url: "https://listings.example.com/biz/placeholder-teriyaki-placentia", title: "Placeholder Teriyaki - Placentia, CA", content: LISTING },
          { url: "https://www.courtlistener.com/docket/77/x/", title: "docket", content: "Placeholder Teriyaki Inc" },
          { url: "https://other.example.com/unrelated", title: "Unrelated Sushi", content: "Unrelated Sushi, Anaheim" },
        ];
      },
      extract: async () => [],
    };
    let prompt = "";
    const llm: LlmClient = {
      async structured({ schema, prompt: p }) {
        prompt = p;
        return schema.parse(goodMatch());
      },
    };
    const r = await locateDocket(search, llm, docket(), "https://www.courtlistener.com/docket/77/x/");
    assert.ok(isLocated(r));
    assert.equal(queries.length, 1);
    assert.doesNotMatch(prompt, /https?:/, "the model never sees URLs");
    assert.doesNotMatch(prompt, /Unrelated Sushi/, "results that do not name a defendant are not sent");

    const none = await locateDocket({ search: async () => [], extract: async () => [] }, llm, docket(), "https://www.courtlistener.com/docket/77/x/");
    assert.match((none as any).reason, /no listing/);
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

  it("turns Southern Division dockets into records via the defendant lookup, once", async () => {
    const db = openDb(":memory:");
    const store = new SqliteRadarStore(db);
    let pages = 0;
    const cl = {
      usage: async () => undefined,
      searchAdaDockets: async () => {
        pages++;
        return { hits: [
          parseSearchHit({ docket_id: 77, caseName: "Pat Placeholder v. Placeholder Teriyaki Inc", docketNumber: "8:26-cv-99977", dateFiled: "2026-11-20",
            party: ["Placeholder Teriyaki Inc", "Pat Placeholder", "Does"], firm: ["Example Access Law"], docket_absolute_url: "/docket/77/x/" })!,
          parseSearchHit({ docket_id: 78, caseName: "Pat Placeholder v. Jordan Q Example", docketNumber: "8:26-cv-99978", dateFiled: "2026-11-19",
            party: ["Jordan Q Example", "Pat Placeholder"], firm: ["Example Access Law"], docket_absolute_url: "/docket/78/x/" })!,
        ] };
      },
    } as unknown as CourtListenerClient;
    const search: WebSearch = {
      search: async (q) => (q.startsWith("Placeholder Teriyaki") ? [{ url: "https://listings.example.com/biz/placeholder-teriyaki-placentia", title: "Placeholder Teriyaki - Placentia, CA", content: LISTING }] : []),
      extract: async () => [],
    };
    let claudeCalls = 0;
    const llm: LlmClient = { async structured({ schema }) { claudeCalls++; return schema.parse(goodMatch()); } };
    const deps = { store, llm, search, courtListener: () => cl, fetchImpl: async () => new Response(null, { status: 403 }), now: () => new Date(NOW) };
    const r1 = await refreshLawsuits(deps, { months: 24, sources: ["courtlistener"] });
    const rep = r1.sources[0]!;
    assert.equal(rep.counts.located, 1);
    assert.equal(rep.created, 1);
    assert.deepEqual(rep.rejected.map((x) => x.reason), ["lookup: only individuals named as defendants"]);
    assert.equal(r1.totals.records, 1, "listing and docket were verified by the providers this run, so a 403 to HEAD does not drop it");
    assert.equal(r1.totals.pending_dockets, 1);
    const rec = Object.values((await store.load()).records)[0]!;
    assert.equal(rec.business_name, "Placeholder Teriyaki");
    assert.equal(rec.plaintiff_firm, "Example Access Law");
    assert.deepEqual(rec.laws_cited, []);
    assert.equal(rec.sources.length, 2);

    const r2 = await refreshLawsuits(deps, { months: 24, sources: ["courtlistener"] });
    assert.equal(r2.totals.records, 1);
    assert.equal(r2.sources[0]!.counts.locate_attempted, 0, "a dropped docket is not looked up again for 30 days");
    assert.equal(claudeCalls, 1);
    assert.equal(pages, 2);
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
