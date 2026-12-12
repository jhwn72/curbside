// Every fixed English phrase in the emails lives here, so a translation is one more
// object of the same shape. The personalized text (why_it_matters, checks) already
// arrives in the owner's language from the matching code.
import type { BusinessType, IssueCategory, RuleChange } from "@curbside/shared";

export const BUSINESS: Record<BusinessType, { one: string; many: string }> = {
  restaurant: { one: "a restaurant", many: "restaurants" },
  cafe_bakery: { one: "a cafe or bakery", many: "cafes and bakeries" },
  bar: { one: "a bar", many: "bars" },
  retail: { one: "a store", many: "stores" },
  grocery_market: { one: "a market", many: "markets" },
  salon_nail_spa: { one: "a salon or spa", many: "salons and spas" },
  medical_dental: { one: "a medical or dental office", many: "medical and dental offices" },
  auto_service: { one: "an auto shop", many: "auto shops" },
  hotel_motel: { one: "a hotel or motel", many: "hotels and motels" },
  gym_studio: { one: "a gym or studio", many: "gyms and studios" },
  professional_office: { one: "an office", many: "offices" },
  gas_station: { one: "a gas station", many: "gas stations" },
  other: { one: "a business", many: "businesses" },
};

export const ISSUE: Record<IssueCategory, string> = {
  parking: "parking",
  path_of_travel: "walkways",
  entrance_ramp: "entrance ramps",
  door_hardware: "door handles",
  door_width_threshold: "doorways",
  restroom: "restrooms",
  counter_height: "counter height",
  dining_surfaces: "tables and seating",
  signage: "signs",
  fitting_room: "fitting rooms",
  pool_spa: "pool or spa access",
  lodging_room: "guest rooms",
  website: "website access",
  service_animal: "service animals",
  other: "other access issues",
};

export const RULE_STATUS: Record<RuleChange["status"], string> = {
  proposed: "Proposed, not law yet",
  passed: "Passed",
  effective: "In effect",
  program_open: "Program open",
};

export const OUTCOME = {
  settled: "Settled",
  dismissed: "Dismissed",
  judgment: "Judgment entered",
  pending: "Still open",
} as const;
