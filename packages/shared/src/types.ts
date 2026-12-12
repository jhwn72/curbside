// Shared contract between the app (John) and emails/alerts (Jerry).
// Shapes come from docs/BRIEF.md sections 3.1, 4.1, 4.2 and 5.2. Change only in its own small PR.
// The types are inferred from the Zod schemas in ./schemas.ts so there is one source of truth;
// test/contract.test.ts checks they still equal the shapes written in the brief.
import type { z } from "zod";
import type {
  AlertEmailInputSchema,
  AlertItemSchema,
  ApplicabilitySchema,
  BusinessProfileSchema,
  BusinessTypeSchema,
  IssueCategorySchema,
  LawsuitRecordSchema,
  RuleChangeSchema,
} from "./schemas";

export type BusinessProfile = z.infer<typeof BusinessProfileSchema>;
export type BusinessType = z.infer<typeof BusinessTypeSchema>;
export type LawsuitRecord = z.infer<typeof LawsuitRecordSchema>;
export type IssueCategory = z.infer<typeof IssueCategorySchema>;
export type RuleChange = z.infer<typeof RuleChangeSchema>;
export type Applicability = z.infer<typeof ApplicabilitySchema>;

/** What Jerry's email templates receive for one alert item. */
export type AlertItem = z.infer<typeof AlertItemSchema>;

export type AlertEmailInput = z.infer<typeof AlertEmailInputSchema>;

export const NOT_LEGAL_ADVICE =
  "Curbside shares public information, not legal advice. For a formal inspection, look for a Certified Access Specialist (CASp).";
