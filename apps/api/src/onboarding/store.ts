// businesses rows for onboarding, plus suggestions. Plain SQL.
import { HTTPException } from "hono/http-exception";
import { BusinessProfileSchema, type BusinessProfile } from "@curbside/shared";
import { nowIso, parseJson, type DB } from "../db/index.js";
import type { AppContext } from "../context.js";
import type { FollowupField, Suggestion } from "./schema.js";

export type OnboardingState = {
  missing_fields?: FollowupField[];
  followup_question?: string;
  followup_answered_at?: string;
  /** Owner said they have no website (not part of BusinessProfile). */
  no_website?: boolean;
};

export type BusinessRow = {
  id: string;
  profile: BusinessProfile;
  ramble_text: string | null;
  email: string | null;
  email_confirmed_at: string | null;
  onboarding: OnboardingState;
};

export function loadBusiness(db: DB, id: string): BusinessRow {
  const row = db
    .prepare("SELECT id, profile, ramble_text, email, email_confirmed_at, onboarding FROM businesses WHERE id = ?")
    .get(id) as { id: string; profile: string; ramble_text: string | null; email: string | null; email_confirmed_at: string | null; onboarding: string } | undefined;
  if (!row) throw new HTTPException(404, { message: "profile_not_found" });
  return {
    ...row,
    profile: BusinessProfileSchema.parse(JSON.parse(row.profile)),
    onboarding: parseJson<OnboardingState>(row.onboarding, {}),
  };
}

export function insertBusiness(db: DB, p: BusinessProfile, ramble: string, state: OnboardingState): void {
  db.prepare(
    `INSERT INTO businesses (id, profile, ramble_text, business_type, city, lat, lng, owner_language, onboarding)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(p.id, JSON.stringify(p), ramble, p.business_type, p.city ?? null, p.lat ?? null, p.lng ?? null, p.owner_language, JSON.stringify(state));
}

export function saveProfile(db: DB, p: BusinessProfile, state?: OnboardingState, rambleAppend?: string): void {
  const valid = BusinessProfileSchema.parse(p);
  db.prepare(
    `UPDATE businesses SET profile = ?, business_type = ?, city = ?, lat = ?, lng = ?, owner_language = ?,
       onboarding = COALESCE(?, onboarding),
       ramble_text = CASE WHEN ? IS NULL THEN ramble_text ELSE COALESCE(ramble_text || char(10) || char(10), '') || ? END,
       updated_at = ? WHERE id = ?`,
  ).run(
    JSON.stringify(valid), valid.business_type, valid.city ?? null, valid.lat ?? null, valid.lng ?? null, valid.owner_language,
    state ? JSON.stringify(state) : null, rambleAppend ?? null, rambleAppend ?? null, nowIso(), valid.id,
  );
}

/**
 * Geocode the business address with the lib geocoder. Sends only the address
 * (street, city, zip), never the owner's name or email (brief 6.4). Clears
 * stale coordinates when the address is gone; a geocoder failure leaves the
 * profile without coordinates instead of failing the request.
 */
/**
 * Street, city, state and ZIP once each. A full address confirmed from the lookup
 * ("15041 Moran St, Westminster, CA 92683") already has them; repeating them makes the
 * geocoder find nothing.
 */
export function geocodeQuery(p: Pick<BusinessProfile, "address" | "city" | "zip">): string {
  const address = (p.address ?? "").trim();
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // The city counts as present only as its own comma part ("…, Westminster, CA"), not inside a street name ("Westminster Blvd").
  const hasCity = (city: string) => new RegExp(`,\\s*${esc(city.trim())}\\s*(,|$|\\s+(CA|California)\\b)`, "i").test(address);
  const parts = [address];
  if (p.city && !hasCity(p.city)) parts.push(p.city);
  const hasState = /(^|[\s,])(CA|California)($|[\s,])/i.test(address);
  const hasZip = /\b9\d{4}(-\d{4})?\b/.test(address);
  if (!hasState) parts.push(p.zip && !hasZip ? `CA ${p.zip}` : "CA");
  else if (p.zip && !hasZip) parts.push(p.zip);
  return parts.filter(Boolean).join(", ");
}

export async function geocodeProfile(ctx: AppContext, p: BusinessProfile): Promise<BusinessProfile> {
  const { lat: _lat, lng: _lng, ...rest } = p;
  if (!p.address) return rest;
  const query = geocodeQuery(p);
  try {
    const hit = await ctx.geocoder.geocode(query);
    return hit ? { ...rest, lat: hit.lat, lng: hit.lng } : rest;
  } catch (err) {
    console.warn(`[onboarding] geocoding failed: ${(err as Error).message}`);
    return rest;
  }
}

/** True when the address-related fields changed, so coordinates need refreshing. */
export function addressChanged(a: BusinessProfile, b: BusinessProfile): boolean {
  return a.address !== b.address || a.city !== b.city || a.zip !== b.zip;
}

type SuggestionRow = {
  id: string; field: Suggestion["field"]; value: string; candidate: string | null; sources: string; confidence: number; status: Suggestion["status"];
};

const toSuggestion = (r: SuggestionRow): Suggestion => ({
  id: r.id,
  field: r.field,
  value: r.value,
  ...(r.candidate ? { candidate: r.candidate } : {}),
  sources: JSON.parse(r.sources),
  confidence: r.confidence,
  status: r.status,
});

export function listSuggestions(db: DB, businessId: string): Suggestion[] {
  return (
    db
      .prepare("SELECT id, field, value, candidate, sources, confidence, status FROM onboarding_suggestions WHERE business_id = ? ORDER BY rowid")
      .all(businessId) as SuggestionRow[]
  ).map(toSuggestion);
}

export function getSuggestion(db: DB, businessId: string, id: string): Suggestion {
  const r = db
    .prepare("SELECT id, field, value, candidate, sources, confidence, status FROM onboarding_suggestions WHERE id = ? AND business_id = ?")
    .get(id, businessId) as SuggestionRow | undefined;
  if (!r) throw new HTTPException(404, { message: "suggestion_not_found" });
  return toSuggestion(r);
}
