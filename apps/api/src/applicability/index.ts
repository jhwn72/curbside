// "How this applies to you" (brief 5.2): for one matched lawsuit or rule change,
// Claude writes why it matters to this owner and 1 to 3 things to check.
//
//   const explained = await explainMatch(ctx, { businessId, profile, score, kind: "lawsuit", record });
//   if (explained) explained.sources[explained.applicability.checks[0].source_index].url
//
// The result lives in `matches` (plus applicability_cache for sources and the
// input hash), so asking again costs nothing until the profile or record changes.
// Provider errors (no key, network, refusal) throw and store nothing.
import crypto from "node:crypto";
import { ApplicabilitySchema, type Applicability, type BusinessProfile, type LawsuitRecord, type RuleChange } from "@curbside/shared";
import type { AppContext } from "../context.js";
import { nowIso, parseJson, type DB } from "../db/index.js";
import { MODELS } from "../lib/claude.js";
import { stableStringify } from "../lib/provider.js";
import { numberSources, type Source } from "../lib/sources.js";
import { findProblems, ruleRefInText } from "./check.js";
import { MAX_SOURCE_CHARS, officialSources, pageText } from "./official-sources.js";
import { buildPrompt, buildRetryPrompt, outputSchema, profileFacts, recordFacts, SYSTEM, type Output } from "./prompt.js";

export type ExplainInput = { businessId: string; profile: BusinessProfile; score: number } & (
  | { kind: "lawsuit"; record: LawsuitRecord }
  | { kind: "rule"; record: RuleChange }
);

/** sources = record.sources first, in their original order, then any official rule pages. Each check's source_index is a 0-BASED index into it. */
export type Explained = { applicability: Applicability; sources: LawsuitRecord["sources"] };

/** null = no acceptable text after one regeneration; the match is marked dashboard_only. */
export async function explainMatch(ctx: AppContext, input: ExplainInput): Promise<Explained | null> {
  // `matches` needs the business row. Find out before paying for text that can't be stored.
  if (!ctx.db.prepare("SELECT 1 FROM businesses WHERE id = ?").get(input.businessId)) {
    throw new Error(`explainMatch: no businesses row for "${input.businessId}". Save the profile first.`);
  }
  const facts = {
    profile: profileFacts(input.profile),
    record: recordFacts(input),
    language: input.profile.owner_language,
  };
  const hash = crypto
    .createHash("sha256")
    .update(stableStringify({ system: SYSTEM, facts, sources: input.record.sources }))
    .digest("hex");

  const stored = readStored(ctx.db, input, hash);
  if (stored !== undefined) return stored;

  const sources = await gatherSources(ctx, input);
  const output = await generate(ctx, input.profile, facts, sources);
  const explained = output && {
    applicability: toApplicability(output, input, sources),
    sources: sources.map(({ content: _content, ...citation }) => citation),
  };
  store(ctx.db, input, hash, explained);
  return explained;
}

async function gatherSources(ctx: AppContext, input: ExplainInput): Promise<Source[]> {
  const issues = input.kind === "lawsuit" ? input.record.issues : input.record.affects_features;
  const [official, own] = await Promise.all([
    officialSources(ctx, input.profile, issues),
    // A rule's own page is the rule text, so read it. A lawsuit's facts are already in the record.
    Promise.all(
      input.record.sources.map(async (s): Promise<Source> =>
        input.kind === "rule" ? { ...s, content: await pageText(ctx, s.url) } : s,
      ),
    ),
  ]);
  // If a record already cites an official page, keep that entry and give it the text.
  const merged = own.map((s) => ({ ...s, content: s.content ?? official.find((o) => o.url === s.url)?.content }));
  return [...merged, ...official.filter((o) => !own.some((s) => s.url === o.url))];
}

/** One answer, and one more if the first fails our checks. structured() retries invalid JSON on its own. */
async function generate(
  ctx: AppContext,
  profile: BusinessProfile,
  facts: Parameters<typeof buildPrompt>[0],
  sources: Source[],
): Promise<Output | null> {
  const numbered = numberSources(sources, { maxCharsPerSource: MAX_SOURCE_CHARS });
  const basePrompt = buildPrompt(facts, numbered.text);
  let prompt = basePrompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data } = await ctx.claude.structured({
      model: MODELS.sonnet,
      system: SYSTEM,
      prompt,
      tool: {
        name: "explain_match",
        description: "Record how this lawsuit or rule change applies to the owner's business.",
        schema: outputSchema(numbered),
      },
      effort: "medium",
      ttlHours: 0, // `matches` is the cache; a rejected answer must never come back from the response cache
    });
    const problems = findProblems(data, profile);
    if (problems.length === 0) return data;
    prompt = buildRetryPrompt(basePrompt, data, problems);
  }
  return null;
}

function toApplicability(output: Output, input: ExplainInput, sources: Source[]): Applicability {
  return {
    record_id: input.record.id,
    why_it_matters: output.why_it_matters,
    checks: output.checks.map(({ text, rule_ref, source_index }) => {
      const index = source_index - 1; // Claude sees sources numbered from 1; the contract counts from 0
      const supported = rule_ref && ruleRefInText(rule_ref, sources[index]?.content ?? "");
      return { text, ...(supported ? { rule_ref } : {}), source_index: index };
    }),
    language: input.profile.owner_language,
  };
}

/** Stored answer for exactly these inputs: an explanation, null (failed before), or undefined (not stored). */
function readStored(db: DB, input: ExplainInput, hash: string): Explained | null | undefined {
  const key = [input.businessId, input.kind, input.record.id];
  const row = db
    .prepare(
      `SELECT m.applicability, m.dashboard_only, c.sources
       FROM matches m JOIN applicability_cache c USING (business_id, record_kind, record_id)
       WHERE business_id = ? AND record_kind = ? AND record_id = ? AND c.content_hash = ?`,
    )
    .get(...key, hash) as { applicability: string | null; dashboard_only: number; sources: string } | undefined;
  if (!row) return undefined;
  const applicability = ApplicabilitySchema.safeParse(parseJson(row.applicability, null));
  if (!applicability.success && !row.dashboard_only) return undefined;

  // Scores drift with time (recency), the text doesn't.
  db.prepare("UPDATE matches SET score = ? WHERE business_id = ? AND record_kind = ? AND record_id = ?").run(input.score, ...key);
  return applicability.success ? { applicability: applicability.data, sources: parseJson(row.sources, []) } : null;
}

function store(db: DB, input: ExplainInput, hash: string, explained: Explained | null): void {
  const key = [input.businessId, input.kind, input.record.id];
  db.transaction(() => {
    // alerted_at and created_at keep their values.
    db.prepare(
      `INSERT INTO matches (business_id, record_kind, record_id, score, applicability, dashboard_only)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET
         score = excluded.score, applicability = excluded.applicability, dashboard_only = excluded.dashboard_only`,
    ).run(...key, input.score, explained && JSON.stringify(explained.applicability), explained ? 0 : 1);
    db.prepare(
      `INSERT INTO applicability_cache (business_id, record_kind, record_id, content_hash, sources, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET
         content_hash = excluded.content_hash, sources = excluded.sources, updated_at = excluded.updated_at`,
    ).run(...key, hash, JSON.stringify(explained?.sources ?? []), nowIso());
  })();
}
