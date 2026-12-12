// Tests for Tavily docket discovery and query rotation. All providers are mocks.
// TEST PLACEHOLDERS ONLY: every business, person, case number and page id below is made up
// ("Placeholder" names, case numbers in the 99999 range, page ids 999xxx). None of it is lawsuit
// data and none of it ships: it never reaches the store used by the app.
import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { z } from "zod";
import {
  caseNumbersIn, datesIn, docketQueries, docketSite, pageKey, validatePage, isFinding, type PageFacts,
} from "../src/radar/dockets.js";
import { openDb } from "../src/db/index.js";
import type { LlmClient, SearchHit, WebSearch } from "../src/radar/providers.js";
import { formatReport, refreshLawsuits } from "../src/radar/run.js";
import type { SourceCursor, SourceDoc } from "../src/radar/schema.js";
import { isUsableUrl, newsQueries, pickQueries, queryKey, recordQuery, timeSlices, type AdapterCtx } from "../src/radar/sources.js";
import { SqliteRadarStore } from "../src/radar/store.js";

const NOW = "2026-12-12T12:00:00.000Z";
const WINDOW = { from: "2024-12-12", to: "2026-12-12" };
const ctxFor = (cursor: Partial<SourceCursor> = {}): AdapterCtx => ({ ...WINDOW, cursor: { source: "tavily_dockets", seen_keys: [], ...cursor }, log: () => {} });

// A complaint that names the defendant but not where the business is: parked for the lookup.
const PM_URL = "https://storage.courtlistener.com/recap/gov.uscourts.cacd.999001/gov.uscourts.cacd.999001.1.0.pdf";
const PM_TEXT = `Case 8:26-cv-99901 Document 1 Filed 08/28/26 Page 1 of 9 1 Example Access Law Apc 2 Attorneys for Plaintiff 3 UNITED STATES DISTRICT COURT 4 CENTRAL DISTRICT OF CALIFORNIA 5 PAT PLACEHOLDER, Plaintiff, vs. 6 PLACEHOLDER TACOS LLC; and DOES 1 to 10, Defendants. 7 COMPLAINT FOR VIOLATIONS OF THE 8 AMERICANS WITH DISABILITIES ACT OF 1990 ${"Allegations. ".repeat(80)}`;
const pmDoc = (): SourceDoc => ({ url: PM_URL, title: "gov.uscourts.cacd.999001.1.0.pdf", publisher: "CourtListener (RECAP)", text: PM_TEXT });

const pmFacts = (): PageFacts => ({
  is_case_record: true, court: "cacd_federal", court_quote: "UNITED STATES DISTRICT COURT 4 CENTRAL DISTRICT OF CALIFORNIA", case_number: "8:26-cv-99901",
  filed_date: "2026-08-28", filed_date_quote: "Document 1 Filed 08/28/26", claim_quote: "VIOLATIONS OF THE AMERICANS WITH DISABILITIES ACT",
  defendants: [{ name: "Placeholder Tacos LLC", quote: "PLACEHOLDER TACOS LLC; and DOES 1 to 10, Defendants." }], plaintiff: "Pat Placeholder",
  plaintiff_firm: "Example Access Law Apc", business: null, issues_quoted: [],
});

// A complaint as RECAP prints it: pleading line numbers run through the text.
const COMPLAINT_URL = "https://storage.courtlistener.com/recap/gov.uscourts.cacd.999002/gov.uscourts.cacd.999002.1.0.pdf";
const COMPLAINT_TEXT = `Case 8:26-cv-99902-ABC-DEF Document 1 Filed 09/14/26 Page 1 of 9 1 UNITED STATES DISTRICT COURT 2 CENTRAL DISTRICT OF CALIFORNIA 3 JORDAN PLACEHOLDER, Plaintiff, vs. 4 ALEX Q EXAMPLE; and DOES 1 to 10, Defendants. 5 1. VIOLATIONS OF THE 6 AMERICANS WITH DISABILITIES 7 ACT 2. VIOLATIONS OF THE UNRUH CIVIL RIGHTS ACT 8 Defendants are the owners of the real property for a bakery known as Placeholder 9 Bakery (“Business”) located at or about 99999 Example Ave., Fullerton, California. 10 The entrance had a step instead of a ramp. ${"Allegations. ".repeat(60)}`;
const complaintDoc = (): SourceDoc => ({ url: COMPLAINT_URL, title: "gov.uscourts.cacd.999002.1.0.pdf", publisher: "CourtListener (RECAP)", text: COMPLAINT_TEXT });
const complaintFacts = (): PageFacts => ({
  is_case_record: true, court: "cacd_federal", court_quote: "UNITED STATES DISTRICT COURT CENTRAL DISTRICT OF CALIFORNIA", case_number: "8:26-cv-99902",
  filed_date: "2026-09-14", filed_date_quote: "Document 1 Filed 09/14/26",
  claim_quote: "1. VIOLATIONS OF THE AMERICANS WITH DISABILITIES ACT", // clean quote: the page interleaves line numbers
  defendants: [{ name: "Alex Q Example", quote: "ALEX Q EXAMPLE; and DOES 1 to 10, Defendants." }], plaintiff: "Jordan Placeholder", plaintiff_firm: null,
  business: { name: "Placeholder Bakery", name_quote: "a bakery known as Placeholder Bakery", address: "99999 Example Ave.", city: "Fullerton", zip: null,
    location_quote: "located at or about 99999 Example Ave., Fullerton, California", business_type: "cafe_bakery" },
  issues_quoted: ["The entrance had a step instead of a ramp."],
});

describe("docket sites", () => {
  it("accepts RECAP complaint files only and collapses URL variants to one key", () => {
    assert.equal(docketSite(PM_URL)?.publisher, "CourtListener (RECAP)");
    assert.equal(pageKey("http://storage.courtlistener.com/recap/gov.uscourts.cacd.999001/gov.uscourts.cacd.999001.1.0_2.pdf"), pageKey(PM_URL));
    assert.notEqual(pageKey(COMPLAINT_URL), pageKey(PM_URL));
    assert.equal(docketSite("https://storage.courtlistener.com/recap/gov.uscourts.cand.999004/gov.uscourts.cand.999004.1.0.pdf"), undefined, "other districts");
    // Terms or robots.txt forbid automated reading of these: never read, never used as sources by any adapter.
    for (const url of [
      "https://www.pacermonitor.com/public/case/999001/Pat_Placeholder_v_Placeholder_Tacos_LLC",
      "https://www.courtlistener.com/docket/999003/1/pat-placeholder-v-example/",
      "https://trellis.law/doc/999005/complaint",
      "https://unicourt.com/case/ca-ora-placeholder-999006",
      "https://dockets.justia.com/docket/california/cacdce/8:2026cv99907/999007",
    ]) {
      assert.equal(docketSite(url), undefined, url);
      assert.equal(isUsableUrl(url), false, url);
    }
  });

  it("reads dates and case numbers in the formats the sites print", () => {
    assert.deepEqual(datesIn("Case Filed: | Aug 28, 2026"), ["2026-08-28"]);
    assert.deepEqual(datesIn("Document 1 Filed 09/14/26 Page 1"), ["2026-09-14"]);
    assert.deepEqual(datesIn("On November 2, 2026 a Complaint was filed"), ["2026-11-02"]);
    assert.deepEqual(datesIn("filed 2026-07-01"), ["2026-07-01"]);
    assert.deepEqual(caseNumbersIn("Case 8:26-cv-99902-ABC-DEF and 8:2026cv99901 and 30-2026-09999999-CU-CR-CJC").sort(), ["30-2026-09999999-CU-CR-CJC", "8:26-cv-99901", "8:26-cv-99902"]);
  });

  it("builds seeded, interleaved queries over the RECAP file store", () => {
    const qs = docketQueries(ctxFor(), { plaintiffs: ["Pat Placeholder"], firms: ["Example Access Law"] });
    assert.ok(qs[0]!.q.startsWith("Pat Placeholder Plaintiff complaint"));
    assert.ok(qs[1]!.q.startsWith("Complaint Central District of California 8:26-cv"));
    assert.ok(qs.every((q) => q.opts.includeDomains?.join() === "storage.courtlistener.com"));
  });
});

describe("docket page checks", () => {
  it("turns a complaint without a location into verified facts, parked for the lookup", () => {
    const v = validatePage(pmFacts(), pmDoc(), WINDOW);
    assert.ok(isFinding(v));
    assert.equal(v.facts.court, "C.D. Cal.");
    assert.equal(v.facts.case_number, "8:26-cv-99901");
    assert.equal(v.facts.filed_date, "2026-08-28");
    assert.deepEqual(v.facts.defendants, ["Placeholder Tacos LLC"]);
    assert.equal(v.facts.plaintiff_firm, "Example Access Law Apc");
    assert.equal(v.draft, undefined, "the page does not say where the business is");
  });

  it("places the business from a complaint, through pleading line numbers, even when only owners are sued", () => {
    const v = validatePage(complaintFacts(), complaintDoc(), WINDOW);
    assert.ok(isFinding(v));
    assert.equal(v.draft?.business_name, "Placeholder Bakery");
    assert.equal(v.draft?.city, "Fullerton");
    assert.equal(v.draft?.address, "99999 Example Ave.");
    assert.equal(v.draft?.location_precision, "address");
    assert.deepEqual(v.draft?.sources.map((s) => s.url), [COMPLAINT_URL]);
    assert.deepEqual(v.draft?.issues_quoted, ["The entrance had a step instead of a ramp."]);
    assert.ok(v.draft?.laws_cited.includes("Unruh Act"));
  });

  it("rejects what the page does not state, other divisions, other places and the window", () => {
    const reason = (p: Partial<PageFacts>, doc = pmDoc()) => {
      const v = validatePage({ ...pmFacts(), ...p }, doc, WINDOW);
      return isFinding(v) ? "kept" : v.reason;
    };
    assert.equal(reason({ is_case_record: false }), "not a single-case court record");
    assert.equal(reason({ filed_date_quote: "Document 1 Filed 08/29/26" }), "filing date not stated on page");
    assert.equal(reason({ filed_date: "2026-08-29" }), "filing date not stated on page");
    assert.equal(reason({ filed_date: "2023-01-05", filed_date_quote: "filed 2023-01-05" }, { ...pmDoc(), text: `${PM_TEXT} filed 2023-01-05` }), "filed outside the window");
    const la = { ...pmDoc(), text: PM_TEXT.replace(/8:26-cv-99901/g, "2:26-cv-99901") };
    assert.equal(reason({ case_number: "2:26-cv-99901" }, la), "federal case outside the Santa Ana division");
    const noClaim = { ...pmDoc(), text: PM_TEXT.replace(/AMERICANS WITH DISABILITIES ACT/g, "CONTRACT") };
    assert.equal(reason({ claim_quote: "breach of contract" }, noClaim), "page does not state an ADA or Unruh claim");
    assert.equal(reason({ defendants: [{ name: "City of Placeholder", quote: "PLACEHOLDER TACOS LLC; and DOES 1 to 10, Defendants." }] }), "defendant not stated on page");
    assert.equal(reason({ defendants: [{ name: "Jordan Q Example", quote: "Plaintiff  Pat Placeholder" }] }), "defendant not stated on page", "unquoted defendant");
    const outside = validatePage({ ...complaintFacts(), business: { ...complaintFacts().business!, city: "Pasadena", location_quote: "Pasadena" } },
      { ...complaintDoc(), text: `${COMPLAINT_TEXT} Pasadena` }, WINDOW);
    assert.ok(!isFinding(outside) && /not Orange County/.test(outside.reason));
  });
});

describe("query rotation", () => {
  it("splits a long window into 3-month slices, newest first", () => {
    const s = timeSlices("2026-01-01", "2026-12-12");
    assert.deepEqual(s[0], { startDate: "2026-09-12", endDate: "2026-12-12" });
    assert.equal(s.at(-1)!.startDate, "2026-01-01");
    assert.equal(s.length, 4);
  });

  it("defers queries run in the last 30 days but always reruns the current news slice", () => {
    const ctx = ctxFor();
    const qs = newsQueries(ctx);
    const first = pickQueries(qs, ctx, 1000);
    assert.equal(first.run.length, qs.length);
    for (const q of first.run) recordQuery(ctx, q);
    const again = pickQueries(qs, ctx, 1000);
    assert.ok(again.run.length > 0 && again.run.length < qs.length);
    assert.ok(again.run.every((q) => q.opts.topic === "news" && q.opts.endDate === "2026-12-12"));
    const later = { ...ctx, to: "2027-01-20" };
    assert.equal(pickQueries(qs, later, 1000).run.length, qs.length, "after 30 days everything is due again");
    assert.equal(pickQueries(qs, ctx, 3).run.length, 3, "capped per run");
    assert.ok(queryKey(qs[0]!).includes("2026-12-12"));
  });
});

// ---------------- refresh job ----------------

function fakeLlm(): LlmClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async structured<S extends z.ZodType>({ toolName, schema, prompt }: { toolName: string; schema: S; prompt: string }): Promise<z.infer<S>> {
      calls.push(toolName);
      const out =
        toolName === "report_case" ? (prompt.includes("99902") ? complaintFacts() : prompt.includes("99903") ? { ...pmFacts(), case_number: "8:26-cv-99903", defendants: [{ name: "Placeholder Noodles Inc", quote: "PLACEHOLDER NOODLES INC; and DOES 1 to 10, Defendants." }] } : pmFacts())
        : toolName === "report_match" ? {
            match: true, source: 2, page_kind: "directory_listing", defendant: "Placeholder Noodles Inc", business_name: "Placeholder Noodles",
            name_quote: "Placeholder Noodles. Noodle shop.", location_quote: "99999 Example Rd, Tustin, CA 92780", address: "99999 Example Rd", city: "Tustin", zip: "92780",
            business_type: "restaurant", ambiguous: false, confidence: 0.85, reason: "test" }
        : { items: [{ index: 1, categories: ["entrance_ramp"] }] };
      return schema.parse(out) as z.infer<S>;
    },
  };
}

function fakeSearch(): WebSearch & { queries: string[] } {
  const queries: string[] = [];
  const pm3 = PM_TEXT.replace(/99901/g, "99903").replace(/PLACEHOLDER TACOS LLC/g, "PLACEHOLDER NOODLES INC");
  const pages: SearchHit[] = [
    { url: PM_URL, title: pmDoc().title, content: "snippet", rawContent: PM_TEXT },
    { url: "http://storage.courtlistener.com/recap/gov.uscourts.cacd.999001/gov.uscourts.cacd.999001.1.0_2.pdf", title: pmDoc().title, content: "snippet" },
    { url: COMPLAINT_URL, title: complaintDoc().title, content: "snippet", rawContent: COMPLAINT_TEXT },
    { url: "https://storage.courtlistener.com/recap/gov.uscourts.cacd.999003/gov.uscourts.cacd.999003.1.0.pdf", title: "gov.uscourts.cacd.999003.1.0.pdf", content: "snippet", rawContent: pm3 },
    { url: "https://storage.courtlistener.com/recap/gov.uscourts.cacd.999008/", title: "file list", content: "8:26-cv-99999 Americans with Disabilities Act" },
  ];
  return {
    queries,
    search: async (q, opts) => {
      queries.push(q);
      if (opts?.includeDomains?.[0] === "storage.courtlistener.com" && q.startsWith("Complaint Central District of California 8:26-cv")) return pages;
      if (q.startsWith("Placeholder Noodles")) return [{ url: "https://listings.example.com/biz/placeholder-noodles-tustin", title: "Placeholder Noodles - Tustin, CA", content: "Placeholder Noodles. Noodle shop. 99999 Example Rd, Tustin, CA 92780." }];
      return [];
    },
    extract: async () => [],
  };
}

describe("tavily_dockets in the refresh job", () => {
  it("merges known cases, places businesses from complaints, looks up the rest, and does not repeat work", async () => {
    const db = openDb(":memory:");
    const store = new SqliteRadarStore(db);
    // A case already on the map (as CourtListener would have made it): the docket page only adds a source.
    const seeded = await store.load();
    seeded.records.ls_existing = {
      id: "ls_existing", business_name: "Placeholder Tacos", business_type: "restaurant", city: "Anaheim", location_precision: "city",
      court: "C.D. Cal.", case_number: "8:26-cv-99901", filed_date: "2026-08-28", issues: [], issues_quoted: [], laws_cited: ["ADA Title III"],
      sources: [{ title: "docket", url: "https://www.courtlistener.com/docket/999010/x/", publisher: "CourtListener" }], confidence: 0.9, first_seen: NOW, last_seen: NOW,
    };
    await store.save(seeded);
    const llm = fakeLlm();
    const search = fakeSearch();
    const deps = { store, llm, search, fetchImpl: async () => new Response(null, { status: 403 }), now: () => new Date(NOW) };

    const r1 = await refreshLawsuits(deps, { months: 24, sources: ["tavily_dockets"] });
    const rep = r1.sources[0]!;
    assert.deepEqual(rep.rejected, []);
    assert.equal(rep.candidates, 3, "three verified dockets");
    assert.equal(rep.counts.matched_existing, 1);
    assert.equal(rep.counts.placed_by_page, 1);
    assert.equal(rep.counts.located, 1);
    assert.equal(rep.funnel?.duplicate, 1, "an http or suffix variant is the same file");
    assert.equal(rep.funnel?.blocked_host, 1, "a folder listing is not a filed document");
    assert.equal(r1.totals.records, 3);
    const recs = Object.values((await store.load()).records);
    const existing = recs.find((r) => r.id === "ls_existing")!;
    assert.deepEqual(existing.sources.map((s) => s.publisher), ["CourtListener", "CourtListener (RECAP)"]);
    const bakery = recs.find((r) => r.business_name === "Placeholder Bakery")!;
    assert.equal(bakery.city, "Fullerton");
    assert.equal(bakery.case_number, "8:26-cv-99902");
    assert.deepEqual(bakery.issues, ["entrance_ramp"]);
    const noodles = recs.find((r) => r.business_name === "Placeholder Noodles")!;
    assert.deepEqual(noodles.sources.map((s) => s.publisher), ["CourtListener (RECAP)", "listings.example.com"]);
    assert.match(formatReport(r1), /hits 5: already seen 0, duplicate 1, unusable host 1/);

    const reads = llm.calls.filter((c) => c === "report_case").length;
    const queriesBefore = search.queries.length;
    const r2 = await refreshLawsuits(deps, { months: 24, sources: ["tavily_dockets"] });
    assert.equal(r2.totals.records, 3);
    assert.equal(r2.sources[0]!.created, 0);
    assert.equal(llm.calls.filter((c) => c === "report_case").length, reads, "pages are read once");
    const firstRun = new Set(search.queries.slice(0, queriesBefore));
    assert.ok(search.queries.slice(queriesBefore).every((q) => !firstRun.has(q)), "queries run this month are deferred; later runs walk the rest of the list");
    assert.equal((db.prepare("SELECT count(*) AS n FROM lawsuits").get() as any).n, 3);
  });
  it("does not add the same filed document twice under another URL", async () => {
    const store = new SqliteRadarStore(openDb(":memory:"));
    const seeded = await store.load();
    const oldSlug = "http://storage.courtlistener.com/recap/gov.uscourts.cacd.999001/gov.uscourts.cacd.999001.1.0_2.pdf";
    seeded.records.ls_existing = {
      id: "ls_existing", business_name: "Placeholder Tacos", business_type: "restaurant", city: "Anaheim", location_precision: "city",
      court: "C.D. Cal.", case_number: "8:26-cv-99901", filed_date: "2026-08-28", issues: [], issues_quoted: [], laws_cited: ["ADA Title III"],
      sources: [{ title: "complaint", url: oldSlug, publisher: "CourtListener (RECAP)" }], confidence: 0.9, first_seen: NOW, last_seen: NOW,
    };
    await store.save(seeded);
    const deps = { store, llm: fakeLlm(), search: fakeSearch(), fetchImpl: async () => new Response(null, { status: 403 }), now: () => new Date(NOW) };
    const r = await refreshLawsuits(deps, { months: 24, sources: ["tavily_dockets"] });
    assert.equal(r.sources[0]!.counts.matched_existing, 0);
    const recs = Object.values((await store.load()).records);
    const rec = recs.find((x) => x.case_number === "8:26-cv-99901")!;
    assert.deepEqual(rec.sources.map((x) => x.url), [oldSlug]);
  });
});
