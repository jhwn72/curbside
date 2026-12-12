// Signed tokens for owner sessions and magic links. No passwords (brief 1).
//
//   token = base64url(JSON payload) + "." + base64url(HMAC-SHA256(payload, SESSION_SECRET))
//
// - session: { k: "s", pid, exp }  set as the HttpOnly cookie `curbside_session`
//   when onboarding starts and when a magic link is opened; also accepted as
//   `Authorization: Bearer <token>`.
// - magic:   { k: "m", pid, jti, exp, email, snap? } emailed once; the magic_links
//   row with id = jti makes it single-use. `email` lets an instance that never
//   saw the request verify it (serverless, src/vercel.ts), and `snap` (only there)
//   carries the profile row, see snapshot.ts.
import crypto from "node:crypto";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../context.js";
import type { Env } from "../env.js";

export const SESSION_COOKIE = "curbside_session";
export const SESSION_DAYS = 90;
export const MAGIC_LINK_HOURS = 24;

type Payload = { k: "s" | "m"; pid: string; exp: number; jti?: string; email?: string; snap?: string };

let devSecret: string | undefined;
function secret(env: Env): string {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  if (env.NODE_ENV === "production") {
    throw new HTTPException(503, { message: "SESSION_SECRET is not set" });
  }
  // Dev and tests: random per process, so sessions end when the server restarts.
  return (devSecret ??= crypto.randomBytes(32).toString("hex"));
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function sign(env: Env, payload: Payload): string {
  const body = b64(JSON.stringify(payload));
  const mac = crypto.createHmac("sha256", secret(env)).update(body).digest();
  return `${body}.${b64(mac)}`;
}

/** Returns the payload if the signature is valid and the token has not expired. */
export function verify(env: Env, token: string, kind: Payload["k"], now = Date.now()): Payload | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = crypto.createHmac("sha256", secret(env)).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  let p: Payload;
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
  } catch {
    return null;
  }
  if (p.k !== kind || typeof p.pid !== "string" || typeof p.exp !== "number" || p.exp < now) return null;
  return p;
}

export function sessionToken(env: Env, profileId: string): string {
  return sign(env, { k: "s", pid: profileId, exp: Date.now() + SESSION_DAYS * 86_400_000 });
}

export function setSession(c: Context<AppEnv>, profileId: string): string {
  const { env } = c.get("ctx");
  const token = sessionToken(env, profileId);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
  return token;
}

/** The profile id of the caller's session, or null. */
export function sessionProfileId(c: Context<AppEnv>): string | null {
  const { env } = c.get("ctx");
  const auth = c.req.header("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  return verify(env, token, "s")?.pid ?? null;
}

/**
 * The caller must hold a session for this profile. When `profileId` is omitted,
 * the session's own profile is used (GET/PATCH /v1/profile).
 */
export function requireProfile(c: Context<AppEnv>, profileId?: string): string {
  const pid = sessionProfileId(c);
  if (!pid) throw new HTTPException(401, { message: "not_signed_in" });
  if (profileId !== undefined && profileId !== pid) throw new HTTPException(403, { message: "not_your_profile" });
  return pid;
}
