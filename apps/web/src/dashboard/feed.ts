// Response shapes of the matching routes (apps/api/src/matching/schemas.ts), as the web app reads them.
import type { Applicability, BusinessType, IssueCategory, LawsuitRecord, RuleChange } from "@curbside/shared";

type Source = LawsuitRecord["sources"][number];

export type NearMe = {
  business_id: string;
  items: ({
    score: number;
    tier: "instant" | "weekly" | "none";
    matched_issues: IssueCategory[];
    distance_miles?: number;
    applicability?: Applicability;
    applicability_status: "ready" | "not_available" | "dashboard_only" | "failed" | "pending";
    /** The list applicability.checks[].source_index counts into (see ./checks.ts). */
    check_sources?: Source[];
  } & ({ kind: "lawsuit"; record: LawsuitRecord } | { kind: "rule"; record: RuleChange }))[];
  disclaimer: string;
};

export type ChecklistItem = {
  item_key: string;
  issue: IssueCategory;
  label: string;
  feature: string;
  rank: number;
  suits_count: number;
  suits_cite: { quote: string; lawsuit_id: string; business_name: string; city: string; filed_date?: string; source: Source }[];
  reference?: {
    issue: IssueCategory;
    language: string;
    rules: { ref: string; title: string; says: string; source: Source }[];
    how_to_check: { text: string; source: Source }[];
    cost?: { low: number; high: number; currency: "USD"; what: string; source: Source };
  };
  reference_status: "ok" | "none_found" | "not_configured" | "failed";
  checked: boolean;
  checked_at?: string;
};

export type Checklist = { business_id: string; similar_types: BusinessType[]; similar_suits: number; items: ChecklistItem[]; disclaimer: string };

export type MapFilter = {
  since: string;
  type?: BusinessType[];
  bbox?: [number, number, number, number];
  near?: { lat: number; lng: number; miles: number; exclude_approximate: true };
};
export type Stat = { count: number; filter: MapFilter };
export type Stats = {
  window: { since: string; until: string; days: number };
  oc_last_12_months: Stat;
  /** Absent when the API leaves it out (see apps/api/src/matching/stats.ts). */
  same_type?: Stat & { business_type: BusinessType };
  within_radius?: Stat & { miles: number };
};

/** GET /v1/programs?relevant=1 (Jerry's src/programs/types.ts HelpProgramSchema, plus notes). */
export type HelpProgram = {
  id: string;
  name: string;
  run_by: string;
  jurisdiction: "federal" | "california" | "city";
  city?: string;
  summary_plain: string;
  amount_text?: string;
  deadline?: string;
  sources: Source[];
  checked_at: string;
  /** Conditions to check yourself, each worded to follow "Check whether ". */
  notes?: string[];
};
