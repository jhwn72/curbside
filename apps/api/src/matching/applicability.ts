// The seam between matching (John) and "how this applies to you" (Jerry, src/applicability).
//
// Jerry's module implements ApplicabilityProvider and exports it from
// `src/applicability/provider.ts` as `applicabilityProvider` (or default export).
// Matching finds it at runtime, so neither side edits the other's files. Until that file
// exists, matches are returned with `applicability` absent and status "not_available":
// never placeholder text.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ApplicabilitySchema,
  type Applicability,
  type BusinessProfile,
  type IssueCategory,
  type LawsuitRecord,
  type RuleChange,
} from "@curbside/shared";
import type { AppContext } from "../context.js";
import { sourcesFor } from "../applicability/index.js";

export type MatchedRecord =
  | { kind: "lawsuit"; record: LawsuitRecord }
  | { kind: "rule"; record: RuleChange };

export type ApplicabilityRequest = MatchedRecord & {
  profile: BusinessProfile;
  /** Relevance score 0..100 from packages/shared scoring. */
  score: number;
  /** Cited issues that match a feature the owner has (the "why"). */
  matched_issues: IssueCategory[];
  /** Miles between owner and record, lawsuits with coordinates only. */
  distance_miles?: number;
};

export interface ApplicabilityProvider {
  /**
   * Write the Applicability for one (profile, record) pair.
   * Return null when the text failed the profile-term check twice (brief 5.2): the match
   * then stays on the dashboard only and never goes into an email.
   * Throw for transient failures (missing key, network); matching does not cache those.
   * Matching caches a returned value in `matches.applicability` per (business, record) and
   * clears it when the profile changes, so implementations need no cache of their own.
   */
  applicabilityFor(req: ApplicabilityRequest, ctx: AppContext): Promise<Applicability | null>;
}

/** Per-item state shown with every match. */
export type ApplicabilityStatus =
  /** Applicability text is attached. */
  | "ready"
  /** No ApplicabilityProvider is installed yet (src/applicability/provider.ts missing). */
  | "not_available"
  /** The provider returned null: dashboard only, never emailed. */
  | "dashboard_only"
  /** The provider threw or returned invalid output this time; it will be retried. */
  | "failed"
  /** Not requested in this call (e.g. a list that doesn't generate text). */
  | "pending";

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

let override: ApplicabilityProvider | null | undefined;
let discovered: Promise<ApplicabilityProvider | null> | undefined;

/** Tests (or a server that wants to inject one) set the provider explicitly. `undefined` resets. */
export function setApplicabilityProvider(p: ApplicabilityProvider | null | undefined): void {
  override = p;
}

/** The installed provider, or null if Jerry's src/applicability/provider.ts doesn't exist yet. */
export async function getApplicabilityProvider(srcDir = SRC_DIR): Promise<ApplicabilityProvider | null> {
  if (override !== undefined) return override;
  discovered ??= (async () => {
    const file = ["provider.ts", "provider.js"]
      .map((f) => path.join(srcDir, "applicability", f))
      .find((f) => fs.existsSync(f));
    if (!file) return null;
    const mod = (await import(pathToFileURL(file).href)) as {
      applicabilityProvider?: ApplicabilityProvider;
      default?: ApplicabilityProvider;
    };
    const p = mod.applicabilityProvider ?? mod.default;
    if (!p || typeof p.applicabilityFor !== "function") {
      throw new Error("src/applicability/provider.ts must export `applicabilityProvider: ApplicabilityProvider`");
    }
    return p;
  })();
  return discovered;
}

/** Validates provider output: schema plus record_id must be the record asked about. */
export function checkApplicability(value: unknown, recordId: string): Applicability | undefined {
  const parsed = ApplicabilitySchema.safeParse(value);
  if (!parsed.success || parsed.data.record_id !== recordId) return undefined;
  return parsed.data;
}

// ---------- Where a check's source_index points ----------
//
// Jerry's sourcesFor (src/applicability/index.ts) returns the list the stored applicability text
// was written against; it can hold official rule pages that record.sources lacks.

export type SourcesFor = typeof sourcesFor;
let sourcesOverride: SourcesFor | undefined;

/** Tests set sourcesFor explicitly. `undefined` resets. */
export function setSourcesFor(fn: SourcesFor | undefined): void {
  sourcesOverride = fn;
}

/** The list a match's applicability.checks[].source_index counts into. */
export function checkSourcesFor(...args: Parameters<SourcesFor>): ReturnType<SourcesFor> {
  return (sourcesOverride ?? sourcesFor)(...args);
}
