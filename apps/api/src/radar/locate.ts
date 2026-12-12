// Defendant lookup for CourtListener dockets (the tavily-entity method: identify the entity first,
// treat a name as a collision until name and place agree, drop what stays uncertain).
//
// A docket gives the sued business's legal name but not where it is. One Tavily search per docket
// looks for a public listing of that business (its own site, or a directory listing such as Yelp)
// and Claude, citing numbered sources, says whether one listing clearly is that business and where
// it is. The server then checks every quote against the listing text: the listing must name the
// defendant and show an Orange County city. Anything short of that is dropped, never guessed.
import { z } from "zod";
import type { BusinessType } from "@curbside/shared";
import { docketDoc } from "./courtlistener.js";
import { lawsCited, normText, numberedSources, quoteIn, type Draft, type Rejection } from "./extract.js";
import { normalizeOcCity } from "./oc.js";
import { MODELS, type LlmClient, type SearchHit, type WebSearch } from "./providers.js";
import { BUSINESS_TYPES, MIN_RECORD_CONFIDENCE, type DocketFacts, type SourceDoc } from "./schema.js";
import { hostOf, isUsableUrl, publisherFor } from "./sources.js";

// ---------------- names ----------------

const SUFFIX = /[,.\s]+(l\.?l\.?c\.?|inc\.?(orporated)?|corp(oration)?\.?|co\.?|company|l\.?p\.?|ltd\.?|pllc|a\s+california\s+.*|dba\b.*)$/i;

/** "Teriyaki Near Me Inc" → "Teriyaki Near Me"; "Mr Bakery, Inc." → "Mr Bakery". */
export function stripEntitySuffix(name: string): string {
  let n = name.replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) n = n.replace(/[,.\s]+$/, "").replace(SUFFIX, "").trim();
  return n.replace(/[,.]+$/, "").trim();
}

const BUSINESS_WORDS = /\b(llc|inc|corp|co|company|group|restaurant|cafe|bakery|market|shop|store|salon|spa|nails?|auto|motors?|insurance|plaza|center|centre|properties|investments?|enterprises?|holdings?|trust|partners|l\.?p|systems|foods?|house|kitchen|grill|bar|pizza|donuts?|chicken|teriyaki|pho|tacos?|billiards?|dental|medical|clinic|hotel|inn|motel|gym|fitness|studio|realty|management|associates|services?|usa|international)\b/i;

/** True for party names that read like a person ("Nhat Quy Do", "Lindsay Koops"), not a business. */
export function looksLikePerson(name: string): boolean {
  if (BUSINESS_WORDS.test(name) || /[&\d]/.test(name)) return false;
  const words = name.trim().split(/\s+/);
  return words.length >= 2 && words.length <= 4 && words.every((w) => /^[A-Z][a-zA-Z'.-]*$/.test(w));
}

const GENERIC = new Set(["the", "and", "of", "a", "an", "usa", "group", "systems", "international", "enterprises", "holdings", "investments", "properties", "management", "services", "company"]);

/** Distinctive tokens a listing must contain to name this defendant. */
export function nameTokens(name: string): string[] {
  return normText(stripEntitySuffix(name))
    .split(/[^a-z0-9']+/)
    .filter((t) => t.length >= 2 && !GENERIC.has(t));
}

/** True when `text` contains every distinctive token of `name` (word-bounded). */
export function namesDefendant(text: string, name: string): boolean {
  const toks = nameTokens(name);
  if (toks.length === 0) return false;
  const t = ` ${normText(text).replace(/[^a-z0-9']+/g, " ")} `;
  return toks.every((tok) => t.includes(` ${tok} `));
}

/** Business-like defendants, case-name defendant first; individuals are left out. */
export function businessDefendants(d: DocketFacts): string[] {
  return d.defendants.filter((n) => !looksLikePerson(n) && nameTokens(n).length > 0);
}

/** One search per docket: up to two business names, plus the region. */
export function lookupQuery(d: DocketFacts): string | null {
  const names = businessDefendants(d).slice(0, 2).map(stripEntitySuffix);
  if (names.length === 0) return null;
  return `${names.join(" ")} Orange County CA`;
}

// Case trackers, court sites and company registries are not listings: a registry address is the
// filer's or agent's address, often not the storefront, and a tracker page only repeats the docket.
const NOT_LISTINGS = [
  "courtlistener.com", "pacermonitor.com", "trellis.law", "unicourt.com", "justia.com", "casetext.com", "law360.com",
  "plainsite.org", "courthousenews.com", "docketbird.com", "govinfo.gov", "uscourts.gov", "casemine.com", "vlex.com",
  "bizapedia.com", "opencorporates.com", "corporationwiki.com", "buzzfile.com", "dnb.com", "zoominfo.com", "bizprofile.net",
  "sos.ca.gov", "californiacompanieslist.com", "opengovca.com", "adatitleiii.com", "jdsupra.com", "linkedin.com",
];

export function isListingHost(url: string): boolean {
  const h = hostOf(url);
  return isUsableUrl(url) && !NOT_LISTINGS.some((b) => h === b || h.endsWith(`.${b}`));
}

// ---------------- match (Claude, numbered sources) ----------------

const MatchSchema = z.object({
  match: z.boolean().describe("True only if one listing clearly is one of the sued businesses (not a namesake elsewhere, not its landlord or shopping center) and shows where it is"),
  source: z.number().int().describe("Index of that listing (2 or higher); 0 if no match"),
  page_kind: z.enum(["business_site", "directory_listing", "registry", "news_or_legal", "property_or_landlord", "other"]),
  defendant: z.string().describe("The defendant name, exactly as in source 1, that the listing is for"),
  business_name: z.string().describe("The business name as the listing shows it (its trade name)"),
  name_quote: z.string().describe("Verbatim text from the listing that names the business"),
  location_quote: z.string().describe("Verbatim text from the listing with the address or city"),
  address: z.string().nullable().describe("Street address if the location quote has one"),
  city: z.string(),
  zip: z.string().nullable(),
  business_type: z.enum(BUSINESS_TYPES),
  ambiguous: z.boolean().describe("True if two or more different businesses could fit, or the listing might be a different business with a similar name"),
  confidence: z.number().min(0).max(1),
  reason: z.string().describe("One short sentence"),
});
export type Match = z.infer<typeof MatchSchema>;

const MATCH_SYSTEM = `You match a court docket to a public business listing. Source 1 is the docket of a disability-access lawsuit filed in the Santa Ana division of the Central District of California or in Orange County Superior Court. Sources 2 and up are web search results.
Decide whether one result is clearly a listing for one of the sued businesses: the business's own website, or a directory listing (Yelp, Google, TripAdvisor, Yellow Pages, a chain's store locator) for that business at a specific place.
Rules:
- The listing must name the business with the same distinctive words as a defendant in source 1 (a trade name matching the legal name without "Inc"/"LLC" is fine). A similar but different name is not a match.
- Many businesses share names. If more than one location or business could fit, or nothing ties the listing to this defendant beyond a common name, set ambiguous=true.
- Landlords, shopping centers and property owners named in the case are not the business. Court, case-tracker, news and company-registry pages are not listings.
- Quote text exactly as it appears in the listing. Never invent an address or city; if the listing shows no location, match=false.
- Orange County, California cities include Anaheim, Santa Ana, Irvine, Huntington Beach, Garden Grove, Westminster, Fullerton, Costa Mesa, Orange, Tustin, Buena Park, Placentia, Yorba Linda, Mission Viejo, Lake Forest, Newport Beach, Laguna Niguel, San Clemente and others. Report the city as the listing shows it even if it is outside Orange County.
Use the report_match tool.`;

export type LocateResult = { draft: Draft } | Rejection;

export function isLocated(r: LocateResult): r is { draft: Draft } {
  return "draft" in r;
}

/**
 * Looks up one docket's defendant and returns a draft record, or the reason it was dropped.
 * Costs one Tavily basic search (1 credit) and one Claude call, both cached by the provider runtime.
 */
export async function locateDocket(search: WebSearch, llm: LlmClient, facts: DocketFacts, docketUrl: string, publisher?: string): Promise<LocateResult> {
  const first = facts.defendants[0];
  const query = lookupQuery(facts);
  if (!query) return { business: first, reason: "only individuals named as defendants" };
  let hits: SearchHit[];
  try {
    hits = await search.search(query, { topic: "general", maxResults: 6, searchDepth: "basic", excludeDomains: NOT_LISTINGS.slice(0, 20) });
  } catch (e: any) {
    return { business: first, reason: `search failed: ${e.message}` };
  }
  const listings: SourceDoc[] = hits
    .filter((h) => isListingHost(h.url))
    .filter((h) => businessDefendants(facts).some((n) => namesDefendant(`${h.title}\n${h.content}`, n)))
    .map((h) => ({ url: h.url, title: h.title, publisher: publisherFor(h.url), text: `${h.title}\n${(h.rawContent ?? h.content).slice(0, 6_000)}` }));
  if (listings.length === 0) return { business: first, reason: "no listing names the defendant" };

  const docs: SourceDoc[] = [docketDoc(facts, docketUrl, publisher), ...listings];
  const m = await llm.structured({
    model: MODELS.extract,
    system: MATCH_SYSTEM,
    prompt: `${numberedSources(docs, 6_000)}\n\nDefendants in source 1: ${facts.defendants.join("; ")}`,
    schema: MatchSchema,
    toolName: "report_match",
    toolDescription: "Report whether a search result is a listing for one of the sued businesses",
    maxTokens: 800,
  });
  return validateMatch(m, facts, docs);
}

/** Server-side checks on the model's answer. Every location fact must be quoted from the listing. */
export function validateMatch(m: Match, facts: DocketFacts, docs: SourceDoc[]): LocateResult {
  const reject = (reason: string): Rejection => ({ business: facts.defendants[0], reason });
  if (!m.match) return reject(`no clear listing (${m.reason})`);
  if (m.ambiguous) return reject("more than one business could fit");
  if (m.page_kind !== "business_site" && m.page_kind !== "directory_listing") return reject(`best page is not a listing (${m.page_kind})`);
  if (m.confidence < MIN_RECORD_CONFIDENCE) return reject(`confidence ${m.confidence} < ${MIN_RECORD_CONFIDENCE}`);
  const listing = docs[m.source - 1];
  if (m.source < 2 || !listing || !isListingHost(listing.url)) return reject("cited source is not a listing");
  const defendant = facts.defendants.find((d) => normText(d) === normText(m.defendant));
  if (!defendant || !businessDefendants(facts).includes(defendant)) return reject("matched name is not a business defendant on the docket");
  if (!quoteIn(m.name_quote, listing)) return reject("name quote not found in listing");
  if (!namesDefendant(m.name_quote, defendant)) return reject("listing name does not match the defendant");
  const business_name = normText(m.name_quote).includes(normText(m.business_name)) ? m.business_name.trim() : stripEntitySuffix(defendant);
  const city = normalizeOcCity(m.city);
  if (!city) return reject(`listing is in "${m.city}", not Orange County`);
  if (!quoteIn(m.location_quote, listing)) return reject("location quote not found in listing");
  if (!normText(m.location_quote).includes(normText(m.city))) return reject("location quote does not contain the city");

  let address = m.address ?? undefined;
  let precision: Draft["location_precision"] = "city";
  if (address) {
    if (normText(m.location_quote).includes(normText(address))) precision = /^\d+\s/.test(address.trim()) ? "address" : "street";
    else address = undefined;
  }
  const zip = m.zip && normText(m.location_quote).includes(m.zip) ? m.zip : undefined;

  const docket = docs[0]!;
  const src = (d: SourceDoc) => ({ title: d.title, url: d.url, publisher: d.publisher, ...(d.published_at ? { published_at: d.published_at } : {}) });
  return {
    draft: {
      business_name,
      business_type: m.business_type as BusinessType,
      address,
      city,
      zip,
      location_precision: precision,
      filed_date: facts.filed_date,
      court: facts.court,
      case_number: facts.case_number,
      plaintiff: facts.plaintiff,
      plaintiff_firm: facts.plaintiff_firm,
      // No complaint text: the docket does not say which barriers were claimed.
      issues_quoted: [],
      laws_cited: lawsCited([docket.text]),
      sources: [src(docket), src(listing)],
      confidence: Math.min(m.confidence, precision === "city" ? 0.8 : 0.9),
      docket_id: facts.docket_id,
    },
  };
}
