// Issue taxonomy: plain-language labels, which profile features each issue maps to
// (brief 5.1), and which business types count as related.
import { BUSINESS_TYPES, ISSUE_CATEGORIES } from "./schemas";
import type { BusinessProfile, BusinessType, IssueCategory } from "./types";

/** Short plain-language labels for map chips and filters (English; translate at the UI layer). */
export const ISSUE_LABELS: Record<IssueCategory, string> = {
  parking: "Parking and parking signs",
  path_of_travel: "Walkways and paths",
  entrance_ramp: "Entrance steps and ramps",
  door_hardware: "Door hardware",
  door_width_threshold: "Door width and thresholds",
  restroom: "Restrooms",
  counter_height: "Counter height",
  dining_surfaces: "Tables and dining areas",
  signage: "Signage",
  fitting_room: "Fitting rooms",
  pool_spa: "Pools and spas",
  lodging_room: "Guest rooms",
  website: "Website accessibility",
  service_animal: "Service animals",
  other: "Other",
};

/** Plain-language labels for business types. */
export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  restaurant: "Restaurant",
  cafe_bakery: "Cafe or bakery",
  bar: "Bar",
  retail: "Retail store",
  grocery_market: "Grocery or market",
  salon_nail_spa: "Salon, nail or spa",
  medical_dental: "Medical or dental office",
  auto_service: "Auto service",
  hotel_motel: "Hotel or motel",
  gym_studio: "Gym or studio",
  professional_office: "Professional office",
  gas_station: "Gas station",
  other: "Other business",
};

type Facility = BusinessProfile["facility"];

/**
 * For each issue, the profile fact that makes it relevant (brief 5.1: parking lot -> parking;
 * customer restroom -> restroom; website -> website; outdoor seating -> dining_surfaces and
 * path_of_travel), extended to the other facility fields the profile collects.
 * Only an explicit "yes" counts: null or missing (owner didn't say) never matches.
 * `feature` is the plain phrase for the matching fact, usable in "you told us you have ...".
 */
export const ISSUE_FEATURE_MAP: Record<
  IssueCategory,
  { feature: string; has: (p: BusinessProfile) => boolean } | null
> = {
  parking: { feature: "a customer parking lot", has: (p) => p.facility.customer_parking?.has_lot === true },
  path_of_travel: { feature: "outdoor seating", has: (p) => p.facility.seating?.outdoor_seating === true },
  dining_surfaces: {
    feature: "customer seating",
    has: (p) => p.facility.seating?.outdoor_seating === true || (p.facility.seating?.indoor_seats ?? 0) > 0,
  },
  restroom: { feature: "a customer restroom", has: (p) => p.facility.customer_restroom === true },
  website: {
    feature: "a website",
    has: (p) => Boolean(p.online.website_url) || p.online.online_ordering === true || p.online.booking === true,
  },
  entrance_ramp: {
    feature: "steps or a ramp at the entrance",
    has: (p) => p.facility.entrance?.steps === true || p.facility.entrance?.ramp === true,
  },
  counter_height: {
    feature: "a sales or service counter",
    has: (p) => p.facility.sales_counter === true || p.facility.seating?.counter_service === true,
  },
  fitting_room: { feature: "fitting rooms", has: (p) => p.facility.fitting_rooms === true },
  pool_spa: { feature: "a pool or spa", has: (p) => p.facility.pool_or_spa === true },
  lodging_room: { feature: "guest rooms", has: (p) => (p.facility.lodging_rooms ?? 0) > 0 },
  // Every storefront has doors and signs, so these carry no profile-specific signal.
  door_hardware: null,
  door_width_threshold: null,
  signage: null,
  service_animal: null,
  other: null,
};

/** Issues the profile explicitly has a matching feature for. */
export function profileFeatureIssues(profile: BusinessProfile): Set<IssueCategory> {
  const out = new Set<IssueCategory>();
  for (const issue of ISSUE_CATEGORIES) {
    if (ISSUE_FEATURE_MAP[issue]?.has(profile)) out.add(issue);
  }
  return out;
}

/** The subset of `issues` (deduplicated, in order) that map to a feature the profile has. */
export function matchingIssues(profile: BusinessProfile, issues: readonly IssueCategory[]): IssueCategory[] {
  const have = profileFeatureIssues(profile);
  return [...new Set(issues)].filter((i) => have.has(i));
}

/** Related business types (symmetric). Same type is not "related"; see isRelatedType. */
const RELATED_PAIRS: [BusinessType, BusinessType][] = [
  ["restaurant", "cafe_bakery"],
  ["restaurant", "bar"],
  ["cafe_bakery", "bar"],
  ["retail", "grocery_market"],
  ["grocery_market", "gas_station"],
  ["auto_service", "gas_station"],
  ["salon_nail_spa", "gym_studio"],
  ["medical_dental", "professional_office"],
];

export const RELATED_BUSINESS_TYPES: Record<BusinessType, BusinessType[]> = Object.fromEntries(
  BUSINESS_TYPES.map((t) => [
    t,
    RELATED_PAIRS.flatMap(([a, b]) => (a === t ? [b] : b === t ? [a] : [])),
  ]),
) as Record<BusinessType, BusinessType[]>;

export function isRelatedType(a: BusinessType, b: BusinessType): boolean {
  return a !== b && RELATED_BUSINESS_TYPES[a].includes(b);
}
