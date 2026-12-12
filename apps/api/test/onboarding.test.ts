// Onboarding with mocked Claude, Tavily and geocoder. The rambles are the
// made-up owners in fixtures/rambles; the Claude replies below are hand-built
// tool inputs for those rambles (not recordings), and the Tavily results are
// placeholder pages on reserved .example / .test domains, not real listings.
import fs from "node:fs";
import { geocodeQuery } from "../src/onboarding/store.js";
import path from "node:path";
import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { TavilyExtractResponse, TavilySearchResponse } from "@tavily/core";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { API_ROOT } from "../src/env.js";
import type { ClaudeTransport, StreamParams } from "../src/lib/claude.js";
import type { GeoFetch } from "../src/lib/geocoder.js";
import type { TavilyTransport } from "../src/lib/tavily.js";
import { normalizeLanguage, PartialStreamer } from "../src/onboarding/extract.js";
import { EXTRACT_TOOL } from "../src/onboarding/extract.js";
import { RESOLVE_TOOL } from "../src/onboarding/lookup.js";
import onboarding from "../src/onboarding/routes.js";
import type { Extraction } from "../src/onboarding/schema.js";
import { TEST_SECRET, testContext, toolReply } from "./helpers.js";

const ramble = (name: string) => fs.readFileSync(path.join(API_ROOT, "fixtures", "rambles", name), "utf8").trim();

/** A tool input with every field null, so each test states only what its ramble says. */
type Over = Partial<Omit<Extraction, "facility" | "online">> & {
  facility?: Partial<Extraction["facility"]>;
  online?: Partial<Extraction["online"]>;
};
const toolName = (params: StreamParams) => (params.tools![0] as { name: string }).name;

function extraction(over: Over = {}): Extraction {
  const base: Extraction = {
    owner_language: "en",
    name: null, business_type: null, business_type_detail: null, address: null, city: null, zip: null,
    years_open: null, employees: null, owns_building: null,
    facility: {
      customer_parking: null, entrance: null, customer_restroom: null, seating: null,
      sales_counter: null, fitting_rooms: null, pool_or_spa: null, lodging_rooms: null,
    },
    online: { website_url: null, has_website: null, online_ordering: null, booking: null },
    languages: [], casp_inspected: null, followup_question: null, evidence: [],
  };
  return { ...base, ...over, facility: { ...base.facility, ...over.facility }, online: { ...base.online, ...over.online } };
}

const PHO = ramble("pho-westminster.txt");
const phoExtraction = () =>
  extraction({
    name: "Pho Hương Quê",
    business_type: "restaurant",
    business_type_detail: "family pho restaurant",
    address: "9200 Bolsa Ave",
    city: "Westminster",
    years_open: 22,
    owns_building: false,
    facility: {
      customer_parking: { has_lot: true, spaces: 12, shared_lot: true },
      entrance: { steps: true, ramp: null, door_type: "heavy glass door", notes: null },
      customer_restroom: true,
      seating: { indoor_seats: 40, outdoor_seating: false, counter_service: null },
    },
    online: { website_url: "phohuongque.example", has_website: true, online_ordering: false, booking: null },
    languages: ["vi", "en"],
    evidence: [
      { path: "name", quote: "we run Pho Hương Quê", confidence: 0.95 },
      { path: "address", quote: "We're at 9200 Bolsa Ave", confidence: 0.95 },
      { path: "facility.customer_parking", quote: "small lot out back, maybe 12 spots", confidence: 0.9 },
      { path: "facility.customer_restroom", quote: "Customers can use our restroom", confidence: 0.95 },
      // Not in the ramble: must be dropped, never shown as "from: ...".
      { path: "years_open", quote: "since the early 2000s", confidence: 0.9 },
    ],
  });

/** Streams the tool input key by key, with strings arriving in two halves, like eager input streaming. */
function streamingClaude(inputs: unknown[]) {
  const calls: StreamParams[] = [];
  const transport: ClaudeTransport = {
    async send(params, onInputJson) {
      calls.push(structuredClone(params));
      const input = inputs.shift();
      if (input === undefined) throw new Error("no reply queued");
      if (onInputJson) for (const snap of snapshots(input)) onInputJson(snap);
      return toolReply(toolName(params), input) as BetaMessage;
    },
  };
  return { transport, calls };
}

function snapshots(input: unknown): unknown[] {
  const out: unknown[] = [];
  const grow = (value: unknown, emit: (v: unknown) => void) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const acc: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        grow(v, (partial) => {
          acc[k] = partial;
          emit(structuredClone(acc));
        });
      }
      emit(structuredClone(acc));
    } else if (typeof value === "string" && value.length > 3) {
      emit(value.slice(0, Math.ceil(value.length / 2)));
      emit(value);
    } else {
      emit(value);
    }
  };
  grow(input, (snap) => out.push(snap));
  return out;
}

function fakeTavily(search: Partial<TavilySearchResponse>, extract: Partial<TavilyExtractResponse> = { results: [] }) {
  const calls: { op: string; arg: unknown }[] = [];
  const transport: TavilyTransport = {
    async search(query) {
      calls.push({ op: "search", arg: query });
      return { query, results: [], responseTime: 0, images: [], ...search } as TavilySearchResponse;
    },
    async extract(urls) {
      calls.push({ op: "extract", arg: urls });
      return { results: [], failedResults: [], responseTime: 0, ...extract } as TavilyExtractResponse;
    },
    async crawl() {
      throw new Error("not used");
    },
  };
  return { transport, calls };
}

function fakeGeo() {
  const queries: string[] = [];
  const geoFetch: GeoFetch = async (url) => {
    queries.push(new URL(url).searchParams.get("q") ?? "");
    return { ok: true, status: 200, json: async () => [{ lat: "33.7596", lon: "-117.9887", display_name: "test" }] };
  };
  return { geoFetch, queries };
}

function setup(claudeInputs: unknown[], o: { tavily?: TavilyTransport; env?: Record<string, string> } = {}) {
  const claude = streamingClaude(claudeInputs);
  const geo = fakeGeo();
  const ctx = testContext({ CURBSIDE_DEV_LINKS: "1", ...o.env }, { claudeTransport: claude.transport, tavilyTransport: o.tavily, geoFetch: geo.geoFetch });
  (ctx.geocoder as unknown as { settings: { minIntervalMs: number } }).settings.minIntervalMs = 0;
  const app = createApp(ctx, [onboarding]);
  return { ctx, app, claude, geo };
}

type Ev = { type: string; [k: string]: unknown };

async function extract(app: ReturnType<typeof createApp>, text: string, language?: string) {
  const res = await app.request("/v1/onboard/extract", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, language }),
  });
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("application/x-ndjson");
  // The cookie only comes after success, via POST /v1/auth/session.
  expect(res.headers.get("set-cookie")).toBeNull();
  const events = (await res.text()).trim().split("\n").map((l) => JSON.parse(l) as Ev);
  const final = events.find((e) => e.type === "final") as Ev & {
    profile: Record<string, any>;
    missing_fields: string[];
    followup_question?: string;
    lookup_available: boolean;
    session_token: string;
  };
  return { events, final };
}

const json = (body: unknown, token?: string) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});

describe("POST /v1/onboard/extract", () => {
  it("streams field-level partials, then a validated final profile", async () => {
    const { app, claude } = setup([phoExtraction()]);
    const { events, final } = await extract(app, PHO, "en-US");

    expect(events[0]).toMatchObject({ type: "start" });
    const partials = events.filter((e) => e.type === "partial") as (Ev & { profile: Record<string, any> })[];
    expect(partials.length).toBeGreaterThan(5);
    expect(events.at(-1)!.type).toBe("final");

    // Fields arrive one by one, in order, before the final event.
    const firstWith = (key: string) => partials.findIndex((p) => key in p.profile);
    expect(firstWith("name")).toBeGreaterThanOrEqual(0);
    expect(firstWith("name")).toBeLessThan(firstWith("facility"));
    // A value is only sent once complete: never the half-written "Pho H".
    for (const p of partials) {
      if (typeof p.profile.name === "string") expect(p.profile.name).toBe("Pho Hương Quê");
      if (typeof p.profile.address === "string") expect(p.profile.address).toBe("9200 Bolsa Ave");
      expect(p.profile).not.toHaveProperty("followup_question");
      expect(p.profile).not.toHaveProperty("evidence");
    }
    // Quotes stream as source_quotes, already checked against the ramble.
    const quoted = partials.filter((p) => p.profile.source_quotes);
    expect(quoted.length).toBeGreaterThan(0);
    for (const p of quoted) expect(Object.values(p.profile.source_quotes).join()).not.toContain("early 2000s");

    expect(final.profile).toMatchObject({
      id: (events[0] as Ev & { profile_id: string }).profile_id,
      name: "Pho Hương Quê",
      business_type: "restaurant",
      address: "9200 Bolsa Ave",
      facility: { customer_parking: { has_lot: true, spaces: 12, shared_lot: true }, customer_restroom: true },
      online: { website_url: "phohuongque.example" },
      owner_language: "en",
      lat: 33.7596,
    });
    expect(final.profile.source_quotes["facility.customer_parking"]).toBe("small lot out back, maybe 12 spots");
    expect(final.profile.source_quotes.years_open).toBeUndefined();
    expect(final.profile.confidence.years_open).toBeLessThanOrEqual(0.5);
    expect(final.missing_fields).toEqual([]);
    expect(final.followup_question).toBeUndefined();

    // Sonnet 5.5, the onboarding tool, the ramble inside the prompt.
    const sent = claude.calls[0]!;
    expect(sent.model).toBe("claude-sonnet-5-5");
    expect(toolName(sent)).toBe(EXTRACT_TOOL);
    expect(JSON.stringify(sent.messages)).toContain("9200 Bolsa Ave");
  });

  it("keeps unmentioned fields null and never fills them in", async () => {
    const nail = extraction({
      name: "Lotus Bloom Nails",
      business_type: "salon_nail_spa",
      city: "Garden Grove",
      years_open: 8,
      facility: { customer_parking: { has_lot: true, spaces: null, shared_lot: true }, customer_restroom: true },
      online: { booking: true },
      languages: ["en", "vi"],
    });
    const { app } = setup([nail]);
    const { events, final } = await extract(app, ramble("nail-salon-garden-grove.txt"));

    // Streamed as explicit nulls: "arrived, unknown".
    const merged = Object.assign({}, ...events.filter((e) => e.type === "partial").map((e) => e.profile as object));
    expect(merged.address).toBeNull();
    expect(merged.owns_building).toBeNull();

    const p = final.profile;
    expect(p.address).toBeUndefined();
    expect(p.zip).toBeUndefined();
    expect(p.employees).toBeUndefined();
    expect(p.owns_building).toBeNull();
    expect(p.facility.entrance).toBeNull();
    expect(p.facility.pool_or_spa).toBeNull();
    expect(p.facility.customer_parking).toEqual({ has_lot: true, shared_lot: true });
    expect(p.online.website_url).toBeUndefined();
    expect(p.lat).toBeUndefined(); // no address, nothing geocoded
    expect(final.missing_fields).toEqual(["address", "online.website_url"]);
  });

  it("asks at most one follow-up, only for missing risk fields, and refuses a second round", async () => {
    // Missing: parking and restroom. Claude's question is passed through.
    const first = extraction({
      name: "Harbor View Family Dental",
      business_type: "medical_dental",
      address: "4500 Campus Drive, Suite 210",
      city: "Irvine",
      online: { website_url: "harborviewfamilydental.example", has_website: true },
      followup_question: "Two quick things: do patients have parking, and can they use a restroom there?",
    });
    const answer = extraction({
      facility: { customer_parking: { has_lot: true, spaces: null, shared_lot: true } },
      evidence: [{ path: "facility.customer_parking", quote: "the building's shared garage", confidence: 0.9 }],
    });
    const { app, ctx, claude } = setup([first, answer]);
    const { final } = await extract(app, ramble("dental-irvine.txt"));
    expect(final.missing_fields).toEqual(["facility.customer_parking", "facility.customer_restroom"]);
    expect(final.followup_question).toBe("Two quick things: do patients have parking, and can they use a restroom there?");

    const id = final.profile.id;
    const res = await app.request("/v1/onboard/followup", json({ profile_id: id, text: "Parking is the building's shared garage." }, final.session_token));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { profile: Record<string, any>; missing_fields: string[] };
    expect(body.profile.facility.customer_parking).toEqual({ has_lot: true, shared_lot: true });
    expect(body.profile.name).toBe("Harbor View Family Dental"); // existing facts kept
    expect(body.profile.source_quotes["facility.customer_parking"]).toBe("the building's shared garage");
    expect(body.missing_fields).toEqual(["facility.customer_restroom"]); // stays "Not sure"
    expect(body).not.toHaveProperty("followup_question");
    expect(JSON.stringify(claude.calls[1]!.messages)).toContain("can they use a restroom there?");

    const again = await app.request("/v1/onboard/followup", json({ profile_id: id, text: "Yes we have a restroom" }, final.session_token));
    expect(again.status).toBe(409);
    expect(claude.calls).toHaveLength(2);
    const stored = ctx.db.prepare("SELECT ramble_text FROM businesses WHERE id = ?").get(id) as { ramble_text: string };
    expect(stored.ramble_text).toContain("shared garage");
  });

  it("drops a follow-up question when nothing risk-relevant is missing", async () => {
    const x = phoExtraction();
    x.followup_question = "How many employees do you have?";
    const { app } = setup([x]);
    const { final } = await extract(app, PHO);
    expect(final.followup_question).toBeUndefined();
  });

  it("treats a stated 'no website' as known, not missing", async () => {
    const market = extraction({
      owner_language: "es",
      name: "Mercado La Esperanza",
      business_type: "grocery_market",
      address: "1420 W 1st St",
      city: "Santa Ana",
      facility: { customer_parking: { has_lot: true, spaces: 8, shared_lot: false }, customer_restroom: false },
      online: { has_website: false },
    });
    const { app } = setup([market]);
    const { final } = await extract(app, ramble("market-santa-ana.txt"));
    expect(final.profile.owner_language).toBe("es");
    expect(final.profile.facility.customer_restroom).toBe(false);
    expect(final.missing_fields).toEqual([]);
    expect(final.followup_question).toBeUndefined();
    expect(final.lookup_available).toBe(false);
  });

  it("detects Vietnamese and asks the follow-up in Vietnamese", async () => {
    const vi = extraction({
      owner_language: "vi-VN",
      name: "Phở Sài Gòn Xưa",
      business_type: "restaurant",
      city: "Westminster",
      years_open: 12,
      owns_building: false,
      facility: {
        customer_parking: { has_lot: true, spaces: null, shared_lot: true },
        entrance: { steps: false, ramp: null, door_type: "cửa kính", notes: null },
        customer_restroom: true,
        seating: { indoor_seats: 30, outdoor_seating: null, counter_service: null },
      },
      languages: ["vi", "en"],
      followup_question: "Cho tôi hỏi thêm: địa chỉ tiệm là số mấy trên đường Bolsa, và tiệm có trang web không?",
      evidence: [{ path: "facility.customer_restroom", quote: "Nhà vệ sinh thì khách dùng được", confidence: 0.9 }],
    });
    const { app, claude } = setup([vi]);
    const text = ramble("pho-westminster-vi.txt");
    const { final } = await extract(app, text, "vi-VN");
    expect(final.profile.owner_language).toBe("vi");
    expect(final.missing_fields).toEqual(["address", "online.website_url"]);
    expect(final.followup_question).toMatch(/địa chỉ/);
    expect(final.profile.source_quotes["facility.customer_restroom"]).toBe("Nhà vệ sinh thì khách dùng được");
    expect(JSON.stringify(claude.calls[0]!.messages)).toContain("Phở Sài Gòn Xưa");
  });

  it("writes the fallback follow-up in the owner's language if Claude left it empty", async () => {
    const vi = extraction({ owner_language: "vi", name: "Phở Sài Gòn Xưa", business_type: "restaurant", city: "Westminster" });
    const { app } = setup([vi]);
    const { final } = await extract(app, ramble("pho-westminster-vi.txt"));
    expect(final.missing_fields).toHaveLength(4);
    expect(final.followup_question).toMatch(/^Cho chúng tôi hỏi nhanh/);
    expect(final.followup_question).toContain("nhà vệ sinh");
  });

  it("sends a calm error event when no Claude key is set", async () => {
    const ctx = testContext({});
    const app = createApp(ctx, [onboarding]);
    const res = await app.request("/v1/onboard/extract", json({ text: PHO }));
    const lines = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.at(-1)).toMatchObject({ type: "error", error: "provider_not_configured" });
  });
});

describe("PartialStreamer", () => {
  it("never sends the value still being written", () => {
    const out: Record<string, unknown>[] = [];
    const s = new PartialStreamer((p) => out.push(p), ["We're at 9200 Bolsa Ave"]);
    s.push({ owner_language: "en", name: "Pho" });
    expect(out).toEqual([{ owner_language: "en" }]);
    s.push({ owner_language: "en", name: "Pho Hương Quê", address: "92" });
    expect(out.at(-1)).toEqual({ name: "Pho Hương Quê" });
    s.push({ owner_language: "en", name: "Pho Hương Quê", address: "9200 Bolsa Ave", city: null });
    expect(out.at(-1)).toEqual({ address: "9200 Bolsa Ave" });
  });

  it("normalizes language tags", () => {
    expect(normalizeLanguage("vi-VN")).toBe("vi");
    expect(normalizeLanguage("zh-TW")).toBe("zh-Hant");
    expect(normalizeLanguage("zh-CN")).toBe("zh-Hans");
    expect(normalizeLanguage("not a tag!!")).toBe("en");
  });
});

// ---------- Business lookup (Tavily Entity method) ----------

const NAIL = ramble("nail-salon-garden-grove.txt");
const nailExtraction = () =>
  extraction({
    name: "Lotus Bloom Nails",
    business_type: "salon_nail_spa",
    business_type_detail: "nail salon",
    city: "Garden Grove",
    facility: { customer_parking: { has_lot: true, spaces: null, shared_lot: true }, customer_restroom: true },
  });

const SITE = "https://lotusbloomnails.example/";
const LISTING = "https://www.yelp.com/biz/placeholder-test-listing";
const OTHER = "https://other-city-directory.test/lotus-bloom";
const searchResults = {
  results: [
    { title: "Lotus Bloom Nails | Garden Grove", url: SITE, content: "Nail salon in Garden Grove.", score: 0.9, publishedDate: "" },
    { title: "Lotus Bloom Nails - Garden Grove", url: LISTING, content: "Nail salon.", score: 0.8, publishedDate: "" },
    { title: "Lotus Bloom Nails (Fresno)", url: OTHER, content: "Nail salon in Fresno.", score: 0.5, publishedDate: "" },
  ],
} as Partial<TavilySearchResponse>;
const pages = {
  results: [
    { url: SITE, rawContent: "Lotus Bloom Nails. Visit us at 10000 Test Plaza Way, Garden Grove, CA 92840. Manicures and pedicures." },
    { url: LISTING, rawContent: "Lotus Bloom Nails, 10000 Test Plaza Way, Garden Grove CA 92840. Nail salon." },
  ],
} as Partial<TavilyExtractResponse>;

const oneMatch = {
  status: "one_match",
  identifiers: [
    { identifier: "name", source_indexes: [1, 2] },
    { identifier: "city", source_indexes: [1, 2] },
    { identifier: "business_type", source_indexes: [1] },
  ],
  match: {
    address: { value: "10000 Test Plaza Way, Garden Grove, CA 92840", source_indexes: [1, 2] },
    own_site_source_index: 1,
    business_type_detail: null,
    confidence: 0.9,
  },
  candidates: [],
  notes: "Own site and listing agree on name, city and type.",
};

async function onboardNail(resolve: unknown, tavily = fakeTavily(searchResults, pages)) {
  const s = setup([nailExtraction(), resolve], { tavily: tavily.transport });
  const { final } = await extract(s.app, NAIL);
  return { ...s, final, tavily };
}

describe("POST /v1/onboard/lookup", () => {
  it("offers suggestions with Tavily source URLs and never applies them on its own", async () => {
    const { app, final, tavily, claude, geo } = await onboardNail(oneMatch);
    expect(final.lookup_available).toBe(true);
    const token = final.session_token;
    const id = final.profile.id;

    const res = await app.request("/v1/onboard/lookup", json({ profile_id: id }, token));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; suggestions: any[] };
    expect(body.status).toBe("one_match");

    const address = body.suggestions.find((s) => s.field === "address");
    expect(address).toMatchObject({ value: "10000 Test Plaza Way, Garden Grove, CA 92840", status: "pending" });
    expect(address.sources.map((s: any) => s.url)).toEqual([SITE, LISTING]);
    // Website comes from the source URL the server handed out, not from model text.
    const site = body.suggestions.find((s) => s.field === "online.website_url");
    expect(site.value).toBe(SITE);
    expect(site.sources[0].url).toBe(SITE);
    for (const s of body.suggestions) expect(s.confidence).toBeGreaterThan(0);

    // Only the business name and city went to Tavily.
    const search = tavily.calls.find((c) => c.op === "search")!;
    expect(search.arg).toBe('"Lotus Bloom Nails" Garden Grove, CA');
    expect(tavily.calls.find((c) => c.op === "extract")!.arg).toEqual([SITE, LISTING, OTHER]);
    // Claude saw numbered sources without URLs.
    const resolvePrompt = JSON.stringify(claude.calls[1]!.messages);
    expect(toolName(claude.calls[1]!)).toBe(RESOLVE_TOOL);
    // Hosts appear as "publisher" (they help identify the own domain); full URLs never do.
    for (const url of [SITE, LISTING, OTHER]) expect(resolvePrompt).not.toContain(url);
    expect(resolvePrompt).toContain('<source index=\\"1\\">');

    // Not applied: the profile is unchanged until the owner confirms.
    const before = (await (await app.request("/v1/profile", { headers: { authorization: `Bearer ${token}` } })).json()) as any;
    expect(before.profile.address).toBeUndefined();
    expect(before.profile.online.website_url).toBeUndefined();
    expect(before.suggestions).toHaveLength(2);
    expect(geo.queries).toHaveLength(0);

    // Repeat call: saved result, no new provider calls.
    await app.request("/v1/onboard/lookup", json({ profile_id: id }, token));
    expect(tavily.calls.filter((c) => c.op === "search")).toHaveLength(1);

    // Owner confirms the address: written, confidence 1, geocoded with the address only.
    const ok = await app.request("/v1/onboard/confirm-suggestion", json({ profile_id: id, suggestion_id: address.id, accept: true }, token));
    expect(ok.status).toBe(200);
    const after = (await ok.json()) as any;
    expect(after.profile.address).toBe("10000 Test Plaza Way, Garden Grove, CA 92840");
    expect(after.profile.zip).toBe("92840");
    expect(after.profile.confidence.address).toBe(1);
    expect(after.profile.lat).toBe(33.7596);
    expect(geo.queries[0]).toContain("10000 test plaza way");
    expect(geo.queries[0]).not.toContain("lotus");
    expect(after.profile.online.website_url).toBeUndefined(); // still only a suggestion

    const twice = await app.request("/v1/onboard/confirm-suggestion", json({ profile_id: id, suggestion_id: address.id }, token));
    expect(twice.status).toBe(409);
  });

  it("drops an address that the cited pages don't show, and never uses a directory as the website", async () => {
    const bad = structuredClone(oneMatch);
    bad.match.address = { value: "555 Made Up Blvd, Garden Grove", source_indexes: [1] };
    bad.match.own_site_source_index = 2; // a review listing
    const { app, final } = await onboardNail(bad);
    const body = (await (await app.request("/v1/onboard/lookup", json({ profile_id: final.profile.id }, final.session_token))).json()) as any;
    expect(body.suggestions).toEqual([]);
  });

  it("needs two identifiers that agree before it suggests anything", async () => {
    const weak = structuredClone(oneMatch);
    weak.identifiers = [{ identifier: "name", source_indexes: [1] }];
    const { app, final } = await onboardNail(weak);
    const body = (await (await app.request("/v1/onboard/lookup", json({ profile_id: final.profile.id }, final.session_token))).json()) as any;
    expect(body.suggestions).toEqual([]);
  });

  it("returns each same-name business separately when it can't tell them apart", async () => {
    const several = {
      status: "several_matches",
      identifiers: [],
      match: null,
      candidates: [
        { name: "Lotus Bloom Nails", address: { value: "10000 Test Plaza Way, Garden Grove, CA 92840", source_indexes: [1] }, what_separates: "Garden Grove plaza", source_indexes: [1] },
        { name: "Lotus Bloom Nails", address: null, what_separates: "Listed in Fresno", source_indexes: [3] },
      ],
      notes: "Two salons share the name.",
    };
    const { app, final } = await onboardNail(several);
    const body = (await (await app.request("/v1/onboard/lookup", json({ profile_id: final.profile.id }, final.session_token))).json()) as any;
    expect(body.status).toBe("several_matches");
    expect(body.candidates).toHaveLength(2);
    expect(body.candidates[1].sources[0].url).toBe(OTHER);
    expect(body.suggestions).toHaveLength(1);
    expect(body.suggestions[0]).toMatchObject({ field: "address", candidate: "Lotus Bloom Nails: Garden Grove plaza", confidence: 0.4 });
  });

  it("does nothing when the owner already gave the address and website", async () => {
    const tavily = fakeTavily(searchResults, pages);
    const { app } = setup([phoExtraction()], { tavily: tavily.transport });
    const { final } = await extract(app, PHO);
    expect(final.lookup_available).toBe(false);
    const body = (await (await app.request("/v1/onboard/lookup", json({ profile_id: final.profile.id }, final.session_token))).json()) as any;
    expect(body.status).toBe("not_needed");
    expect(tavily.calls).toHaveLength(0);
  });
});

// ---------- Profile and magic link ----------

describe("profile and auth", () => {
  it("requires the owner's session", async () => {
    const { app } = setup([phoExtraction()]);
    const { final } = await extract(app, PHO);
    expect((await app.request("/v1/profile")).status).toBe(401);
    const other = await app.request("/v1/onboard/followup", json({ profile_id: "someone-else", text: "hi" }, final.session_token));
    expect(other.status).toBe(403);
    const forged = await app.request("/v1/profile", { headers: { authorization: `Bearer ${final.session_token}x` } });
    expect(forged.status).toBe(401);
  });

  it("PATCH applies owner corrections, drops the ramble quote and re-geocodes a new address", async () => {
    const { app, geo } = setup([phoExtraction()]);
    const { final } = await extract(app, PHO);
    const token = final.session_token;
    const res = await app.request("/v1/profile", {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ address: "9202 Bolsa Ave", facility: { customer_restroom: false, entrance: { ramp: true } } }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.profile.address).toBe("9202 Bolsa Ave");
    expect(body.profile.facility.customer_restroom).toBe(false);
    expect(body.profile.facility.entrance).toMatchObject({ steps: true, ramp: true });
    expect(body.profile.source_quotes["facility.customer_restroom"]).toBeUndefined();
    expect(body.profile.confidence["facility.customer_restroom"]).toBe(1);
    expect(geo.queries.at(-1)).toContain("9202 bolsa ave");

    const bad = await app.request("/v1/profile", {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: "x" }),
    });
    expect(bad.status).toBe(400);
  });

  it("magic link: lands in the outbox without Resend, confirms the email once, signs in again later", async () => {
    const { app, ctx } = setup([phoExtraction()]);
    const { final } = await extract(app, PHO);
    const res = await app.request(
      "/v1/auth/magic-link",
      json({ profile_id: final.profile.id, email: "Owner@Example.com", alert_weekly: false }, final.session_token),
    );
    expect(res.status).toBe(202);
    const body = (await res.json()) as { status: string; dev_link: string };
    expect(body.status).toBe("outbox");

    const mail = ctx.db.prepare("SELECT kind, to_email, status, text FROM emails").get() as any;
    expect(mail).toMatchObject({ kind: "magic_link", to_email: "owner@example.com", status: "outbox" });
    expect(mail.text).toContain(body.dev_link);
    expect(body.dev_link).toMatch(/^http:\/\/localhost:5173\/v1\/auth\/verify\?token=/);
    const biz = ctx.db.prepare("SELECT email, alert_weekly FROM businesses").get() as any;
    expect(biz).toEqual({ email: null, alert_weekly: 0 }); // not confirmed yet

    const verifyUrl = new URL(body.dev_link);
    const ok = await app.request(`${verifyUrl.pathname}${verifyUrl.search}`);
    expect(ok.status).toBe(200);
    const signedIn = (await ok.json()) as any;
    expect(signedIn).toMatchObject({ email: "owner@example.com", email_confirmed: true });
    expect(ok.headers.get("set-cookie")).toContain("curbside_session=");
    const viaLink = await app.request("/v1/profile", { headers: { authorization: `Bearer ${signedIn.session_token}` } });
    expect(((await viaLink.json()) as any).profile.name).toBe("Pho Hương Quê");

    // Single use.
    expect((await app.request(`${verifyUrl.pathname}${verifyUrl.search}`)).status).toBe(400);
    const html = await app.request(`${verifyUrl.pathname}${verifyUrl.search}`, { headers: { accept: "text/html" } });
    expect(html.status).toBe(302);
    expect(html.headers.get("location")).toBe("http://localhost:5173/#/?link=expired");

    // Later: a fresh link by email alone, no session needed.
    const again = await app.request("/v1/auth/magic-link", json({ email: "owner@example.com" }));
    expect(again.status).toBe(202);
    expect((await again.json()) as any).toEqual({ status: "sent_if_registered" });
    expect((ctx.db.prepare("SELECT count(*) AS n FROM emails").get() as any).n).toBe(2);
    const unknown = await app.request("/v1/auth/magic-link", json({ email: "nobody@example.com" }));
    expect((await unknown.json()) as any).toEqual({ status: "sent_if_registered" });
    expect((ctx.db.prepare("SELECT count(*) AS n FROM emails").get() as any).n).toBe(2);
  });

  it("a failed extraction keeps a returning owner's session; a good one sets it via /v1/auth/session", async () => {
    const { app, ctx } = setup([phoExtraction()]);
    const { final } = await extract(app, PHO);
    const ok = await app.request("/v1/auth/session", json({ session_token: final.session_token }));
    expect(ok.status).toBe(204);
    const cookie = ok.headers.get("set-cookie")!.split(";")[0]!;
    expect(cookie).toMatch(/^curbside_session=/);

    // "Build my profile" again with a new ramble, and it fails (no Claude reply queued): the old session still works.
    const failed = await app.request("/v1/onboard/extract", { ...json({ text: "We moved the shop to a new corner, same sandwiches as before." }), headers: { "content-type": "application/json", cookie } });
    expect(failed.headers.get("set-cookie")).toBeNull();
    const lines = (await failed.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.at(-1)).toMatchObject({ type: "error" });
    const me = await app.request("/v1/profile", { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as any).profile.id).toBe(final.profile.id);
    expect((ctx.db.prepare("SELECT count(*) AS n FROM businesses").get() as any).n).toBe(1);
  });

  it("/v1/auth/session refuses forged tokens and tokens for a profile that was never saved", async () => {
    const { app, ctx } = setup([]);
    expect((await app.request("/v1/auth/session", json({ session_token: "nope.nope.nope" }))).status).toBe(401);
    const { sessionToken } = await import("../src/onboarding/session.js");
    const unsaved = sessionToken(ctx.env, "never-saved");
    expect((await app.request("/v1/auth/session", json({ session_token: unsaved }))).status).toBe(404);
  });

  it("verify in a browser sets the session and goes to the map", async () => {
    const { app } = setup([phoExtraction()]);
    const { final } = await extract(app, PHO);
    const { dev_link } = (await (await app.request("/v1/auth/magic-link", json({ profile_id: final.profile.id, email: "a@example.com" }, final.session_token))).json()) as any;
    const u = new URL(dev_link);
    const res = await app.request(`${u.pathname}${u.search}`, { headers: { accept: "text/html" } });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://localhost:5173/#/map?confirmed=1");
    expect(res.headers.get("set-cookie")).toContain("HttpOnly");
  });
});

describe("geocodeQuery", () => {
  it("names street, city, state and ZIP once each", () => {
    expect(geocodeQuery({ address: "9200 Bolsa Ave", city: "Westminster", zip: "92683" })).toBe("9200 Bolsa Ave, Westminster, CA 92683");
    expect(geocodeQuery({ address: "9200 Bolsa Ave", city: "Westminster" })).toBe("9200 Bolsa Ave, Westminster, CA");
    // A confirmed lookup address is already complete.
    expect(geocodeQuery({ address: "15041 Moran St, Westminster, CA 92683", city: "Westminster", zip: "92683" })).toBe(
      "15041 Moran St, Westminster, CA 92683",
    );
    // A street named after the city is not the city.
    expect(geocodeQuery({ address: "5981 Westminster Blvd", city: "Westminster" })).toBe("5981 Westminster Blvd, Westminster, CA");
    expect(geocodeQuery({ address: "100 Main St, Santa Ana, CA", city: "Santa Ana", zip: "92701" })).toBe("100 Main St, Santa Ana, CA, 92701");
  });
});

// ---------- Abuse and takeover limits (security review) ----------

describe("security: onboarding and auth", () => {
  const ip = (addr: string) => ({ "x-forwarded-for": `${addr}, 10.0.0.1` });
  const linkFor = async (app: ReturnType<typeof createApp>, profileId: string, token: string, email: string) =>
    (await (await app.request("/v1/auth/magic-link", json({ profile_id: profileId, email }, token))).json()) as {
      status: string;
      dev_link?: string;
    };
  const open = (app: ReturnType<typeof createApp>, link: string) => {
    const u = new URL(link);
    return app.request(`${u.pathname}${u.search}`);
  };

  it("extract: caps the ramble length and limits each IP", async () => {
    const { app } = setup([]);
    const long = await app.request("/v1/onboard/extract", json({ text: "a".repeat(6_001) }));
    expect(long.status).toBe(400);
    const send = (addr: string) =>
      app.request("/v1/onboard/extract", { ...json({ text: "We sell sandwiches." }), headers: { "content-type": "application/json", ...ip(addr) } });
    for (let i = 0; i < 5; i++) await (await send("203.0.113.7")).text();
    const sixth = await send("203.0.113.7");
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(await sixth.json()).toMatchObject({ error: "rate_limited" });
    expect((await send("203.0.113.8")).status).toBe(200); // another IP is unaffected
  });

  it("extract answers a friendly 429 once the daily paid-call ceiling is reached, before calling Claude", async () => {
    const { app, ctx, claude } = setup([phoExtraction()], { env: { CURBSIDE_DAILY_PAID_CALLS: "2" } });
    const log = ctx.db.prepare("INSERT INTO usage (provider, operation, source, request_hash, duration_ms, ok) VALUES (?, 'x', 'live', 'h', 1, 1)");
    log.run("claude");
    log.run("geocoder"); // free providers don't count
    expect((await app.request("/v1/onboard/extract", json({ text: PHO }))).status).toBe(200);
    log.run("tavily");
    const res = await app.request("/v1/onboard/extract", json({ text: PHO }));
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: "daily_limit", message: expect.stringContaining("tomorrow") });
    expect(claude.calls).toHaveLength(1); // only the first request reached Claude
  });

  it("never returns dev_link unless CURBSIDE_DEV_LINKS=1", async () => {
    const off = setup([phoExtraction()], { env: { CURBSIDE_DEV_LINKS: "0" } });
    const { final } = await extract(off.app, PHO);
    const body = await linkFor(off.app, final.profile.id, final.session_token, "owner@example.com");
    expect(body.status).toBe("outbox");
    expect(body).not.toHaveProperty("dev_link");
  });

  it("verify never takes a confirmed email from another profile", async () => {
    const { app, ctx } = setup([phoExtraction(), phoExtraction()]);
    const a = (await extract(app, PHO)).final;
    expect((await open(app, (await linkFor(app, a.profile.id, a.session_token, "owner@example.com")).dev_link!)).status).toBe(200);
    // Someone else onboards and gets the owner to click a link for the same address.
    const b = (await extract(app, PHO)).final;
    const link = (await linkFor(app, b.profile.id, b.session_token, "owner@example.com")).dev_link!;
    const res = await open(app, link);
    expect(res.status).toBe(409);
    expect(res.headers.get("set-cookie")).toBeNull();
    const u = new URL(link);
    // (Single use: the HTML form of an already-used link says expired.)
    expect((await app.request(`${u.pathname}${u.search}`, { headers: { accept: "text/html" } })).headers.get("location")).toBe(
      "http://localhost:5173/#/?link=expired",
    );

    const email = (id: string) => ctx.db.prepare("SELECT email, email_confirmed_at FROM businesses WHERE id = ?").get(id) as any;
    expect(email(a.profile.id)).toMatchObject({ email: "owner@example.com", email_confirmed_at: expect.any(String) });
    expect(email(b.profile.id)).toMatchObject({ email: null, email_confirmed_at: null });
    // Signed-out sign-in still goes to the profile that has the address.
    await app.request("/v1/auth/magic-link", json({ email: "owner@example.com" }));
    const last = ctx.db.prepare("SELECT business_id FROM magic_links ORDER BY rowid DESC LIMIT 1").get() as any;
    expect(last.business_id).toBe(a.profile.id);
  });

  it("verify in a browser for an address another profile has goes to an honest notice", async () => {
    const { app } = setup([phoExtraction(), phoExtraction()]);
    const a = (await extract(app, PHO)).final;
    await open(app, (await linkFor(app, a.profile.id, a.session_token, "owner@example.com")).dev_link!);
    const b = (await extract(app, PHO)).final;
    const u = new URL((await linkFor(app, b.profile.id, b.session_token, "owner@example.com")).dev_link!);
    const res = await app.request(`${u.pathname}${u.search}`, { headers: { accept: "text/html" } });
    expect(res.headers.get("location")).toBe("http://localhost:5173/#/?link=in_use");
  });

  it("magic links: limited per session, per address and per IP", async () => {
    const { app, ctx } = setup([phoExtraction(), phoExtraction()]);
    const a = (await extract(app, PHO)).final;
    const sent = () => (ctx.db.prepare("SELECT count(*) AS n FROM emails").get() as any).n as number;
    // Per session: 3 an hour, to any addresses.
    for (let i = 0; i < 3; i++) await linkFor(app, a.profile.id, a.session_token, `owner${i}@example.com`);
    const fourth = await app.request("/v1/auth/magic-link", json({ profile_id: a.profile.id, email: "owner9@example.com" }, a.session_token));
    expect(fourth.status).toBe(429);
    expect(sent()).toBe(3);

    // Per address: 3 an hour whoever asks. Signed out, the answer stays the same and nothing is sent.
    const b = (await extract(app, PHO)).final;
    await linkFor(app, b.profile.id, b.session_token, "owner0@example.com");
    await linkFor(app, b.profile.id, b.session_token, "owner0@example.com");
    expect(sent()).toBe(5);
    const signedOut = await app.request("/v1/auth/magic-link", json({ email: "owner0@example.com" }));
    expect(await signedOut.json()).toEqual({ status: "sent_if_registered" });
    expect(sent()).toBe(5);

    // Per IP: 10 an hour, signed out or not.
    const from = (n: number) =>
      app.request("/v1/auth/magic-link", { ...json({ email: `x${n}@example.com` }), headers: { "content-type": "application/json", ...ip("198.51.100.4") } });
    for (let i = 0; i < 10; i++) expect((await from(i)).status).toBe(202);
    expect((await from(10)).status).toBe(429);
  });

  it("lookup runs once per profile even when asked twice at the same time", async () => {
    const { app, final, tavily } = await onboardNail(oneMatch);
    const ask = () => app.request("/v1/onboard/lookup", json({ profile_id: final.profile.id }, final.session_token));
    const [r1, r2] = await Promise.all([ask(), ask()]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(await r1.json()).toEqual(await r2.json());
    expect(tavily.calls.filter((c) => c.op === "search")).toHaveLength(1);
  });
});
