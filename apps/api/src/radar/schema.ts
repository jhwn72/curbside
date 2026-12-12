// Radar-internal types. The record contract (LawsuitRecord, its Zod schema, the issue and business
// taxonomies) lives in @curbside/shared; re-exported here so radar files import from one place.
export {
  BUSINESS_TYPES, ISSUE_CATEGORIES, LawsuitRecordSchema, MIN_RECORD_CONFIDENCE,
} from "@curbside/shared";

export type SourceId = "courtlistener" | "tavily_dockets" | "tavily_news" | "tavily_tracking" | "ccda";
// tavily_dockets runs right after courtlistener so it can resolve dockets CourtListener parked.
export const SOURCE_IDS: SourceId[] = ["courtlistener", "tavily_dockets", "tavily_news", "tavily_tracking", "ccda"];

/** One document a source adapter found. Every URL here came from the provider, never a model. */
export type SourceDoc = {
  url: string;
  title: string;
  publisher: string;
  published_at?: string;
  text: string;
};

/** Structured docket facts that came from CourtListener itself (trusted over model output). */
export type DocketFacts = {
  /** CourtListener docket id; absent for dockets found on other sites. */
  docket_id?: number;
  court: string;             // "C.D. Cal." or "Orange County Superior Court"
  case_number: string;       // "8:25-cv-01287"
  case_name: string;
  filed_date?: string;       // ISO date
  plaintiff?: string;
  plaintiff_firm?: string;
  defendants: string[];
  nature_of_suit?: string;
  cause?: string;
};

/** A unit of work for extraction: one or more source documents about (possibly) one suit. */
export type Candidate = {
  source: SourceId;
  key: string;               // stable per item, used for the per-source seen set
  docs: SourceDoc[];         // numbered [1..n] when sent to Claude
  docket?: DocketFacts;
  /** Set by adapters that already know the item is an OC accessibility suit (skips triage). */
  pretriaged?: boolean;
};

/** Context statistics (CCDA): never become map pins. */
export type ContextStat = {
  id: string;
  kind: "top_violation" | "complaint_count";
  period: string;
  label: string;
  rank?: number;
  count: number;
  percent?: string;
  source: { title: string; url: string; publisher: string };
  fetched_at: string;
};

export type SourceCursor = {
  source: SourceId;
  last_seen?: string;        // ISO date of newest item seen (filed date or published date)
  last_run?: string;         // ISO timestamp
  swept_from?: string;       // earliest date a completed sweep covered (CourtListener)
  seen_keys: string[];       // items already processed (bounded)
  /** Tavily adapters: query key -> ISO date it last ran, so reruns spend credits on queries not run lately. */
  query_log?: Record<string, string>;
  pending?: Record<string, PendingDocket>;
};

/** A docket whose business location is not sourced yet. */
export type PendingDocket = {
  reason: string;
  first_seen: string;
  docket?: DocketFacts;
  docket_url?: string;
  /** When the defendant lookup last ran for this docket (it is not retried for 30 days). */
  locate_attempted?: string;
  /** Site the docket page is on, when it is not CourtListener (tavily_dockets). */
  publisher?: string;
};
