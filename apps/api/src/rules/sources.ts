// Where the radar looks. Official sites only, so every link an owner sees is a primary source.

/** City name -> its official website domains (some cities are moving to .gov). */
export const OC_CITIES: Record<string, string[]> = {
  "Aliso Viejo": ["avcity.org", "alisoviejo.gov"],
  Anaheim: ["anaheim.net"],
  Brea: ["cityofbrea.gov"],
  "Buena Park": ["buenapark.com"],
  "Costa Mesa": ["costamesaca.gov"],
  Cypress: ["cypressca.org"],
  "Dana Point": ["danapoint.org"],
  "Fountain Valley": ["fountainvalley.gov"],
  Fullerton: ["cityoffullerton.com"],
  "Garden Grove": ["ggcity.org"],
  "Huntington Beach": ["huntingtonbeachca.gov"],
  Irvine: ["cityofirvine.org", "cityofirvine.gov"],
  "La Habra": ["lahabraca.gov"],
  "La Palma": ["lapalmaca.gov", "cityoflapalma.org"],
  "Laguna Beach": ["lagunabeachcity.net"],
  "Laguna Hills": ["lagunahillsca.gov"],
  "Laguna Niguel": ["cityoflagunaniguel.org"],
  "Laguna Woods": ["cityoflagunawoods.org"],
  "Lake Forest": ["lakeforestca.gov"],
  "Los Alamitos": ["cityoflosalamitos.org"],
  "Mission Viejo": ["missionviejo.gov", "cityofmissionviejo.org"],
  "Newport Beach": ["newportbeachca.gov"],
  Orange: ["cityoforange.org"],
  Placentia: ["placentia.org"],
  "Rancho Santa Margarita": ["cityofrsm.org"],
  "San Clemente": ["sanclemente.gov", "san-clemente.org"],
  "San Juan Capistrano": ["sanjuancapistrano.org"],
  "Santa Ana": ["santa-ana.org", "santa-ana.gov"],
  "Seal Beach": ["sealbeachca.gov"],
  Stanton: ["stantonca.gov"],
  Tustin: ["tustinca.org"],
  "Villa Park": ["villapark.org"],
  Westminster: ["westminster-ca.gov"],
  "Yorba Linda": ["yorbalindaca.gov"],
};

const AGENCIES: Record<string, string> = {
  "dgs.ca.gov": "California Department of General Services",
  "leginfo.legislature.ca.gov": "California Legislative Information",
  "ada.gov": "U.S. Department of Justice, ADA.gov",
  "justice.gov": "U.S. Department of Justice",
  "federalregister.gov": "Federal Register",
  "govinfo.gov": "U.S. Government Publishing Office",
};

const PUBLISHERS = new Map([
  ...Object.entries(AGENCIES),
  ...Object.entries(OC_CITIES).flatMap(([city, domains]) => domains.map((d) => [d, `City of ${city}`] as const)),
]);

/** The official publisher of a URL, or undefined when it isn't one of our sources. */
export function publisherOf(url: string): string | undefined {
  if (!URL.canParse(url)) return undefined;
  const { hostname, protocol } = new URL(url);
  if (protocol !== "https:" && protocol !== "http:") return undefined;
  const labels = hostname.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    const publisher = PUBLISHERS.get(labels.slice(i).join("."));
    if (publisher) return publisher;
  }
  return undefined;
}

export type Search = { topic: string; query: string; domains: string[] };

/** One search per topic. Queries name subjects, never specific rules, so nothing is assumed in advance. */
export function searches(now: Date): Search[] {
  const year = now.getUTCFullYear();
  const years = `${year - 1} ${year} ${year + 1}`;
  const cities = Object.values(OC_CITIES).flat();
  return [
    { topic: "Building code", query: `California Building Code Chapter 11B accessibility changes adopted effective date ${years}`, domains: ["dgs.ca.gov"] },
    { topic: "State architect", query: `Division of the State Architect access compliance new regulations amendments public accommodations ${years}`, domains: ["dgs.ca.gov"] },
    { topic: "State access commission", query: `California Commission on Disability Access legislation update construction-related accessibility claims CASp ${years}`, domains: ["dgs.ca.gov"] },
    { topic: "State bills", query: `bill construction-related accessibility claims small business statutory damages Civil Code 55.56 website accessibility ${years}`, domains: ["leginfo.legislature.ca.gov"] },
    { topic: "Federal rules", query: `ADA Title III public accommodations rule or guidance businesses ${years}`, domains: ["ada.gov", "justice.gov", "federalregister.gov", "govinfo.gov"] },
    { topic: "City codes", query: `city adopts California Building Code ordinance accessibility disabled access ${years}`, domains: cities },
    { topic: "City programs", query: `small business grant ADA accessibility improvements CASp inspection storefront program ${years}`, domains: cities },
  ];
}
