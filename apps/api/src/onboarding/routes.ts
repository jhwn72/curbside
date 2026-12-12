// Onboarding and owner auth (brief 3.1, 6.3, 6.4). Wire format: ./README.md.
//
//   POST  /v1/onboard/extract              NDJSON stream: start, partial..., final | error
//                                          (final carries session_token; no cookie is set here)
//   POST  /v1/auth/session {session_token} sets the session cookie once the profile exists
//   POST  /v1/onboard/followup             the one follow-up answer → updated profile
//   POST  /v1/onboard/lookup               "Is this you?" suggestions (Tavily Entity method)
//   POST  /v1/onboard/confirm-suggestion   owner accepts or rejects one suggestion
//   GET   /v1/profile                      the signed-in owner's profile
//   PATCH /v1/profile                      owner corrections
//   POST  /v1/auth/magic-link              email a single-use sign-in link
//   GET   /v1/auth/verify?token=           confirm email, start a session
import crypto from "node:crypto";
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { stream } from "hono/streaming";
import { z } from "zod";
import { ClaudeRefusalError, StructuredOutputError } from "../lib/claude.js";
import { FixtureMissingError, MissingKeyError } from "../lib/provider.js";
import { sendJson, validate } from "../lib/http.js";
import { DAY, HOUR, limit, MINUTE, SpendCeilingError, tooMany } from "../lib/limits.js";
import { nowIso } from "../db/index.js";
import { defineModule, type AppEnv } from "../modules.js";
import { missingFields, runExtraction } from "./extract.js";
import { extractFollowup, mergeAnswer } from "./followup.js";
import { lookupApplies, runLookup, savedLookup } from "./lookup.js";
import { sendMagicLink } from "./mailer.js";
import { tokenSnapshot } from "./snapshot.js";
import {
  ConfirmSuggestionRequest,
  ExtractEvent,
  ExtractRequest,
  FollowupRequest,
  LookupResponse,
  MagicLinkRequest,
  ProfileResponse,
  SuggestionSchema,
  toBusinessProfile,
  writePath,
  type FollowupField,
} from "./schema.js";
import { MAGIC_LINK_HOURS, requireProfile, sessionToken as signSession, setSession, sign, verify } from "./session.js";
import {
  addressChanged,
  geocodeProfile,
  getSuggestion,
  insertBusiness,
  listSuggestions,
  loadBusiness,
  saveProfile,
} from "./store.js";
import { BusinessProfileSchema, type BusinessProfile } from "@curbside/shared";

const ProfileOut = z.object({ profile: BusinessProfileSchema, missing_fields: z.array(z.string()) });

/** Calm error codes for the stream, matching lib/http.ts errorResponse. */
function streamError(err: unknown): z.infer<typeof ExtractEvent> {
  const e = (error: string, message: string) => ({ type: "error" as const, error, message });
  if (err instanceof SpendCeilingError) return e("daily_limit", err.message);
  if (err instanceof MissingKeyError) return e("provider_not_configured", err.message);
  if (err instanceof FixtureMissingError) return e("fixture_missing", err.message);
  if (err instanceof StructuredOutputError) return e("model_output_invalid", "We couldn't read that clearly. Please try again.");
  if (err instanceof ClaudeRefusalError) return e("model_declined", err.message);
  console.error(err);
  return e("internal_error", "Something went wrong. Please try again.");
}

function profileView(c: Context<AppEnv>, id: string) {
  const { db } = c.get("ctx");
  const row = loadBusiness(db, id);
  return {
    profile: row.profile,
    missing_fields: missingFields(row.profile as unknown as Record<string, unknown>, row.onboarding.no_website ? false : null),
    email: row.email,
    email_confirmed: Boolean(row.email_confirmed_at),
    ramble_text: row.ramble_text,
    suggestions: listSuggestions(db, id),
  };
}

// Limits on endpoints that call Claude or Tavily, or send email (src/lib/limits.ts). In memory per
// process; the daily paid-call ceiling (CURBSIDE_DAILY_PAID_CALLS) is shared through the database.
const LIMITS = {
  extract: limit("extract", { ip: [{ limit: 5, ms: 10 * MINUTE }, { limit: 20, ms: DAY }], paid: true }),
  followup: limit("followup", { ip: [{ limit: 20, ms: HOUR }], session: [{ limit: 3, ms: HOUR }], paid: true }),
  lookup: limit("lookup", { ip: [{ limit: 10, ms: HOUR }], session: [{ limit: 5, ms: DAY }], paid: true }),
  // Geocoding only (free Nominatim by default), but still a per-request outbound call.
  geocode: limit("geocode", { ip: [{ limit: 60, ms: HOUR }], session: [{ limit: 30, ms: HOUR }] }),
  magicLink: limit("magic-link", { ip: [{ limit: 10, ms: HOUR }, { limit: 30, ms: DAY }], session: [{ limit: 3, ms: HOUR }, { limit: 6, ms: DAY }] }),
};
/** Links to one address, whoever asks. */
const PER_ADDRESS = [{ limit: 3, ms: HOUR }, { limit: 6, ms: DAY }];

/** One lookup at a time per profile: a second request waits for the first instead of paying again. */
const lookupsInFlight = new Map<string, Promise<z.infer<typeof LookupResponse>>>();

const router = new Hono<AppEnv>()
  .post("/v1/onboard/extract", LIMITS.extract, validate("json", ExtractRequest), (c) => {
    const ctx = c.get("ctx");
    const { text, language } = c.req.valid("json");
    const id = crypto.randomUUID();
    // The stream's headers go out before extraction finishes, so no cookie is set here: a failed
    // extraction must not replace a returning owner's session. The token only travels in the
    // final event (after the profile is saved); the web app trades it for the cookie with
    // POST /v1/auth/session.
    const sessionToken = signSession(ctx.env, id);
    c.header("Content-Type", "application/x-ndjson; charset=UTF-8");
    c.header("Cache-Control", "no-cache");
    c.header("X-Accel-Buffering", "no");

    return stream(c, async (s) => {
      const send = (ev: z.input<typeof ExtractEvent>) => s.write(`${JSON.stringify(ExtractEvent.parse(ev))}\n`);
      try {
        await send({ type: "start", profile_id: id });
        // Writes are queued so partials keep their order while Claude streams.
        let chain = Promise.resolve();
        const outcome = await runExtraction(ctx, text, language, (partial) => {
          chain = chain.then(async () => { await send({ type: "partial", profile: partial }); }).catch(() => {});
        });
        await chain;

        let profile = toBusinessProfile(id, outcome.shaped);
        profile = await geocodeProfile(ctx, profile);
        const noWebsite = outcome.extraction.online.has_website === false;
        insertBusiness(ctx.db, profile, text, {
          missing_fields: outcome.missing,
          followup_question: outcome.followupQuestion,
          no_website: noWebsite,
        });
        await send({
          type: "final",
          profile,
          missing_fields: outcome.missing,
          ...(outcome.followupQuestion ? { followup_question: outcome.followupQuestion } : {}),
          lookup_available: lookupApplies(profile, noWebsite),
          session_token: sessionToken,
        });
      } catch (err) {
        await send(streamError(err));
      }
    });
  })

  .post("/v1/onboard/followup", LIMITS.followup, validate("json", FollowupRequest), async (c) => {
    const ctx = c.get("ctx");
    const { profile_id, text } = c.req.valid("json");
    requireProfile(c, profile_id);
    const row = loadBusiness(ctx.db, profile_id);
    if (row.onboarding.followup_answered_at) {
      return c.json({ error: "followup_already_answered", message: "Edit fields on the profile card instead." }, 409);
    }
    const outcome = await extractFollowup(ctx, row.profile, row.onboarding.followup_question, text);
    let profile = mergeAnswer(row.profile, outcome.shaped);
    if (addressChanged(row.profile, profile)) profile = await geocodeProfile(ctx, profile);
    const noWebsite = row.onboarding.no_website || outcome.extraction.online.has_website === false;
    const missing = missingFields(profile as unknown as Record<string, unknown>, noWebsite ? false : null);
    saveProfile(
      ctx.db,
      profile,
      { ...row.onboarding, no_website: noWebsite, missing_fields: missing, followup_answered_at: nowIso() },
      text,
    );
    // Never a second question: whatever is still missing stays "Not sure".
    return sendJson(c, ProfileOut, { profile, missing_fields: missing });
  })

  .post("/v1/onboard/lookup", LIMITS.lookup, validate("json", z.object({ profile_id: z.string() })), async (c) => {
    const ctx = c.get("ctx");
    const { profile_id } = c.req.valid("json");
    requireProfile(c, profile_id);
    const saved = savedLookup(ctx.db, profile_id);
    if (saved) return sendJson(c, LookupResponse, saved);
    const row = loadBusiness(ctx.db, profile_id);
    if (!lookupApplies(row.profile, row.onboarding.no_website)) {
      return sendJson(c, LookupResponse, { status: "not_needed", suggestions: [], candidates: [] });
    }
    let running = lookupsInFlight.get(profile_id);
    if (!running) {
      running = runLookup(ctx, profile_id, row.profile, row.onboarding.no_website).finally(() => lookupsInFlight.delete(profile_id));
      lookupsInFlight.set(profile_id, running);
    }
    return sendJson(c, LookupResponse, await running);
  })

  .post("/v1/onboard/confirm-suggestion", LIMITS.geocode, validate("json", ConfirmSuggestionRequest), async (c) => {
    const ctx = c.get("ctx");
    const { profile_id, suggestion_id, accept } = c.req.valid("json");
    requireProfile(c, profile_id);
    const row = loadBusiness(ctx.db, profile_id);
    const sug = getSuggestion(ctx.db, profile_id, suggestion_id);
    if (sug.status !== "pending") return c.json({ error: "suggestion_already_decided", status: sug.status }, 409);

    let profile = row.profile;
    if (accept) {
      let shaped = writePath(profile as unknown as Record<string, unknown>, sug.field, sug.value);
      if (sug.field === "address") {
        const zip = sug.value.match(/\b(9\d{4})(?:-\d{4})?\b/)?.[1];
        if (zip && !profile.zip) shaped = writePath(shaped, "zip", zip);
      }
      // Owner confirmed it: full confidence, and no ramble quote (it came from the lookup).
      const quotes = { ...profile.source_quotes };
      delete quotes[sug.field];
      profile = toBusinessProfile(profile.id, { ...shaped, source_quotes: quotes, confidence: { ...profile.confidence, [sug.field]: 1 } });
      if (addressChanged(row.profile, profile)) profile = await geocodeProfile(ctx, profile);
    }
    const missing = missingFields(profile as unknown as Record<string, unknown>, row.onboarding.no_website ? false : null);
    ctx.db.transaction(() => {
      const now = nowIso();
      ctx.db.prepare("UPDATE onboarding_suggestions SET status = ?, decided_at = ? WHERE id = ?").run(accept ? "confirmed" : "rejected", now, sug.id);
      if (accept) {
        // One value per field: the other pending options for it are set aside.
        ctx.db
          .prepare("UPDATE onboarding_suggestions SET status = 'rejected', decided_at = ? WHERE business_id = ? AND field = ? AND status = 'pending'")
          .run(now, profile_id, sug.field);
        saveProfile(ctx.db, profile, { ...row.onboarding, missing_fields: missing });
      }
    })();
    return sendJson(c, z.object({ profile: BusinessProfileSchema, suggestion: SuggestionSchema, missing_fields: z.array(z.string()) }), {
      profile,
      suggestion: getSuggestion(ctx.db, profile_id, sug.id),
      missing_fields: missing,
    });
  })

  .get("/v1/profile", (c) => {
    const id = requireProfile(c);
    return sendJson(c, ProfileResponse, profileView(c, id));
  })

  .patch("/v1/profile", LIMITS.geocode, validate("json", z.record(z.string(), z.unknown())), async (c) => {
    const ctx = c.get("ctx");
    const id = requireProfile(c);
    const row = loadBusiness(ctx.db, id);
    const patch = c.req.valid("json");
    const { profile, edited } = applyPatch(row.profile, patch);
    let next = profile;
    if (addressChanged(row.profile, next)) next = await geocodeProfile(ctx, next);
    const noWebsite = row.onboarding.no_website && !edited.includes("online.website_url");
    saveProfile(ctx.db, next, {
      ...row.onboarding,
      no_website: noWebsite,
      missing_fields: missingFields(next as unknown as Record<string, unknown>, noWebsite ? false : null) as FollowupField[],
    });
    return sendJson(c, ProfileResponse, profileView(c, id));
  })

  .post("/v1/auth/magic-link", LIMITS.magicLink, validate("json", MagicLinkRequest), async (c) => {
    const ctx = c.get("ctx");
    const body = c.req.valid("json");
    const email = body.email.trim().toLowerCase();
    const perAddress = ctx.limiter.take(`magic-link|address|${email}`, PER_ADDRESS);
    if (!perAddress.ok) {
      // Signed out, the answer never reveals whether the address is registered.
      if (!body.profile_id) return c.json({ status: "sent_if_registered" }, 202);
      return tooMany(c, perAddress.retryAfterSec);
    }

    let businessId: string;
    if (body.profile_id) {
      businessId = requireProfile(c, body.profile_id);
      const prefs: string[] = [];
      const vals: number[] = [];
      if (body.alert_instant !== undefined) (prefs.push("alert_instant = ?"), vals.push(body.alert_instant ? 1 : 0));
      if (body.alert_weekly !== undefined) (prefs.push("alert_weekly = ?"), vals.push(body.alert_weekly ? 1 : 0));
      if (prefs.length) ctx.db.prepare(`UPDATE businesses SET ${prefs.join(", ")} WHERE id = ?`).run(...vals, businessId);
    } else {
      // Sign-in again later: only for an email that was already confirmed. Same answer either way.
      // An address is on one profile at most (verify never moves it), so sign-in can't be redirected.
      const found = ctx.db.prepare("SELECT id FROM businesses WHERE email = ? AND email_confirmed_at IS NOT NULL").get(email) as
        | { id: string }
        | undefined;
      if (!found) return c.json({ status: "sent_if_registered" }, 202);
      businessId = found.id;
    }

    const jti = crypto.randomUUID();
    const exp = Date.now() + MAGIC_LINK_HOURS * 3_600_000;
    ctx.db
      .prepare("INSERT INTO magic_links (id, business_id, email, expires_at) VALUES (?, ?, ?, ?)")
      .run(jti, businessId, email, new Date(exp).toISOString());
    const snap = tokenSnapshot(ctx, businessId);
    const token = sign(ctx.env, { k: "m", pid: businessId, jti, exp, email, ...(snap ? { snap } : {}) });
    const link = `${ctx.env.PUBLIC_WEB_URL.replace(/\/$/, "")}/v1/auth/verify?token=${encodeURIComponent(token)}`;
    const lang = loadBusiness(ctx.db, businessId).profile.owner_language;
    const mail = await sendMagicLink(ctx, { businessId, to: email, link, lang });

    if (!body.profile_id) return c.json({ status: "sent_if_registered" }, 202);
    return c.json(
      {
        status: mail.status, // sent | outbox | failed
        // Only with CURBSIDE_DEV_LINKS=1 (never on by default, ignored in production): a link in the
        // response skips the inbox, so whoever holds the session could confirm any address.
        ...(mail.status === "outbox" && ctx.env.CURBSIDE_DEV_LINKS === "1" && ctx.env.NODE_ENV !== "production" ? { dev_link: link } : {}),
      },
      202,
    );
  })

  .post("/v1/auth/session", validate("json", z.object({ session_token: z.string().min(10) })), (c) => {
    const ctx = c.get("ctx");
    const p = verify(ctx.env, c.req.valid("json").session_token, "s");
    if (!p) return c.json({ error: "session_invalid" }, 401);
    loadBusiness(ctx.db, p.pid); // 404 unless the extraction that issued it saved the profile
    setSession(c, p.pid);
    return c.body(null, 204);
  })

  .get("/v1/auth/verify", validate("query", z.object({ token: z.string().min(10) })), (c) => {
    const ctx = c.get("ctx");
    const wantsHtml = (c.req.header("accept") ?? "").includes("text/html");
    const web = ctx.env.PUBLIC_WEB_URL.replace(/\/$/, "");
    const fail = (why: "expired" | "in_use" = "expired") =>
      wantsHtml
        ? c.redirect(`${web}/#/?link=${why}`, 302)
        : why === "in_use"
          ? c.json({ error: "email_in_use" }, 409)
          : c.json({ error: "link_invalid_or_used" }, 400);

    const p = verify(ctx.env, c.req.valid("query").token, "m");
    if (!p?.jti) return fail();
    const now = nowIso();
    const used = ctx.db.transaction(() => {
      const row = ctx.db.prepare("SELECT business_id, email, expires_at, used_at FROM magic_links WHERE id = ?").get(p.jti) as
        | { business_id: string; email: string; expires_at: string; used_at: string | null }
        | undefined;
      let link: { business_id: string; email: string };
      if (row) {
        if (row.used_at || row.expires_at <= now || row.business_id !== p.pid) return null;
        link = row;
        ctx.db.prepare("UPDATE magic_links SET used_at = ? WHERE id = ?").run(now, p.jti);
      } else {
        // Requested on another server copy (serverless): the signed token carries the address.
        // Single use is then per copy: this records the use here, so the same copy refuses it again.
        if (!p.email || !ctx.db.prepare("SELECT 1 FROM businesses WHERE id = ?").get(p.pid)) return null;
        link = { business_id: p.pid, email: p.email };
        ctx.db
          .prepare("INSERT INTO magic_links (id, business_id, email, expires_at, used_at) VALUES (?, ?, ?, ?, ?)")
          .run(p.jti, p.pid, p.email, new Date(p.exp).toISOString(), now);
      }
      // An address belongs to one profile and is never moved off it here: clicking a link someone
      // else requested must not take the address (and its sign-in) away from the profile that has it.
      const taken = ctx.db.prepare("SELECT 1 FROM businesses WHERE email = ? AND id <> ?").get(link.email, link.business_id);
      if (taken) return "in_use" as const;
      ctx.db
        .prepare("UPDATE businesses SET email = ?, email_confirmed_at = COALESCE(email_confirmed_at, ?), updated_at = ? WHERE id = ?")
        .run(link.email, now, now, link.business_id);
      return link;
    })();
    if (!used) return fail();
    if (used === "in_use") return fail("in_use");

    const token = setSession(c, used.business_id);
    // `confirmed=1` tells the web app this is the first arrival: fly to the business, then the first alert.
    if (wantsHtml) return c.redirect(`${web}/#/map?confirmed=1`, 302);
    return c.json({ ...profileView(c, used.business_id), session_token: token });
  });

/** Fields the owner may not set directly. */
const READ_ONLY = new Set(["id", "lat", "lng", "source_quotes", "confidence"]);

/** Apply an owner's correction. `null` clears a field. Edited fields get confidence 1 and lose their ramble quote. */
export function applyPatch(profile: BusinessProfile, patch: Record<string, unknown>) {
  const edited: string[] = [];
  let shaped = structuredClone(profile) as unknown as Record<string, unknown>;
  const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
  const walk = (obj: Record<string, unknown>, prefix: string) => {
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (!prefix && READ_ONLY.has(k)) throw new HTTPException(400, { message: `${k} can't be edited` });
      if (isObj(v)) {
        const current = path.split(".").reduce<unknown>((o, p) => (isObj(o) ? o[p] : undefined), shaped);
        if (!isObj(current)) shaped = writePath(shaped, path, {});
        walk(v, path);
      } else {
        shaped = writePath(shaped, path, v);
        edited.push(path);
      }
    }
  };
  walk(patch, "");
  const quotes = { ...profile.source_quotes };
  const confidence = { ...profile.confidence };
  for (const p of edited) {
    for (const q of Object.keys(quotes)) if (q === p || q.startsWith(`${p}.`)) delete quotes[q];
    confidence[p] = 1;
  }
  const parsed = BusinessProfileSchema.safeParse(normalizeForSchema(profile.id, { ...shaped, source_quotes: quotes, confidence }));
  if (!parsed.success) throw new HTTPException(400, { message: `invalid_profile: ${z.prettifyError(parsed.error)}` });
  return { profile: parsed.data, edited };
}

function normalizeForSchema(id: string, shaped: Record<string, unknown>): unknown {
  try {
    return toBusinessProfile(id, shaped);
  } catch {
    return shaped; // let safeParse report the problem
  }
}

export default defineModule({ name: "onboarding", router });
