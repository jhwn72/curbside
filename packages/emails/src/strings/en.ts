import { BRAND, NOT_LEGAL_ADVICE, type BusinessType, type IssueCategory } from "@curbside/shared";
import { capitalize, lister, type Strings, type SuitGroup } from "./types";

// The en-GB list style is "a, b and c", without the extra comma en-US adds.
const list = lister("en-GB");

const BUSINESS: Record<BusinessType, { one: string; many: string }> = {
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

const ISSUE: Record<IssueCategory, string> = {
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
const issues = (cited: IssueCategory[]) => list(cited.map((i) => ISSUE[i]));

const OUTCOME = { settled: "Settled", dismissed: "Dismissed", judgment: "Judgment entered", pending: "Still open" };

const suitSubject = ({ count, type, city = "Orange County", issues: shared }: SuitGroup) => {
  const over = shared.length ? issues(shared) : "accessibility";
  return count === 1
    ? `${capitalize(BUSINESS[type].one)} in ${city} was sued over ${over}`
    : `${count} ${BUSINESS[type].many} in ${city} were sued over ${over}`;
};

export const en: Strings = {
  dates: "en-US",
  ruleStatus: {
    proposed: "Proposed, not law yet",
    passed: "Passed",
    effective: "In effect",
    program_open: "Program open",
  },

  suitSubject,
  suitAndRuleSubject: (suits, rules) => `${suitSubject(suits)}, plus ${rules} rule ${rules === 1 ? "update" : "updates"}`,
  rulesSubject: (rules) => `${rules} accessibility rule updates for your business`,
  nothingSubject: "Nothing new matched your business",

  firstHeading: `Your first ${BRAND.name} alert`,
  firstIntro: "Thanks for telling us about your business. Here is what we found that matters to you, and what to check.",
  firstEmpty: "Thanks for telling us about your business. Nothing in our records closely matches it right now. We'll keep watching.",
  instantIntro: "This is new in our records and matches what you told us about your business.",
  weeklyHeading: "Your weekly summary",
  weeklyIntro: "Here is what's new for your business this week.",
  weeklyEmpty: "Nothing new matched your business this week. We'll keep watching.",
  weeklySuits: "Suits against businesses like yours",
  weeklyRules: "Rule updates",

  suitLabel: "Accessibility suit",
  suit: ({ type, city, miles, cityOnly, filed, issues: cited }) => {
    const where = miles ? `, about ${miles} miles from you,` : cityOnly ? " (exact address not in source)" : "";
    const when = filed ? ` ${filed.day ? "on" : "in"} ${filed.text}.` : ". The source doesn't give a filing date.";
    const what = cited.length ? ` The suit cites ${issues(cited)}.` : "";
    return `${capitalize(BUSINESS[type].one)} in ${city}${where} was sued over accessibility${when}${what}`;
  },
  outcome: (status, amount) => `Outcome: ${OUTCOME[status]}${amount ? `, ${amount}` : ""}.`,
  outcomeUnknown: "Outcome not reported.",
  effectiveDate: (date) => `Effective date: ${date}`,
  plannedDate: (date) => `Planned to take effect: ${date}`,
  sources: (count) => (count === 1 ? "Source: " : "Sources: "),
  appliesToYou: "How this applies to you",
  whatToCheck: "What to check",

  notLegalAdvice: NOT_LEGAL_ADVICE,
  whyYouGetThis: (name) => `You get these emails because you signed up for ${BRAND.name} alerts${name ? ` for ${name}` : ""}.`,
  unsubscribe: "Unsubscribe",
  deleteData: "Delete my profile and emails",
};
