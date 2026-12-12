// Which business the request is for. The magic-link session (onboarding/auth, brief 6.3) is
// not on main yet; until it is, the web app names its business with one of these, checked in
// order. Swap this one function for the real session lookup when auth lands.
//   1. cookie  curbside_business=<businesses.id>
//   2. header  X-Curbside-Business: <businesses.id>
//   3. query   ?business_id=<businesses.id>
import type { Context } from "hono";
import { getCookie } from "hono/cookie";

export const BUSINESS_COOKIE = "curbside_business";
export const BUSINESS_HEADER = "x-curbside-business";

export function sessionBusinessId(c: Context): string | undefined {
  const v = getCookie(c, BUSINESS_COOKIE) ?? c.req.header(BUSINESS_HEADER) ?? c.req.query("business_id");
  return v && v.trim() ? v.trim() : undefined;
}
