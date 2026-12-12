// Schemas for onboarding: the tool Claude fills in, the wire events, and the
// conversion from Claude's output to a shared BusinessProfile.
//
// The tool schema differs from BusinessProfile on purpose: every field is
// required but nullable, so Claude has to write `null` for anything the owner
// didn't say instead of leaving it out or guessing. Evidence (quote +
// confidence per field) is a list, which models fill more reliably than a
// free-form record; it becomes source_quotes / confidence on the profile.
import { z } from "zod";
import { BUSINESS_TYPES, BusinessProfileSchema, SourceSchema, type BusinessProfile } from "@curbside/shared";

const n = <T extends z.ZodType>(t: T) => t.nullable();

export const ExtractionSchema = z.object({
  owner_language: z
    .string()
    .min(2)
    .describe("Language the owner wrote in, as a BCP-47 tag: primary subtag only (vi, es, en, ko), except zh-Hans or zh-Hant for Chinese."),
  name: n(z.string()).describe("Business name exactly as the owner said it, or null."),
  business_type: n(z.enum(BUSINESS_TYPES)).describe("Closest business type, or null if the owner didn't say what the business does."),
  business_type_detail: n(z.string()).describe('Short description in the owner\'s words, e.g. "pho restaurant", or null.'),
  address: n(z.string()).describe("Street address (number and street) only if the owner said it, else null. Never just a street name."),
  city: n(z.string()),
  zip: n(z.string()),
  years_open: n(z.number().nonnegative()),
  employees: n(z.number().int().nonnegative()),
  owns_building: n(z.boolean()).describe("true if they own the building, false if they rent or lease, null if not said."),
  facility: z.object({
    customer_parking: n(
      z.object({
        has_lot: z.boolean(),
        spaces: n(z.number().int().nonnegative()),
        shared_lot: n(z.boolean()),
      }),
    ).describe("null if parking wasn't mentioned. has_lot false if they said customers have no lot (street parking only)."),
    entrance: n(
      z.object({
        steps: n(z.boolean()),
        ramp: n(z.boolean()),
        door_type: n(z.string()),
        notes: n(z.string()),
      }),
    ),
    customer_restroom: n(z.boolean()).describe("Whether customers can use a restroom there."),
    seating: n(
      z.object({
        indoor_seats: n(z.number().int().nonnegative()),
        outdoor_seating: n(z.boolean()),
        counter_service: n(z.boolean()),
      }),
    ),
    sales_counter: n(z.boolean()),
    fitting_rooms: n(z.boolean()),
    pool_or_spa: n(z.boolean()),
    lodging_rooms: n(z.number().int().nonnegative()),
  }),
  online: z.object({
    website_url: n(z.string()).describe("Website address only if the owner said it, else null. Never make one up."),
    has_website: n(z.boolean()).describe("false if the owner said they have no website, true if they said they have one, else null."),
    online_ordering: n(z.boolean()),
    booking: n(z.boolean()),
  }),
  languages: z.array(z.string()).describe("Languages spoken with customers, as BCP-47 tags. Empty if not said."),
  casp_inspected: n(z.boolean()),
  followup_question: n(z.string()).describe(
    "One short, friendly line in owner_language asking only for the missing items among: street address, customer parking, customer restroom, website. null if none are missing.",
  ),
  evidence: z
    .array(
      z.object({
        path: z.string().describe('Field path, e.g. "facility.customer_parking" or "online.website_url".'),
        quote: z.string().describe("The exact words from the owner's text this field came from, copied verbatim."),
        confidence: z.number().min(0).max(1),
      }),
    )
    .describe("One entry per non-null field."),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

/** The risk-relevant fields the single follow-up may ask about (brief 3.1). */
export const FOLLOWUP_FIELDS = ["address", "facility.customer_parking", "facility.customer_restroom", "online.website_url"] as const;
export type FollowupField = (typeof FOLLOWUP_FIELDS)[number];

// ---------- Wire format for POST /v1/onboard/extract (NDJSON) ----------

/** A partial profile: nested objects, `null` = Claude said unknown, absent = not written yet. */
const PartialProfile = z.record(z.string(), z.unknown());

export const ExtractStartEvent = z.object({ type: z.literal("start"), profile_id: z.string() });
export const ExtractPartialEvent = z.object({ type: z.literal("partial"), profile: PartialProfile });
export const ExtractFinalEvent = z.object({
  type: z.literal("final"),
  profile: BusinessProfileSchema,
  missing_fields: z.array(z.enum(FOLLOWUP_FIELDS)),
  followup_question: z.string().optional(),
  /** true when the owner gave a name and city but no address or website: call POST /v1/onboard/lookup. */
  lookup_available: z.boolean(),
  /** Same value as the session cookie, for clients that can't keep cookies (curl, tests). */
  session_token: z.string(),
});
export const ExtractErrorEvent = z.object({
  type: z.literal("error"),
  error: z.string(),
  message: z.string(),
});
export const ExtractEvent = z.discriminatedUnion("type", [ExtractStartEvent, ExtractPartialEvent, ExtractFinalEvent, ExtractErrorEvent]);
export type ExtractEvent = z.infer<typeof ExtractEvent>;

// ---------- Requests and responses ----------

export const MAX_RAMBLE_CHARS = 6_000;
export const MAX_FOLLOWUP_CHARS = 2_000;

export const ExtractRequest = z.object({
  /** A few minutes of talking is 1,000 to 4,000 characters; the cap bounds what one request can spend. */
  text: z.string().trim().min(1).max(MAX_RAMBLE_CHARS),
  /** Speech-recognition language from the UI, e.g. "vi-VN". A hint only; owner_language is detected from the text. */
  language: z.string().max(35).optional(),
});

export const FollowupRequest = z.object({ profile_id: z.string(), text: z.string().trim().min(1).max(MAX_FOLLOWUP_CHARS) });

export const SUGGESTION_FIELDS = ["address", "online.website_url", "business_type_detail"] as const;

export const SuggestionSchema = z.object({
  id: z.string(),
  field: z.enum(SUGGESTION_FIELDS),
  value: z.string(),
  /** Set when several businesses matched: which one this value belongs to. */
  candidate: z.string().optional(),
  sources: z.array(SourceSchema).min(1),
  confidence: z.number().min(0).max(1),
  status: z.enum(["pending", "confirmed", "rejected"]),
});
export type Suggestion = z.infer<typeof SuggestionSchema>;

export const LookupResponse = z.object({
  status: z.enum(["one_match", "several_matches", "no_match", "not_needed"]),
  suggestions: z.array(SuggestionSchema),
  /** When several businesses share the name: what tells them apart, with sources. */
  candidates: z.array(z.object({ name: z.string(), what_separates: z.string(), sources: z.array(SourceSchema) })),
});

export const ConfirmSuggestionRequest = z.object({
  profile_id: z.string(),
  suggestion_id: z.string(),
  accept: z.boolean().default(true),
});

export const ProfileResponse = z.object({
  profile: BusinessProfileSchema,
  missing_fields: z.array(z.enum(FOLLOWUP_FIELDS)),
  email: z.string().nullable(),
  email_confirmed: z.boolean(),
  ramble_text: z.string().nullable(),
  suggestions: z.array(SuggestionSchema),
});

export const MagicLinkRequest = z.object({
  /** Omit to get a fresh sign-in link for an email that is already confirmed. */
  profile_id: z.string().optional(),
  email: z.email().max(254),
  alert_instant: z.boolean().optional(),
  alert_weekly: z.boolean().optional(),
});

// ---------- Conversion ----------

/** Map Claude's tool output (or a partial snapshot of it) to profile shape. Keeps nulls. */
export function extractionToPartial(x: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x)) {
    if (k === "followup_question" || k === "evidence") continue;
    if (k === "online" && v && typeof v === "object") {
      const { has_website: _h, ...rest } = v as Record<string, unknown>;
      out.online = rest;
      continue;
    }
    out[k] = v;
  }
  if (Array.isArray(x.evidence)) {
    const { source_quotes, confidence } = evidenceToRecords(x.evidence as unknown[]);
    out.source_quotes = source_quotes;
    out.confidence = confidence;
  }
  return out;
}

function evidenceToRecords(items: unknown[]) {
  const source_quotes: Record<string, string> = {};
  const confidence: Record<string, number> = {};
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const { path, quote, confidence: c } = item as { path?: unknown; quote?: unknown; confidence?: unknown };
    if (typeof path !== "string" || !path) continue;
    if (typeof quote === "string" && quote) source_quotes[path] = quote;
    if (typeof c === "number" && c >= 0 && c <= 1) confidence[path] = c;
  }
  return { source_quotes, confidence };
}

/** Drop nulls everywhere a BusinessProfile field is optional-only (undefined = unknown there). */
export function stripNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripNulls);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== null) out[k] = stripNulls(v);
    return out;
  }
  return value;
}

/** Nullable-at-top facility fields keep `null` (the shared schema allows it there). */
const FACILITY_NULLABLE = [
  "customer_parking", "entrance", "customer_restroom", "seating", "sales_counter", "fitting_rooms", "pool_or_spa", "lodging_rooms",
];

/** Build a validated BusinessProfile from a profile-shaped object that may contain nulls. */
export function toBusinessProfile(id: string, shaped: Record<string, unknown>): BusinessProfile {
  const facility = (shaped.facility ?? {}) as Record<string, unknown>;
  const cleanFacility: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(facility)) {
    cleanFacility[k] = v === null && FACILITY_NULLABLE.includes(k) ? null : stripNulls(v);
  }
  const base = stripNulls({ ...shaped, facility: undefined }) as Record<string, unknown>;
  for (const k of ["owns_building", "casp_inspected"] as const) {
    if (shaped[k] === null) base[k] = null;
  }
  return BusinessProfileSchema.parse({
    ...base,
    id,
    business_type: shaped.business_type ?? "other",
    facility: cleanFacility,
    online: stripNulls(shaped.online ?? {}),
    languages: Array.isArray(shaped.languages) ? shaped.languages : [],
    owner_language: typeof shaped.owner_language === "string" && shaped.owner_language ? shaped.owner_language : "en",
    source_quotes: shaped.source_quotes ?? {},
    confidence: shaped.confidence ?? {},
  });
}

/** Read a dotted path; undefined if absent. */
export function readPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** Set a dotted path immutably, creating objects on the way. */
export function writePath<T extends Record<string, unknown>>(obj: T, path: string, value: unknown): T {
  const parts = path.split(".");
  const root: Record<string, unknown> = { ...obj };
  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = cur[parts[i]!];
    cur[parts[i]!] = next && typeof next === "object" && !Array.isArray(next) ? { ...(next as object) } : {};
    cur = cur[parts[i]!] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]!] = value;
  return root as T;
}
