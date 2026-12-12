// Orange County places a lawsuit record may be pinned to: the 34 incorporated cities plus
// unincorporated communities and well-known neighborhoods that appear as mailing cities.
export const OC_CITIES = [
  "Aliso Viejo", "Anaheim", "Brea", "Buena Park", "Costa Mesa", "Cypress", "Dana Point",
  "Fountain Valley", "Fullerton", "Garden Grove", "Huntington Beach", "Irvine", "La Habra",
  "La Palma", "Laguna Beach", "Laguna Hills", "Laguna Niguel", "Laguna Woods", "Lake Forest",
  "Los Alamitos", "Mission Viejo", "Newport Beach", "Orange", "Placentia",
  "Rancho Santa Margarita", "San Clemente", "San Juan Capistrano", "Santa Ana", "Seal Beach",
  "Stanton", "Tustin", "Villa Park", "Westminster", "Yorba Linda",
] as const;

/** Unincorporated places and neighborhoods used as mailing cities, mapped to how we store them. */
const OC_PLACES: Record<string, string> = {
  "midway city": "Midway City",
  "rossmoor": "Rossmoor",
  "ladera ranch": "Ladera Ranch",
  "coto de caza": "Coto de Caza",
  "trabuco canyon": "Trabuco Canyon",
  "silverado": "Silverado",
  "rancho mission viejo": "Rancho Mission Viejo",
  "north tustin": "North Tustin",
  "las flores": "Las Flores",
  "sunset beach": "Sunset Beach",
  "corona del mar": "Corona del Mar",
  "balboa island": "Newport Beach",
  "capistrano beach": "Dana Point",
  "foothill ranch": "Lake Forest",
  "el toro": "Lake Forest",
  "portola hills": "Lake Forest",
  "little saigon": "Westminster",
};

const BY_KEY = new Map<string, string>([
  ...OC_CITIES.map((c) => [c.toLowerCase(), c] as [string, string]),
  ...Object.entries(OC_PLACES),
]);

/**
 * Returns the canonical OC place name, or null if the city is not in Orange County.
 * Accepts "Santa Ana, CA", "SANTA ANA", "City of Orange". Never guesses from partial matches.
 */
export function normalizeOcCity(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.toLowerCase().trim();
  s = s.replace(/\s*,?\s*(ca|calif\.?|california)(\s+\d{5}(-\d{4})?)?$/i, "");
  s = s.replace(/^city of\s+/, "").replace(/\s+/g, " ").trim();
  return BY_KEY.get(s) ?? null;
}

/** OC ZIP codes all fall in 90620-90630, 90680, 90720-90743, 92602-92899 ranges; used as a sanity check only. */
export function isOcZip(zip: string | null | undefined): boolean {
  if (!zip) return false;
  const n = Number(zip.slice(0, 5));
  if (!Number.isInteger(n)) return false;
  return (n >= 90620 && n <= 90633) || n === 90680 || (n >= 90720 && n <= 90743) || (n >= 92602 && n <= 92899);
}

/** CACD Southern Division (Santa Ana) handles Orange County; its civil docket numbers start "8:". */
export const CACD_SOUTHERN_PREFIX = "8:";
