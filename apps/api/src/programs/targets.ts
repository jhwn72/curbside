// Where to look for help programs: topics and official sites only. What each program offers is never
// written here; it is read from the page at refresh time.
import { OC_CITIES, publisherOf } from "../rules/sources.js";
import type { HelpProgram } from "./types.js";

export type Target = {
  /** Also the program's name and id for the one-program topics. */
  topic: string;
  jurisdiction: HelpProgram["jurisdiction"];
  city?: string;
  /** Pages we expect to exist. A wrong one is skipped, and the search still runs. */
  urls?: string[];
  query: string;
  domains: string[];
};

const IRS_OVERVIEW = "https://www.irs.gov/businesses/small-businesses-self-employed/tax-benefits-for-businesses-who-accommodate-people-with-disabilities";
const civilCode = (section: string) =>
  `https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=${section}`;

const FIXED: Target[] = [
  {
    topic: "Disabled Access Credit (IRS Form 8826)", jurisdiction: "federal", domains: ["irs.gov"],
    urls: ["https://www.irs.gov/forms-pubs/about-form-8826", IRS_OVERVIEW],
    query: "Form 8826 Disabled Access Credit eligible small business",
  },
  {
    topic: "Barrier removal tax deduction (IRC Section 190)", jurisdiction: "federal", domains: ["irs.gov"],
    urls: [IRS_OVERVIEW],
    query: "Section 190 deduction removing architectural barriers people with disabilities business",
  },
  {
    topic: "Certified Access Specialist (CASp) inspections", jurisdiction: "california", domains: ["dgs.ca.gov"],
    query: "Certified Access Specialist CASp program business owner hire inspection",
  },
  {
    topic: "How a CASp inspection affects damages in a lawsuit", jurisdiction: "california", domains: ["leginfo.legislature.ca.gov", "dgs.ca.gov"],
    urls: [civilCode("55.53"), civilCode("55.56")],
    query: "CASp inspection qualified defendant statutory damages construction-related accessibility claim Civil Code",
  },
  {
    topic: "California Commission on Disability Access (CCDA) resources", jurisdiction: "california", domains: ["dgs.ca.gov"],
    urls: ["https://www.dgs.ca.gov/CCDA"],
    query: "California Commission on Disability Access resources for businesses toolkit",
  },
];

/** One search per city, so every owner's city gets looked at. */
const CITIES: Target[] = Object.entries(OC_CITIES).map(([city, domains]) => ({
  topic: `${city} programs`, jurisdiction: "city", city, domains,
  query: `City of ${city} small business grant rebate program ADA accessibility improvements CASp inspection storefront`,
}));

export const TARGETS: Target[] = [...FIXED, ...CITIES];

/** The official publisher of a URL on one of the target's own sites, or undefined. */
export function officialPublisher(url: string, domains: string[]): string | undefined {
  if (!URL.canParse(url)) return undefined;
  const { hostname, protocol } = new URL(url);
  if (protocol !== "https:" && protocol !== "http:") return undefined;
  const on = (domain: string) => hostname === domain || hostname.endsWith(`.${domain}`);
  if (!domains.some(on)) return undefined;
  return publisherOf(url) ?? (on("irs.gov") ? "Internal Revenue Service" : undefined);
}
