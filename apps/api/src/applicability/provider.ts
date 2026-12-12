// "How this applies to you" (brief 5.2): for one matched lawsuit or rule change,
// Claude writes why it matters to this owner and 1 to 3 things to check.
//
// src/matching finds this file at startup, calls it for matches without text and
// caches the answer in `matches`. Returns null when the text failed our checks
// twice (dashboard only); throws on provider errors and when no rule page can be
// read, which matching tries again later.
import type { Applicability } from "@curbside/shared";
import type { AppContext } from "../context.js";
import type { DB } from "../db/index.js";
import { ClaudeRefusalError, MODELS, StructuredOutputError } from "../lib/claude.js";
import { numberSources, type Source } from "../lib/sources.js";
import type { ApplicabilityProvider, ApplicabilityRequest } from "../matching/applicability.js";
import { profileHash, recordHash } from "../matching/records.js";
import { findProblems, ruleRefInText } from "./check.js";
import { saveSources } from "./index.js";
import { CALIFORNIA_NOTE, MAX_SOURCE_CHARS, needsCaliforniaNote, officialSources, pageText } from "./official-sources.js";
import { buildPrompt, buildRetryPrompt, outputSchema, SYSTEM, type Output } from "./prompt.js";

/** Told about each rejected answer. `output` is missing if Claude gave no usable one. */
export type OnRejected = (req: ApplicabilityRequest, problems: string[], output?: Output) => void;

export const createProvider = (onRejected?: OnRejected): ApplicabilityProvider => ({
  /** Two callers asking for the same note at once (the feed and the first alert) share one generation. */
  applicabilityFor(req, ctx) {
    const key = [req.profile.id, req.kind, req.record.id, profileHash(req.profile), recordHash(req.record)].join(":");
    const running = inProgress.get(ctx.db) ?? new Map<string, Promise<Applicability | null>>();
    inProgress.set(ctx.db, running);
    let work = running.get(key);
    if (!work) {
      work = limited(() => write(req, ctx, onRejected)).finally(() => running.delete(key));
      running.set(key, work);
    }
    return work;
  },
});

export const applicabilityProvider = createProvider();

const inProgress = new WeakMap<DB, Map<string, Promise<Applicability | null>>>();

const MAX_PARALLEL = 4;
let active = 0;
const waiting: (() => void)[] = [];

/** Runs `job` when fewer than MAX_PARALLEL others are running. */
async function limited<T>(job: () => Promise<T>): Promise<T> {
  if (active >= MAX_PARALLEL) await new Promise<void>((go) => waiting.push(go));
  else active++;
  try {
    return await job();
  } finally {
    const next = waiting.shift(); // hands its slot straight to the next one
    if (next) next();
    else active--;
  }
}

async function write(req: ApplicabilityRequest, ctx: AppContext, onRejected?: OnRejected): Promise<Applicability | null> {
  const sources = await gatherSources(ctx, req);
  const output = await generate(ctx, req, sources, onRejected);
  if (!output) return null;
  const citations = sources.map(({ content: _content, ...citation }) => citation);
  saveSources(ctx.db, req.profile.id, req.kind, req.record.id, citations);
  const language = req.profile.owner_language;
  const checks = output.checks.map(({ text, rule_ref, source_index }) => {
    const index = source_index - 1; // Claude sees sources numbered from 1; the contract counts from 0
    const supported = rule_ref && ruleRefInText(rule_ref, sources[index]?.content ?? "");
    return { text, ...(supported ? { rule_ref } : {}), source_index: index };
  });
  // Once, after the last check that rests on a federal building rule only.
  const federal = [...checks].reverse().find((c) => needsCaliforniaNote(sources[c.source_index]!.url, sources));
  if (federal) federal.text += ` ${CALIFORNIA_NOTE[language] ?? CALIFORNIA_NOTE.en}`;
  return { record_id: req.record.id, why_it_matters: output.why_it_matters, checks, language };
}

/** The record's sources in their order, then official rule pages. Throws if no rule text could be read; matching tries again later. */
async function gatherSources(ctx: AppContext, req: ApplicabilityRequest): Promise<Source[]> {
  const issues = req.kind === "lawsuit" ? req.record.issues : req.record.affects_features;
  const about =
    req.kind === "lawsuit" ? req.record.issues_quoted.join(" ") : `${req.record.title} ${req.record.summary_plain}`;
  const [official, own] = await Promise.all([
    officialSources(ctx, [...req.matched_issues, ...issues], about),
    // A rule's own page is the rule text, so read it. A lawsuit's facts are already in the record.
    Promise.all(
      req.record.sources.map(async (s): Promise<Source> =>
        req.kind === "rule" ? { ...s, content: await pageText(ctx, s.url, about) } : s,
      ),
    ),
  ]);
  // If a record already cites an official page, keep that entry and give it the text.
  const merged = own.map((s) => ({ ...s, content: s.content ?? official.find((o) => o.url === s.url)?.content }));
  const all = [...merged, ...official.filter((o) => !own.some((s) => s.url === o.url))];
  if (!all.some((s) => s.content)) throw new Error("no official rule page could be read, so there is nothing to base checks on");
  return all;
}

/** One answer, and one more if the first fails our checks. structured() retries invalid JSON on its own. */
async function generate(
  ctx: AppContext,
  req: ApplicabilityRequest,
  sources: Source[],
  onRejected?: OnRejected,
): Promise<Output | null> {
  // A source must not be able to close its block or open another one in the prompt.
  const safe = (s = "") => s.replace(/<(?=\/?\s*(?:source|profile|record|language)\b)/gi, "< ");
  const numbered = numberSources(
    sources.map((s) => ({ ...s, title: safe(s.title), publisher: safe(s.publisher), content: safe(s.content) })),
    { maxCharsPerSource: MAX_SOURCE_CHARS },
  );
  const basePrompt = buildPrompt(req, numbered.text);
  let prompt = basePrompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    let data: Output;
    try {
      ({ data } = await ctx.claude.structured({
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
      }));
    } catch (e) {
      // Already retried, and the same input would fail the same way: hold it back instead of paying again on every visit.
      if (!(e instanceof StructuredOutputError || e instanceof ClaudeRefusalError)) throw e;
      onRejected?.(req, [e.message]);
      return null;
    }
    const problems = findProblems(data, req, sources);
    if (problems.length === 0) return data;
    onRejected?.(req, problems, data);
    prompt = buildRetryPrompt(basePrompt, data, problems);
  }
  return null;
}
