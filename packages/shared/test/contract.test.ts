// The contract exactly as written in docs/BRIEF.md (copied from the original types.ts).
// If a schema drifts from these shapes, typecheck fails here.
import { describe, expectTypeOf, it } from "vitest";
import type * as S from "../src/types";

type BusinessProfile = {
  id: string;
  name?: string;
  business_type: BusinessType;
  business_type_detail?: string;         // "pho restaurant", "nail salon"
  address?: string; lat?: number; lng?: number; city?: string; zip?: string;
  years_open?: number;
  employees?: number;                    // matters for CA small-business rules
  owns_building?: boolean | null;        // tenants and landlords share liability
  facility: {
    customer_parking?: { has_lot: boolean; spaces?: number; shared_lot?: boolean } | null;
    entrance?: { steps?: boolean; ramp?: boolean; door_type?: string; notes?: string } | null;
    customer_restroom?: boolean | null;
    seating?: { indoor_seats?: number; outdoor_seating?: boolean; counter_service?: boolean } | null;
    sales_counter?: boolean | null;
    fitting_rooms?: boolean | null;
    pool_or_spa?: boolean | null;
    lodging_rooms?: number | null;
  };
  online: { website_url?: string; online_ordering?: boolean; booking?: boolean };
  languages: string[];                   // languages spoken with customers
  owner_language: string;                // BCP-47, drives alert language
  casp_inspected?: boolean | null;
  source_quotes: Record<string, string>; // field path -> phrase from the ramble
  confidence: Record<string, number>;    // field path -> 0..1
};

type BusinessType =
  | "restaurant" | "cafe_bakery" | "bar" | "retail" | "grocery_market"
  | "salon_nail_spa" | "medical_dental" | "auto_service" | "hotel_motel"
  | "gym_studio" | "professional_office" | "gas_station" | "other";

type LawsuitRecord = {
  id: string;                       // stable hash of court+case_number, else business+date+firm
  business_name: string;
  business_type: BusinessType;
  address?: string; city: string; zip?: string;
  lat?: number; lng?: number;
  location_precision: "address" | "street" | "city";
  filed_date?: string;              // ISO; required if from a docket
  court?: string; case_number?: string;
  plaintiff?: string;
  plaintiff_firm?: string;
  issues: IssueCategory[];
  issues_quoted: string[];          // exact phrases from the source
  laws_cited: string[];             // "ADA Title III", "Unruh Act", "CBC 11B-404"
  outcome?: { status: "settled" | "dismissed" | "judgment" | "pending"; amount?: string; source_index: number };
  sources: { title: string; url: string; publisher: string; published_at?: string }[];
  confidence: number;               // discard below 0.7
  first_seen: string; last_seen: string;
};

type IssueCategory =
  | "parking" | "path_of_travel" | "entrance_ramp" | "door_hardware" | "door_width_threshold"
  | "restroom" | "counter_height" | "dining_surfaces" | "signage" | "fitting_room"
  | "pool_spa" | "lodging_room" | "website" | "service_animal" | "other";

type RuleChange = {
  id: string;
  title: string;
  jurisdiction: "federal" | "california" | string;   // city name for local
  kind: "code_adoption" | "amendment" | "bill" | "guidance" | "program";
  status: "proposed" | "passed" | "effective" | "program_open";
  effective_date?: string;
  summary_plain: string;
  affects_business_types: BusinessType[] | "all";
  affects_features: IssueCategory[];
  sources: { title: string; url: string; publisher: string; published_at?: string }[];
  confidence: number;
};

type Applicability = {
  record_id: string;
  why_it_matters: string;           // must reference a specific profile fact
  checks: { text: string; rule_ref?: string; source_index: number }[];  // 1-3
  language: string;
};

/** What Jerry's email templates receive for one alert item. */
type AlertItem =
  | { kind: "lawsuit"; record: LawsuitRecord; score: number; applicability: Applicability }
  | { kind: "rule"; record: RuleChange; score: number; applicability: Applicability };

type AlertEmailInput = {
  kind: "first" | "instant" | "weekly";
  profile: BusinessProfile;
  items: AlertItem[];
  /** Honest note when the radius had to widen, e.g. "The closest was 6 miles away in Garden Grove." */
  radius_note?: string;
  unsubscribe_url: string;
  delete_url: string;
};

describe("shared contract", () => {
  it("inferred types equal the brief's hand-written types", () => {
    expectTypeOf<S.BusinessProfile>().toEqualTypeOf<BusinessProfile>();
    expectTypeOf<S.BusinessType>().toEqualTypeOf<BusinessType>();
    expectTypeOf<S.LawsuitRecord>().toEqualTypeOf<LawsuitRecord>();
    expectTypeOf<S.IssueCategory>().toEqualTypeOf<IssueCategory>();
    expectTypeOf<S.RuleChange>().toEqualTypeOf<RuleChange>();
    expectTypeOf<S.Applicability>().toEqualTypeOf<Applicability>();
    expectTypeOf<S.AlertItem>().toEqualTypeOf<AlertItem>();
    expectTypeOf<S.AlertEmailInput>().toEqualTypeOf<AlertEmailInput>();
  });
});
