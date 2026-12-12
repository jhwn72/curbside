// A program that can help a small business with accessibility. Every field comes from an official page.
import { z } from "zod";
import { SourceSchema } from "@curbside/shared";

/** Facts code can check against a BusinessProfile, present only when the page states them. */
export const EligibilitySchema = z.object({
  max_employees: z
    .object({
      limit: z.number().int().positive(),
      /** False when the page has another way in, or counts employees differently than the profile does. */
      only_test: z.boolean(),
      /** The page's full rule, worded to follow "Check whether ". */
      check: z.string(),
    })
    .optional(),
  /** true: for building owners only. false: for tenants only. */
  owns_building: z.boolean().optional(),
  /** Other conditions the profile can't answer, worded to follow "Check whether ". Those that rule people out come first. */
  other_checks: z.array(z.string()),
});

export const HelpProgramSchema = z.object({
  /** Stable across refreshes. */
  id: z.string().min(1),
  name: z.string().min(1),
  run_by: z.string().min(1),
  jurisdiction: z.enum(["federal", "california", "city"]),
  /** Set when jurisdiction is "city". */
  city: z.string().optional(),
  summary_plain: z.string().min(1),
  amount_text: z.string().optional(),
  /** YYYY-MM-DD, only when the page prints the full date. */
  deadline: z.iso.date().optional(),
  /** The page's own words when its deadline isn't one full date, such as a range. Never set with `deadline`. */
  deadline_text: z.string().optional(),
  /** True when no page says whether the program is still open. The summary says so too. */
  open_not_stated: z.literal(true).optional(),
  eligibility: EligibilitySchema,
  sources: z.array(SourceSchema).min(1),
  checked_at: z.iso.datetime(),
});
export type HelpProgram = z.infer<typeof HelpProgramSchema>;

/** One full page we read, numbered from 1 for Claude. */
export type Page = { title: string; url: string; publisher: string; content: string };
