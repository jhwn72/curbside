// Zod schemas for the shared contract. These are the single source of truth:
// the TypeScript types in ./types.ts are inferred from them.
// Shapes follow docs/BRIEF.md sections 3.1, 4.1, 4.2 and 5.2 field for field.
import { z } from "zod";

/** Records below this confidence are discarded (brief 4.1). */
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

const unitInterval = z.number().min(0).max(1);
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

export const SourceSchema = z.object({
  title: z.string(),
  url: z.url(),
  publisher: z.string(),
  published_at: z.string().optional(),
});

export const BusinessProfileSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  business_type: BusinessTypeSchema,
  business_type_detail: z.string().optional(),
  address: z.string().optional(),
  lat: latitude.optional(),
  lng: longitude.optional(),
  city: z.string().optional(),
  zip: z.string().optional(),
  years_open: z.number().nonnegative().optional(),
  employees: z.number().int().nonnegative().optional(),
  owns_building: z.boolean().nullish(),
  facility: z.object({
    customer_parking: z
      .object({
        has_lot: z.boolean(),
        spaces: z.number().int().nonnegative().optional(),
        shared_lot: z.boolean().optional(),
      })
      .nullish(),
    entrance: z
      .object({
        steps: z.boolean().optional(),
        ramp: z.boolean().optional(),
        door_type: z.string().optional(),
        notes: z.string().optional(),
      })
      .nullish(),
    customer_restroom: z.boolean().nullish(),
    seating: z
      .object({
        indoor_seats: z.number().int().nonnegative().optional(),
        outdoor_seating: z.boolean().optional(),
        counter_service: z.boolean().optional(),
      })
      .nullish(),
    sales_counter: z.boolean().nullish(),
    fitting_rooms: z.boolean().nullish(),
    pool_or_spa: z.boolean().nullish(),
    lodging_rooms: z.number().int().nonnegative().nullish(),
  }),
  online: z.object({
    website_url: z.string().optional(),
    online_ordering: z.boolean().optional(),
    booking: z.boolean().optional(),
  }),
  languages: z.array(z.string()),
  owner_language: z.string().min(1),
  casp_inspected: z.boolean().nullish(),
  source_quotes: z.record(z.string(), z.string()),
  confidence: z.record(z.string(), unitInterval),
});

export const LawsuitRecordSchema = z.object({
  id: z.string(),
  business_name: z.string().min(1),
  business_type: BusinessTypeSchema,
  address: z.string().optional(),
  city: z.string().min(1),
  zip: z.string().optional(),
  lat: latitude.optional(),
  lng: longitude.optional(),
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
  // "A record needs at least a business name, a city and one source URL." (brief 4.1)
  sources: z.array(SourceSchema).min(1),
  confidence: unitInterval,
  first_seen: z.string(),
  last_seen: z.string(),
});

export const RuleChangeSchema = z.object({
  id: z.string(),
  title: z.string(),
  // "federal" | "california" | a city name for local rules
  jurisdiction: z.string().min(1),
  kind: z.enum(["code_adoption", "amendment", "bill", "guidance", "program"]),
  status: z.enum(["proposed", "passed", "effective", "program_open"]),
  effective_date: z.string().optional(),
  summary_plain: z.string(),
  affects_business_types: z.union([z.array(BusinessTypeSchema), z.literal("all")]),
  affects_features: z.array(IssueCategorySchema),
  sources: z.array(SourceSchema).min(1),
  confidence: unitInterval,
});

export const ApplicabilitySchema = z.object({
  record_id: z.string(),
  why_it_matters: z.string().min(1),
  checks: z
    .array(
      z.object({
        text: z.string().min(1),
        rule_ref: z.string().optional(),
        source_index: z.number().int().nonnegative(),
      }),
    )
    .min(1)
    .max(3),
  language: z.string().min(1),
});

export const AlertItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("lawsuit"),
    record: LawsuitRecordSchema,
    score: z.number(),
    applicability: ApplicabilitySchema,
  }),
  z.object({
    kind: z.literal("rule"),
    record: RuleChangeSchema,
    score: z.number(),
    applicability: ApplicabilitySchema,
  }),
]);

export const AlertEmailInputSchema = z.object({
  kind: z.enum(["first", "instant", "weekly"]),
  profile: BusinessProfileSchema,
  items: z.array(AlertItemSchema),
  /** Honest note when the radius had to widen, e.g. "The closest was 6 miles away in Garden Grove." */
  radius_note: z.string().optional(),
  unsubscribe_url: z.string(),
  delete_url: z.string(),
});
