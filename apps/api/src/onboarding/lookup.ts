// Business lookup with the Tavily Entity method (brief 3.1: "Is this you?").
//
// Runs only when the owner gave a business name and city but no address and
// no website. Steps, following the tavily-entity skill:
//
// 1. Search. One Tavily search with ONLY the business name and city
//    ("<name>" <city>, CA). Nothing else from the ramble, never the owner's
//    name or email (brief 6.4).
// 2. Read authoritative pages. Extract the top result pages (the business's
//    own site, listing pages, city records) so facts come from full pages,
//    not snippets. A snippet is used only where extraction failed, and says so.
// 3. Identify the entity. Claude gets the pages as numbered sources (no URLs)
//    plus what the owner told us (name, city, type) and decides: one business,
//    several businesses that share the name, or none. "One match" needs at
//    least two identifiers that agree (name plus city/street/type/own domain),
//    checked again in code. With several matches nothing is merged across them:
//    each candidate's address is its own suggestion.
// 4. Fill fields from the page that owns them: street address, website (the
//    URL of a source that IS the business's own site, mapped back by the
//    server, never written by the model), and a type detail. Each value keeps
//    the source URLs it came from and a confidence.
// 5. Check in code: cited addresses must appear in the cited page text; a
//    directory or social page is never offered as the website.
//
// Results are suggestions in onboarding_suggestions. Nothing is written into
// the profile until the owner confirms (POST /v1/onboard/confirm-suggestion).
import crypto from "node:crypto";
import { z } from "zod";
import type { BusinessProfile } from "@curbside/shared";
import type { AppContext } from "../context.js";
import { MODELS } from "../lib/claude.js";
import { fromTavilyResult, numberSources, publisherFromUrl, sourceIndexes, type Citation, type Source } from "../lib/sources.js";
import type { DB } from "../db/index.js";
import { listSuggestions } from "./store.js";
import type { LookupResponse, Suggestion } from "./schema.js";

type LookupResult = z.infer<typeof LookupResponse>;

export const RESOLVE_TOOL = "resolve_business";
const MAX_RESULTS = 8;
const MAX_EXTRACT = 5;

/** Listing, review, delivery and social sites: leads to a fact, never "the business's own website". */
const NOT_OWN_SITE = [
  "yelp.com", "google.com", "goo.gl", "facebook.com", "instagram.com", "tiktok.com", "x.com", "twitter.com",
  "yellowpages.com", "tripadvisor.com", "mapquest.com", "bbb.org", "foursquare.com", "doordash.com", "ubereats.com",
  "grubhub.com", "postmates.com", "seamless.com", "opentable.com", "linkedin.com", "nextdoor.com", "manta.com",
  "chamberofcommerce.com", "zocdoc.com", "healthgrades.com", "vagaro.com", "booksy.com", "styleseat.com",
  "groupon.com", "restaurantji.com", "menupages.com", "allmenus.com", "superpages.com", "bizapedia.com",
  "opencorporates.com", "apple.com", "bing.com", "waze.com", "wikipedia.org",
];

/** A listing, review, delivery or social page. */
export function isDirectoryHost(url: string): boolean {
  const host = publisherFromUrl(url);
  return NOT_OWN_SITE.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Directories and government pages can show a business's facts but are never its own website. */
export function canBeOwnSite(url: string): boolean {
  const host = publisherFromUrl(url);
  return !isDirectoryHost(url) && !host.endsWith(".gov") && !host.endsWith(".ca.us");
}

/**
 * The lookup runs for a named business in a known city that is missing its
 * address, or its website (unless the owner said they have none). It only
 * suggests the fields that are missing.
 */
export function lookupApplies(p: BusinessProfile, noWebsite = false): boolean {
  if (!p.name?.trim() || !p.city?.trim()) return false;
  return !p.address?.trim() || (!p.online.website_url && !noWebsite);
}

/** The only text that leaves the server for the lookup. */
export function lookupQuery(p: BusinessProfile): string {
  const clean = (s: string) => s.replace(/["\n\r]+/g, " ").replace(/\s+/g, " ").trim();
  return `"${clean(p.name!)}" ${clean(p.city!)}, CA`;
}

export function resolveSchema(known: (i: number[]) => boolean) {
  const idx = sourceIndexes().refine(known, "cite only the numbered sources");
  const Cited = (desc: string) => z.object({ value: z.string().min(1).describe(desc), source_indexes: idx }).nullable();
  return z.object({
    status: z
      .enum(["one_match", "several_matches", "no_match"])
      .describe("one_match only if a single business fits and at least two identifiers agree."),
    identifiers: z
      .array(
        z.object({
          identifier: z.enum(["name", "city", "street", "business_type", "own_domain", "phone"]),
          source_indexes: idx,
        }),
      )
      .describe("For one_match: each identifier that matches what the owner told us, with the sources that show it."),
    match: z
      .object({
        address: Cited("Street address copied exactly from a source, with city and ZIP if the page shows them."),
        own_site_source_index: z
          .number()
          .int()
          .min(1)
          .nullable()
          .describe("Number of a source that IS this business's own website (not a directory, review, delivery or social page), or null."),
        business_type_detail: Cited('Short phrase for what the business is, e.g. "pho restaurant", from a source.'),
        confidence: z.number().min(0).max(1),
      })
      .nullable()
      .describe("Only for one_match."),
    candidates: z
      .array(
        z.object({
          name: z.string().describe("Name as the source shows it."),
          address: Cited("Street address copied exactly from a source."),
          what_separates: z.string().describe("Short note: what tells this one apart (street, type, owner, years)."),
          source_indexes: idx,
        }),
      )
      .describe("For several_matches: each business that could be the owner's. Never mix fields between candidates."),
    notes: z.string().describe("One or two sentences on how you decided."),
  });
}

export const RESOLVE_SYSTEM = `You identify one small business on the web for its owner, who is onboarding to Curbside.

Method:
- The name is not the identity. Other businesses may share it (other cities, chains, a product with the same name). Isolate one business before filling anything.
- You have the right business only when at least two identifiers agree with what the owner told us: the name plus the city, a street, the type of business, or its own website domain. One page that mentions the name is not enough.
- If more than one business still fits, return several_matches with each candidate and its own sources. Do not pick the one with more results, and never copy a field from one candidate onto another.
- If none fits, return no_match. An empty answer is better than a wrong one.
- Fill a field from the page that owns the fact: the business's own website, an official listing, or a city record first; a directory or review site only when nothing better shows it.
- Copy addresses exactly as the source shows them. Never build an address from pieces or from memory.
- You never write URLs. For the website, give the number of the source that is the business's own site.
- Source blocks marked [search snippet] are partial text: prefer [full page] sources for addresses.`;

export async function runLookup(ctx: AppContext, businessId: string, profile: BusinessProfile, noWebsite = false): Promise<LookupResult> {
  const query = lookupQuery(profile);
  const search = await ctx.tavily.search(query, { maxResults: MAX_RESULTS, searchDepth: "basic", topic: "general" });
  const results = search.results ?? [];
  if (results.length === 0) return save(ctx.db, businessId, { status: "no_match", notes: "No search results." }, [], []);

  // Read the pages that own the facts; fall back to the snippet when a page can't be extracted.
  const toExtract = results.slice(0, MAX_EXTRACT).map((r) => r.url);
  const pages = new Map<string, string>();
  try {
    const extracted = await ctx.tavily.extract(toExtract, { extractDepth: "basic" });
    for (const r of extracted.results ?? []) if (r.rawContent) pages.set(r.url, r.rawContent);
  } catch (err) {
    console.warn(`[onboarding] lookup extract failed, using snippets: ${(err as Error).message}`);
  }
  const sources: Source[] = results.map((r) => {
    const base = fromTavilyResult({ title: r.title, url: r.url, content: r.content, publishedDate: r.publishedDate });
    const page = pages.get(r.url);
    return { ...base, content: page ? `[full page]\n${page}` : `[search snippet]\n${r.content}` };
  });
  const numbered = numberSources(sources, { maxCharsPerSource: 6000 });

  const owner = [
    `name: ${profile.name}`,
    `city: ${profile.city}`,
    profile.business_type !== "other" ? `type: ${profile.business_type}` : undefined,
    profile.business_type_detail ? `type detail (owner's words): ${profile.business_type_detail}` : undefined,
  ]
    .filter(Boolean)
    .join("\n");

  const { data } = await ctx.claude.structured({
    model: MODELS.sonnet,
    system: RESOLVE_SYSTEM,
    prompt: `${numbered.text}\n\nWhat the owner told us about their business:\n${owner}\n\nIdentify the owner's business in the sources above.`,
    tool: {
      name: RESOLVE_TOOL,
      description: "Report which business the sources describe and the fields they support.",
      schema: resolveSchema(numbered.allKnown),
    },
    maxTokens: 4000,
  });

  const candidates =
    data.status === "several_matches"
      ? data.candidates.map((c) => ({ name: c.name, what_separates: c.what_separates, sources: numbered.resolve(c.source_indexes) }))
      : [];
  return save(ctx.db, businessId, data, buildSuggestions(data, numbered.sources, profile, noWebsite), candidates);
}

type Resolved = z.infer<ReturnType<typeof resolveSchema>>;
type Draft = Omit<Suggestion, "id" | "status">;

/** Code-side checks on Claude's answer; returns only values that pass them. */
export function buildSuggestions(data: Resolved, sources: Source[], profile: BusinessProfile, noWebsite = false): Draft[] {
  const cite = (idx: number[]): Citation[] =>
    [...new Set(idx)].map((i) => {
      const { content: _c, ...citation } = sources[i - 1]!;
      return citation;
    });
  const out: Draft[] = [];

  if (data.status === "one_match" && data.match) {
    const kinds = new Set(data.identifiers.map((i) => i.identifier));
    // Two identifiers must agree, and the name must be one of them.
    if (!kinds.has("name") || kinds.size < 2) return [];
    const m = data.match;
    const corroborated = (idx: number[]) => new Set(idx.map((i) => sources[i - 1]!.publisher)).size >= 2;

    if (m.address && !profile.address && addressInSources(m.address.value, m.address.source_indexes, sources)) {
      const onlyDirectories = m.address.source_indexes.every((i) => isDirectoryHost(sources[i - 1]!.url));
      let conf = m.confidence;
      if (!corroborated(m.address.source_indexes)) conf = Math.min(conf, 0.75);
      if (onlyDirectories) conf = Math.min(conf, 0.7);
      out.push({ field: "address", value: m.address.value.trim(), sources: cite(m.address.source_indexes), confidence: round(conf) });
    }
    if (m.own_site_source_index && !profile.online.website_url && !noWebsite) {
      const src = sources[m.own_site_source_index - 1];
      if (src && canBeOwnSite(src.url)) {
        const url = new URL(src.url);
        out.push({
          field: "online.website_url",
          value: `${url.protocol}//${url.host}/`,
          sources: cite([m.own_site_source_index]),
          confidence: round(Math.min(m.confidence, kinds.has("own_domain") ? 1 : 0.8)),
        });
      }
    }
    if (m.business_type_detail && !profile.business_type_detail) {
      out.push({
        field: "business_type_detail",
        value: m.business_type_detail.value.trim(),
        sources: cite(m.business_type_detail.source_indexes),
        confidence: round(Math.min(m.confidence, 0.8)),
      });
    }
  }

  if (data.status === "several_matches" && !profile.address) {
    for (const c of data.candidates) {
      if (!c.address || !addressInSources(c.address.value, c.address.source_indexes, sources)) continue;
      out.push({
        field: "address",
        value: c.address.value.trim(),
        candidate: `${c.name}: ${c.what_separates}`.slice(0, 200),
        sources: cite(c.address.source_indexes),
        // Several businesses share the name: never confident on its own.
        confidence: 0.4,
      });
    }
  }
  return out;
}

/** The street number and the first word of the street must appear in a cited page. */
export function addressInSources(address: string, idx: number[], sources: Source[]): boolean {
  const m = address.match(/(\d{1,6})\s+([A-Za-z0-9][\w'.-]*)/);
  if (!m) return false;
  const [, num, word] = m;
  const re = new RegExp(`\\b${num}\\s+(?:[NSEW]\\.?\\s+|North\\s+|South\\s+|East\\s+|West\\s+)?${escapeRe(word!.replace(/\.$/, ""))}`, "i");
  return idx.some((i) => re.test(sources[i - 1]?.content ?? ""));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const round = (x: number) => Math.round(x * 100) / 100;

type Candidate = LookupResult["candidates"][number];

function save(db: DB, businessId: string, data: Pick<Resolved, "status" | "notes">, drafts: Draft[], candidates: Candidate[]): LookupResult {
  db.transaction(() => {
    db.prepare("INSERT OR REPLACE INTO onboarding_lookups (business_id, status, result) VALUES (?, ?, ?)").run(
      businessId,
      data.status,
      JSON.stringify({ notes: data.notes, candidates }),
    );
    const ins = db.prepare(
      "INSERT INTO onboarding_suggestions (id, business_id, field, value, candidate, sources, confidence) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    for (const d of drafts) {
      ins.run(crypto.randomUUID(), businessId, d.field, d.value, d.candidate ?? null, JSON.stringify(d.sources), d.confidence);
    }
  })();
  return { status: data.status, suggestions: listSuggestions(db, businessId), candidates };
}

/** A lookup already ran for this business: return what it found (no new provider calls). */
export function savedLookup(db: DB, businessId: string): LookupResult | null {
  const row = db.prepare("SELECT status, result FROM onboarding_lookups WHERE business_id = ?").get(businessId) as
    | { status: LookupResult["status"]; result: string }
    | undefined;
  if (!row) return null;
  const { candidates = [] } = JSON.parse(row.result) as { candidates?: Candidate[] };
  return { status: row.status, suggestions: listSuggestions(db, businessId), candidates };
}
