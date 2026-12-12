// Sourced reference data for checklist items: what the rule says (code section + official link),
// how to check it yourself, and a rough fix cost range. Nothing here is hand-written:
//
//   1. Tavily searches official rule pages (2010 ADA Standards on ada.gov / access-board.gov,
//      California Building Code chapter 11B, CCDA, DGS) and, separately, cost sources.
//   2. Claude reads them as numbered sources (no URLs) and cites source numbers.
//   3. The server maps numbers back to URLs and checks every claim against the cited text:
//      a section number must appear in an official source; cost figures must appear in the
//      cited source. Anything that fails is dropped. No cost source → no cost.
//
// Both provider calls are cached (30 days) through ProviderRuntime, so a repeat costs nothing.
// The queries below are search terms, not claims.
import { z } from "zod";
import type { IssueCategory } from "@curbside/shared";
import { ISSUE_LABELS } from "@curbside/shared";
import type { AppContext } from "../context.js";
import { MODELS } from "../lib/claude.js";
import { fromTavilyResult, numberSources, sourceIndex, type Citation, type Source } from "../lib/sources.js";

export const REFERENCE_TTL_HOURS = 24 * 30;

/** Official publishers of accessibility rules that apply in Orange County. */
export const OFFICIAL_RULE_DOMAINS = [
  "ada.gov",
  "access-board.gov",
  "dgs.ca.gov",
  "ccda.ca.gov",
  "codes.iccsafe.org",
] as const;

type Topic = { rule_query: string; cost_query?: string };

/** Search terms per issue. `null`: no checklist reference is looked up for that issue. */
export const REFERENCE_TOPICS: Record<IssueCategory, Topic | null> = {
  parking: {
    rule_query: "accessible parking spaces van accessible access aisle signage 2010 ADA Standards 502 California 11B-502",
    cost_query: "cost to restripe accessible parking space and install van accessible sign small business",
  },
  path_of_travel: {
    rule_query: "accessible route walking surface 2010 ADA Standards 402 403 California 11B-402",
    cost_query: "cost to repair uneven sidewalk accessible route small business ADA",
  },
  entrance_ramp: {
    rule_query: "ramp slope handrails entrance 2010 ADA Standards 405 California 11B-405",
    cost_query: "cost to build ADA wheelchair ramp at business entrance",
  },
  door_hardware: {
    rule_query: "door hardware operable parts lever 2010 ADA Standards 404.2.7 California 11B-404.2.7",
    cost_query: "cost to replace door knob with ADA lever handle business",
  },
  door_width_threshold: {
    rule_query: "door clear width threshold 2010 ADA Standards 404.2.3 404.2.5 California 11B-404.2",
    cost_query: "cost to widen door or replace threshold ADA business",
  },
  restroom: {
    rule_query: "toilet rooms grab bars clearance 2010 ADA Standards 603 604 California 11B-603 11B-604",
    cost_query: "cost to install ADA grab bars and remodel restroom small business",
  },
  counter_height: {
    rule_query: "sales and service counters height 2010 ADA Standards 904.4 California 11B-904.4",
    cost_query: "cost to lower sales counter section ADA small business",
  },
  dining_surfaces: {
    rule_query: "dining surfaces work surfaces height knee clearance 2010 ADA Standards 902 226 California 11B-902",
    cost_query: "cost of ADA compliant restaurant tables",
  },
  signage: {
    rule_query: "accessible signs tactile characters international symbol of accessibility 2010 ADA Standards 703 California 11B-703",
    cost_query: "cost of ADA compliant restroom sign braille tactile",
  },
  fitting_room: {
    rule_query: "dressing fitting rooms accessible bench 2010 ADA Standards 803 222 California 11B-803",
    cost_query: "cost to make fitting room accessible ADA bench",
  },
  pool_spa: {
    rule_query: "swimming pools spas accessible means of entry pool lift 2010 ADA Standards 1009 242",
    cost_query: "cost of ADA pool lift installation hotel",
  },
  lodging_room: {
    rule_query: "transient lodging guest rooms mobility features 2010 ADA Standards 224 806 California 11B-224",
    cost_query: "cost to convert hotel room to ADA accessible room",
  },
  website: {
    rule_query: "guidance on web accessibility and the ADA businesses open to the public",
    cost_query: "cost of website accessibility audit and remediation small business",
  },
  service_animal: {
    rule_query: "service animals requirements businesses ADA",
  },
  other: null,
};

export type RuleRef = { ref: string; title: string; says: string; source: Citation };
export type CheckStep = { text: string; source: Citation };
export type CostRange = { low: number; high: number; currency: "USD"; what: string; source: Citation };

export type ChecklistReference = {
  issue: IssueCategory;
  language: string;
  rules: RuleRef[];
  how_to_check: CheckStep[];
  /** Absent when no source stated a cost (never estimated). */
  cost?: CostRange;
};

const Out = z.object({
  rules: z
    .array(
      z.object({
        ref: z.string().min(1).describe("Section number exactly as printed in the source, e.g. '502.6' or '11B-502.6'."),
        title: z.string().min(1).describe("Section title as printed in the source."),
        says: z.string().min(1).describe("One or two plain sentences, 6th grade, owner's language: what this section requires."),
        source_index: sourceIndex(),
      }),
    )
    .max(2),
  how_to_check: z
    .array(
      z.object({
        text: z.string().min(1).describe("One plain step the owner can do themselves, owner's language. Measurements only from the source."),
        source_index: sourceIndex(),
      }),
    )
    .max(3),
  cost: z
    .object({
      low: z.number().nonnegative().describe("Low end in US dollars, exactly as stated in the source."),
      high: z.number().nonnegative().describe("High end in US dollars, exactly as stated in the source."),
      what: z.string().min(1).describe("What the cost is for, as the source describes it, owner's language."),
      source_index: sourceIndex(),
    })
    .nullable()
    .describe("Null unless a source states a dollar range or figures for this fix."),
});

const SYSTEM = `You prepare a self-check card for a small business owner about one accessibility topic.
Use only the numbered sources. Never add facts, numbers, section numbers or costs that are not in the cited source.
Rules come only from official rule sources (marked official="yes"). Quote section numbers exactly as printed.
Write in plain words at about a 6th grade level, in the requested language. Keep section numbers and titles in the original.
This is information, not legal advice: never say the owner is or is not in violation, and never predict lawsuits.
If no source states a cost, set cost to null. Answer only by calling the tool.`;

const norm = (s: string) => s.toLowerCase().replace(/[\s ]+/g, "");

/** True when `n` appears as a dollar figure in `text` (commas ignored). */
export function figureInText(n: number, text: string): boolean {
  const digits = text.replace(/(\d),(?=\d{3})/g, "$1");
  const re = new RegExp(`(^|[^\\d.])${String(n).replace(".", "\\.")}(?![\\d])`);
  if (re.test(digits)) return true;
  // "$1.2k" style is not accepted; "$1,200" and "1200" are.
  return false;
}

/**
 * Look up the reference card for one issue. Returns null when the issue has no topic or no
 * official source was found. Throws MissingKeyError / FixtureMissingError from the clients.
 */
export async function lookupReference(
  ctx: AppContext,
  issue: IssueCategory,
  language: string,
): Promise<ChecklistReference | null> {
  const topic = REFERENCE_TOPICS[issue];
  if (!topic) return null;

  const ruleSearch = await ctx.tavily.search(topic.rule_query, {
    searchDepth: "advanced",
    chunksPerSource: 3,
    maxResults: 4,
    includeDomains: [...OFFICIAL_RULE_DOMAINS],
    ttlHours: REFERENCE_TTL_HOURS,
  });
  const official = ruleSearch.results.map(fromTavilyResult).filter((s) => isOfficial(s.url));
  if (official.length === 0) return null;

  let costSources: Source[] = [];
  if (topic.cost_query) {
    const costSearch = await ctx.tavily.search(topic.cost_query, {
      searchDepth: "advanced",
      chunksPerSource: 3,
      maxResults: 4,
      ttlHours: REFERENCE_TTL_HOURS,
    });
    const seen = new Set(official.map((s) => s.url));
    costSources = costSearch.results.map(fromTavilyResult).filter((s) => !seen.has(s.url));
  }

  const all = [...official, ...costSources];
  const numbered = numberSources(all, { maxCharsPerSource: 6000 });
  const officialIdx = new Set(official.map((_, i) => i + 1));
  const marked = numbered.text.replace(/<source index="(\d+)">/g, (m, n: string) =>
    officialIdx.has(Number(n)) ? `<source index="${n}" official="yes">` : m,
  );

  const schema = Out.refine(
    (o) =>
      numbered.allKnown([
        ...o.rules.map((r) => r.source_index),
        ...o.how_to_check.map((c) => c.source_index),
        ...(o.cost ? [o.cost.source_index] : []),
      ]) && o.rules.every((r) => officialIdx.has(r.source_index)),
    "Cite only the numbered sources; rules only from official sources.",
  );

  const { data } = await ctx.claude.structured({
    model: MODELS.sonnet,
    system: SYSTEM,
    prompt: `${marked}\n\nTopic: ${ISSUE_LABELS[issue]} (${issue}).\nLanguage for plain text: ${language}.\nFill in the self-check card.`,
    tool: { name: "record_checklist_reference", description: "Record the sourced self-check card.", schema },
    ttlHours: REFERENCE_TTL_HOURS,
    effort: "low",
  });

  const content = (i: number) => numbered.sources[i - 1]?.content ?? "";
  const rules: RuleRef[] = data.rules
    .filter((r) => officialIdx.has(r.source_index) && norm(content(r.source_index)).includes(norm(r.ref)))
    .map((r) => ({ ref: r.ref, title: r.title, says: r.says, source: numbered.cite(r.source_index) }));
  const how_to_check: CheckStep[] = data.how_to_check.map((c) => ({ text: c.text, source: numbered.cite(c.source_index) }));
  let cost: CostRange | undefined;
  if (data.cost) {
    const text = content(data.cost.source_index);
    const { low, high } = data.cost;
    if (low <= high && figureInText(low, text) && figureInText(high, text)) {
      cost = { low, high, currency: "USD", what: data.cost.what, source: numbered.cite(data.cost.source_index) };
    }
  }
  if (rules.length === 0 && how_to_check.length === 0 && !cost) return null;
  return { issue, language, rules, how_to_check, ...(cost ? { cost } : {}) };
}

export function isOfficial(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return OFFICIAL_RULE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}
