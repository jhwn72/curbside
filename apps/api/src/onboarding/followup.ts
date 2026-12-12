// The single follow-up round (brief 3.1). Claude reads only the owner's answer
// (with the question and current profile for context); code merges the facts
// it found into the profile. Existing values are never dropped by the model,
// and a second follow-up is refused.
import type { BusinessProfile } from "@curbside/shared";
import type { AppContext } from "../context.js";
import { MODELS } from "../lib/claude.js";
import { EXTRACT_SYSTEM, EXTRACT_TOOL, finishExtraction } from "./extract.js";
import { ExtractionSchema, toBusinessProfile, type FollowupField } from "./schema.js";

export async function extractFollowup(
  ctx: AppContext,
  profile: BusinessProfile,
  question: string | undefined,
  answer: string,
) {
  const { data } = await ctx.claude.structured({
    model: MODELS.sonnet,
    system: `${EXTRACT_SYSTEM}

This is the owner's answer to a follow-up question. Fill only what the ANSWER says; everything else is null, even if the current profile already has it. Evidence quotes come from the answer. Use the current profile only to understand the answer (for example "yes, about 10 spots" answers a parking question). Set owner_language to "${profile.owner_language}". followup_question must be null.`,
    prompt: `Question we asked: ${question ?? "(the owner added details on their own)"}

Current profile (context only):
${JSON.stringify({ ...profile, source_quotes: undefined, confidence: undefined })}

The owner's answer:
<owner_text>
${answer}
</owner_text>`,
    tool: { name: EXTRACT_TOOL, description: "Record the facts in the owner's answer. Unmentioned fields are null.", schema: ExtractionSchema },
    maxTokens: 4000,
  });
  return finishExtraction({ ...data, owner_language: profile.owner_language }, [answer], { allowFollowup: false });
}

/** Copy every non-null fact from `answer` (profile-shaped) into `profile`. */
export function mergeAnswer(profile: BusinessProfile, answer: Record<string, unknown>): BusinessProfile {
  const base = structuredClone(profile) as unknown as Record<string, unknown>;
  const quotes = { ...profile.source_quotes };
  const confidence = { ...profile.confidence };
  const aq = (answer.source_quotes ?? {}) as Record<string, string>;
  const ac = (answer.confidence ?? {}) as Record<string, number>;

  const walk = (target: Record<string, unknown>, src: Record<string, unknown>, prefix: string) => {
    for (const [k, v] of Object.entries(src)) {
      if (!prefix && ["source_quotes", "confidence", "owner_language", "id"].includes(k)) continue;
      if (v === null || v === undefined) continue;
      const path = prefix ? `${prefix}.${k}` : k;
      if (Array.isArray(v)) {
        if (v.length) target[k] = [...new Set([...(Array.isArray(target[k]) ? (target[k] as unknown[]) : []), ...v])];
      } else if (typeof v === "object") {
        if (!target[k] || typeof target[k] !== "object") target[k] = {};
        walk(target[k] as Record<string, unknown>, v as Record<string, unknown>, path);
      } else {
        target[k] = v;
      }
    }
  };
  walk(base, answer, "");
  for (const [p, q] of Object.entries(aq)) quotes[p] = q;
  for (const [p, c] of Object.entries(ac)) confidence[p] = c;
  return toBusinessProfile(profile.id, { ...base, source_quotes: quotes, confidence });
}

export type FollowupOutcome = { profile: BusinessProfile; missing: FollowupField[]; noWebsite: boolean };
