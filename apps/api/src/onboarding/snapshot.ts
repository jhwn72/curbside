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
// The extract stream's session_token also carries the snapshot, so the
// POST /v1/auth/session right after onboarding works on any instance, and so
// does the magic-link token, so GET /v1/auth/verify works on any instance.
import crypto from "node:crypto";
import zlib from "node:zlib";
import type { MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { BusinessProfileSchema } from "@curbside/shared";
import type { AppContext, AppEnv } from "../context.js";
import { SESSION_COOKIE, SESSION_DAYS, sessionProfileId, sign, verify } from "./session.js";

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

/** Restore the row if this instance lacks it and the snapshot is valid and for this profile. */
function restoreFrom(ctx: AppContext, secret: string, pid: string, snapshot: string | undefined) {
  if (!snapshot || loadRow(ctx, pid)) return;
  const row = decodeSnapshot(secret, snapshot);
  if (row && row.id === pid) restoreRow(ctx, row);
}

/** Set by src/vercel.ts. Off everywhere else, so local magic links stay short. */
export const SNAPSHOT_TOKENS_ENV = "CURBSIDE_SNAPSHOT_TOKENS";

/** The snapshot to put inside a magic-link token, or null when not serverless (or too big). */
export function tokenSnapshot(ctx: AppContext, id: string): string | null {
  const secret = ctx.env.SESSION_SECRET;
  if (process.env[SNAPSHOT_TOKENS_ENV] !== "1" || !secret) return null;
  const row = loadRow(ctx, id);
  return row ? encodeSnapshot(secret, row) : null;
}

type SnapPayload = { k: "s"; pid: string; exp: number; snap?: string };

/**
 * The extract stream ends with a `final` event whose session_token the web app
 * hands to POST /v1/auth/session. That call may land on another instance before
 * any cookie carries the snapshot, so re-sign the token with the snapshot inside.
 */
function addSnapshotToExtract(ctx: AppContext, secret: string, res: Response): Response {
  if (!res.body) return res;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  let buf = "";
  const rewrite = (line: string) => {
    if (!line.includes('"final"')) return line;
    try {
      const ev = JSON.parse(line) as { type?: string; session_token?: string };
      if (ev.type !== "final" || !ev.session_token) return line;
      const p = verify(ctx.env, ev.session_token, "s");
      const row = p && loadRow(ctx, p.pid);
      const snap = row ? encodeSnapshot(secret, row) : null;
      if (!p || !snap) return line;
      const payload: SnapPayload = { k: "s", pid: p.pid, exp: p.exp, snap };
      return JSON.stringify({ ...ev, session_token: sign(ctx.env, payload as never) });
    } catch {
      return line;
    }
  };
  const body = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, ctrl) {
        buf += dec.decode(chunk, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          ctrl.enqueue(enc.encode(`${rewrite(buf.slice(0, i))}\n`));
          buf = buf.slice(i + 1);
        }
      },
      flush(ctrl) {
        if (buf) ctrl.enqueue(enc.encode(rewrite(buf)));
      },
    }),
  );
  return new Response(body, res);
}

/**
 * Before: if the caller's session points at a profile this instance doesn't
 * have, restore it from the snapshot cookie, or for POST /v1/auth/session from
 * the snapshot inside the posted token. After: refresh the snapshot cookie when
 * the row changed, and put the snapshot into the extract stream's session token.
 */
export function profileSnapshot(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const ctx = c.get("ctx");
    const secret = ctx.env.SESSION_SECRET;
    if (!secret) return next();
    const pid = sessionProfileId(c);
    const incoming = getCookie(c, SNAPSHOT_COOKIE);
    if (pid) restoreFrom(ctx, secret, pid, incoming);

    if (c.req.method === "POST" && c.req.path === "/v1/auth/session") {
      const body = (await c.req.raw.clone().json().catch(() => null)) as { session_token?: unknown } | null;
      const token = typeof body?.session_token === "string" ? body.session_token : "";
      const p = token ? (verify(ctx.env, token, "s") as SnapPayload | null) : null;
      if (p) restoreFrom(ctx, secret, p.pid, p.snap);
    }
    if (c.req.method === "GET" && c.req.path === "/v1/auth/verify") {
      const token = c.req.query("token");
      const p = token ? verify(ctx.env, token, "m") : null;
      if (p) restoreFrom(ctx, secret, p.pid, p.snap);
    }

    await next();

    if (c.req.method === "POST" && c.req.path === "/v1/onboard/extract") {
      c.res = addSnapshotToExtract(ctx, secret, c.res);
      return;
    }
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
