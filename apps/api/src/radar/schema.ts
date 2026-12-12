// Radar-internal schemas. LawsuitRecordSchema mirrors packages/shared (brief 4.1) field for field.
// TODO(after john/shared-scoring merges): import LawsuitRecordSchema, ISSUE_CATEGORIES,
// BUSINESS_TYPES and MIN_RECORD_CONFIDENCE from "@curbside/shared" and delete the copies here.
import { z } from "zod";
import type { LawsuitRecord } from "@curbside/shared";

export const MIN_RECORD_CONFIDENCE = 0.7;

export const BUSINESS_TYPES = [
  "restaurant", "cafe_bakery", "bar", "retail", "grocery_market",
  "salon_nail_spa", "medical_dental", "auto_service", "hotel_motel",
  "gym_studio", "professional_office", "gas_station", "other",
] as const;

export const ISSUE_CATEGORIES = [
  "parking", "path_of_travel", "entrance_ramp", "door_hardware", "door_width_threshold",
  "restroom", "counter_height", "dining_surfaces", "signage", "fitting_room",
  "pool_spa", "lodging_room", "website", "service_animal", "other",
] as const;

export const BusinessTypeSchema = z.enum(BUSINESS_TYPES);
export const IssueCategorySchema = z.enum(ISSUE_CATEGORIES);

export const SourceSchema = z.object({
  title: z.string(),
  url: z.url(),
  publisher: z.string(),
  published_at: z.string().optional(),
});

export const LawsuitRecordSchema = z.object({
  id: z.string(),
  business_name: z.string().min(1),
  business_type: BusinessTypeSchema,
  address: z.string().optional(),
  city: z.string().min(1),
  zip: z.string().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  location_precision: z.enum(["address", "street", "city"]),
  filed_date: z.string().optional(),
  court: z.string().optional(),
  case_number: z.string().optional(),
  plaintiff: z.string().optional(),
  plaintiff_firm: z.string().optional(),
  issues: z.array(IssueCategorySchema),
  issues_quoted: z.array(z.string()),
  laws_cited: z.array(z.string()),
  outcome: z
    .object({
      status: z.enum(["settled", "dismissed", "judgment", "pending"]),
      amount: z.string().optional(),
      source_index: z.number().int().nonnegative(),
    })
    .optional(),
  sources: z.array(SourceSchema).min(1),
  confidence: z.number().min(0).max(1),
  first_seen: z.string(),
  last_seen: z.string(),
});

// Compile-time check that the local schema matches the shared type.
type _Check = z.infer<typeof LawsuitRecordSchema> extends LawsuitRecord
  ? LawsuitRecord extends z.infer<typeof LawsuitRecordSchema> ? true : never
  : never;
export const _schemaMatchesSharedType: _Check = true;

export type SourceId = "courtlistener" | "tavily_news" | "tavily_tracking" | "ccda";
export const SOURCE_IDS: SourceId[] = ["courtlistener", "tavily_news", "tavily_tracking", "ccda"];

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
  docket_id: number;
  court: string;             // "C.D. Cal."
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
  seen_keys: string[];       // items already processed (bounded)
  pending?: Record<string, { reason: string; first_seen: string; docket?: DocketFacts; docket_url?: string }>;
};
