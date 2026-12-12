// Profile snapshot cookie for serverless hosting (src/vercel.ts).
//
// On Vercel each function instance has its own copy of the database in /tmp,
// so a profile written by one instance is missing on the next one (or after a
// cold start). The session token is stateless and still valid there; what's
// missing is the businesses row behind it. This keeps a signed, compressed copy
// of that row in a second HttpOnly cookie and puts the row back when an
// instance doesn't have it. Matches, applicability and the checklist are
// recomputed or start empty on that instance.
//
//   cookie curbside_profile = base64url(deflate(JSON row)) + "." + base64url(HMAC-SHA256)
//
// The ramble text is left out to keep the cookie under the 4 KB browser limit.
import crypto from "node:crypto";
import zlib from "node:zlib";
import type { MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { BusinessProfileSchema } from "@curbside/shared";
import type { AppContext, AppEnv } from "../context.js";
import { SESSION_COOKIE, SESSION_DAYS, sessionProfileId, verify } from "./session.js";

export const SNAPSHOT_COOKIE = "curbside_profile";
const MAX_COOKIE = 3800;

type Row = {
  id: string;
  profile: string;
  business_type: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  owner_language: string;
  email: string | null;
  email_confirmed_at: string | null;
  alert_instant: number;
  alert_weekly: number;
  unsubscribed_at: string | null;
  onboarding: string;
  created_at: string;
  updated_at: string;
};

const COLS = "id, profile, business_type, city, lat, lng, owner_language, email, email_confirmed_at, alert_instant, alert_weekly, unsubscribed_at, onboarding, created_at, updated_at";

const mac = (secret: string, body: string) => crypto.createHmac("sha256", `snapshot:${secret}`).update(body).digest("base64url");

export function encodeSnapshot(secret: string, row: Row): string | null {
  const body = zlib.deflateRawSync(JSON.stringify(row)).toString("base64url");
  const value = `${body}.${mac(secret, body)}`;
  return value.length <= MAX_COOKIE ? value : null;
}

export function decodeSnapshot(secret: string, value: string): Row | null {
  const [body, sig] = value.split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(mac(secret, body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const row = JSON.parse(zlib.inflateRawSync(Buffer.from(body, "base64url")).toString("utf8")) as Row;
    BusinessProfileSchema.parse(JSON.parse(row.profile));
    return row;
  } catch {
    return null;
  }
}

function loadRow(ctx: AppContext, id: string): Row | undefined {
  return ctx.db.prepare(`SELECT ${COLS} FROM businesses WHERE id = ?`).get(id) as Row | undefined;
}

function restoreRow(ctx: AppContext, row: Row) {
  ctx.db
    .prepare(`INSERT OR IGNORE INTO businesses (${COLS}) VALUES (${COLS.split(",").map(() => "?").join(", ")})`)
    .run(
      row.id, row.profile, row.business_type, row.city, row.lat, row.lng, row.owner_language, row.email,
      row.email_confirmed_at, row.alert_instant, row.alert_weekly, row.unsubscribed_at, row.onboarding,
      row.created_at, row.updated_at,
    );
}

/** The profile id a response just signed in (magic-link verify sets a new session cookie). */
function sessionFromResponse(ctx: AppContext, res: Response): string | null {
  for (const line of res.headers.getSetCookie?.() ?? []) {
    const m = line.match(new RegExp(`^${SESSION_COOKIE}=([^;]+)`));
    if (m?.[1]) return verify(ctx.env, decodeURIComponent(m[1]), "s")?.pid ?? null;
  }
  return null;
}

/**
 * Before: if the caller's session points at a profile this instance doesn't
 * have, restore it from the snapshot cookie. After: refresh the snapshot when
 * the row changed. Streamed responses (extract) are left alone; the next
 * request writes the snapshot.
 */
export function profileSnapshot(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const ctx = c.get("ctx");
    const secret = ctx.env.SESSION_SECRET;
    if (!secret) return next();
    const pid = sessionProfileId(c);
    const incoming = getCookie(c, SNAPSHOT_COOKIE);

    if (pid && incoming && !loadRow(ctx, pid)) {
      const row = decodeSnapshot(secret, incoming);
      if (row && row.id === pid) restoreRow(ctx, row);
    }

    await next();

    const ct = c.res.headers.get("content-type") ?? "";
    if (ct.includes("ndjson") || ct.includes("event-stream")) return;
    const id = sessionFromResponse(ctx, c.res) ?? pid;
    if (!id) return;
    const row = loadRow(ctx, id);
    if (!row) return;
    const value = encodeSnapshot(secret, row);
    if (!value || value === incoming) return;
    setCookie(c, SNAPSHOT_COOKIE, value, {
      httpOnly: true,
      sameSite: "Lax",
      secure: ctx.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_DAYS * 86_400,
    });
  };
}
