// "How this applies to you" (brief 5.2): for one matched lawsuit or rule change,
// Claude writes why it matters to this owner and 1 to 3 things to check.
//
// src/matching finds this file at startup, calls it for matches without text and
// caches the answer in `matches`. Returns null when the text failed our checks
// twice (dashboard only); throws on provider errors, which matching tries again later.
import type { AppContext } from "../context.js";
import { MODELS } from "../lib/claude.js";
import { numberSources, type Source } from "../lib/sources.js";
import type { ApplicabilityProvider, ApplicabilityRequest } from "../matching/applicability.js";
import { findProblems, ruleRefInText } from "./check.js";
import { saveSources } from "./index.js";
import { MAX_SOURCE_CHARS, officialSources, pageText } from "./official-sources.js";
import { buildPrompt, buildRetryPrompt, outputSchema, SYSTEM, type Output } from "./prompt.js";

export const applicabilityProvider: ApplicabilityProvider = {
  async applicabilityFor(req, ctx) {
    const sources = await gatherSources(ctx, req);
    const output = await generate(ctx, req, sources);
    if (!output) return null;
    const citations = sources.map(({ content: _content, ...citation }) => citation);
    saveSources(ctx.db, req.profile.id, req.kind, req.record.id, citations);
    return {
      record_id: req.record.id,
      why_it_matters: output.why_it_matters,
      checks: output.checks.map(({ text, rule_ref, source_index }) => {
        const index = source_index - 1; // Claude sees sources numbered from 1; the contract counts from 0
        const supported = rule_ref && ruleRefInText(rule_ref, sources[index]?.content ?? "");
        return { text, ...(supported ? { rule_ref } : {}), source_index: index };
      }),
      language: req.profile.owner_language,
    };
  },
};

/** The record's sources in their order, then official rule pages. */
async function gatherSources(ctx: AppContext, req: ApplicabilityRequest): Promise<Source[]> {
  const issues = req.kind === "lawsuit" ? req.record.issues : req.record.affects_features;
  const [official, own] = await Promise.all([
    officialSources(ctx, [...req.matched_issues, ...issues]),
    // A rule's own page is the rule text, so read it. A lawsuit's facts are already in the record.
    Promise.all(
      req.record.sources.map(async (s): Promise<Source> =>
        req.kind === "rule" ? { ...s, content: await pageText(ctx, s.url) } : s,
      ),
    ),
  ]);
  // If a record already cites an official page, keep that entry and give it the text.
  const merged = own.map((s) => ({ ...s, content: s.content ?? official.find((o) => o.url === s.url)?.content }));
  return [...merged, ...official.filter((o) => !own.some((s) => s.url === o.url))];
}

/** One answer, and one more if the first fails our checks. structured() retries invalid JSON on its own. */
async function generate(ctx: AppContext, req: ApplicabilityRequest, sources: Source[]): Promise<Output | null> {
  const numbered = numberSources(sources, { maxCharsPerSource: MAX_SOURCE_CHARS });
  const basePrompt = buildPrompt(req, numbered.text);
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
    const problems = findProblems(data, req.profile);
    if (problems.length === 0) return data;
    prompt = buildRetryPrompt(basePrompt, data, problems);
  }
  return null;
}
