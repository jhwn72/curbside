// Response schemas for the matching routes (validated with sendJson before sending).
import { z } from "zod";
import {
  ApplicabilitySchema,
  BusinessTypeSchema,
  IssueCategorySchema,
  LawsuitRecordSchema,
  RuleChangeSchema,
  SourceSchema,
} from "@curbside/shared";

const ApplicabilityStatus = z.enum(["ready", "not_available", "dashboard_only", "failed", "pending"]);
const Tier = z.enum(["instant", "weekly", "none"]);

const matchCommon = {
  score: z.number(),
  tier: Tier,
  matched_issues: z.array(IssueCategorySchema),
  distance_miles: z.number().optional(),
  applicability: ApplicabilitySchema.optional(),
  applicability_status: ApplicabilityStatus,
  /** With applicability only: the list its checks[].source_index counts into (sourcesFor). */
  check_sources: z.array(SourceSchema).optional(),
  alerted_at: z.string().optional(),
};

export const MatchItemSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("lawsuit"), record: LawsuitRecordSchema, ...matchCommon }),
  z.object({ kind: z.literal("rule"), record: RuleChangeSchema, ...matchCommon }),
]);

export const NearMeResponse = z.object({
  business_id: z.string(),
  items: z.array(MatchItemSchema),
  disclaimer: z.string(),
});

const MapFilter = z.object({
  since: z.iso.date(),
  type: z.array(BusinessTypeSchema).optional(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  near: z.object({ lat: z.number(), lng: z.number(), miles: z.number(), exclude_approximate: z.literal(true) }).optional(),
});
const Stat = z.object({ count: z.number().int().nonnegative(), filter: MapFilter });

export const StatsResponse = z.object({
  window: z.object({ since: z.iso.date(), until: z.iso.date(), days: z.number() }),
  oc_last_12_months: Stat,
  same_type: Stat.extend({ business_type: BusinessTypeSchema }).optional(),
  within_radius: Stat.extend({ miles: z.number() }).optional(),
});

const Reference = z.object({
  issue: IssueCategorySchema,
  language: z.string(),
  rules: z.array(z.object({ ref: z.string(), title: z.string(), says: z.string(), source: SourceSchema })),
  how_to_check: z.array(z.object({ text: z.string(), source: SourceSchema })),
  cost: z
    .object({ low: z.number(), high: z.number(), currency: z.literal("USD"), what: z.string(), source: SourceSchema })
    .optional(),
});

export const ChecklistResponse = z.object({
  business_id: z.string(),
  window: z.object({ since: z.iso.date(), days: z.number() }),
  similar_types: z.array(BusinessTypeSchema),
  similar_suits: z.number().int().nonnegative(),
  items: z.array(
    z.object({
      item_key: z.string(),
      issue: IssueCategorySchema,
      label: z.string(),
      feature: z.string(),
      rank: z.number().int().positive(),
      suits_count: z.number().int().nonnegative(),
      suits_cite: z.array(
        z.object({
          quote: z.string(),
          lawsuit_id: z.string(),
          business_name: z.string(),
          city: z.string(),
          filed_date: z.string().optional(),
          source: SourceSchema,
        }),
      ),
      reference: Reference.optional(),
      reference_status: z.enum(["ok", "none_found", "not_configured", "failed"]),
      checked: z.boolean(),
      checked_at: z.string().optional(),
    }),
  ),
  disclaimer: z.string(),
});

export const ChecklistPatch = z.object({ item_key: z.string().min(1), checked: z.boolean() });
export const ChecklistPatchResponse = z.object({
  item_key: z.string(),
  checked: z.boolean(),
  checked_at: z.string().optional(),
});
