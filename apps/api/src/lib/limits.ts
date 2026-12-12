// Abuse and spend limits for endpoints that cost money (Claude, Tavily) or send email.
//
// - Rate limits: fixed windows per client IP, per session and per arbitrary key (e.g. an email
//   address), held in memory per server process. On serverless hosts each instance has its own
//   counters, so the effective limit is (limit x instances); the daily ceiling below is the backstop.
// - Daily ceiling: live paid provider calls per UTC day, counted from the `usage` table (shared by
//   every instance on the same database). Past it, paid endpoints answer 429 before doing anything.
import type { Context, MiddlewareHandler } from "hono";
import type { DB } from "../db/index.js";
import type { AppEnv } from "../context.js";
import { sessionProfileId } from "../onboarding/session.js";

/** Providers whose live calls cost money. */
export const PAID_PROVIDERS = ["claude", "tavily"] as const;

export const MESSAGES = {
  rate_limited: "Too many requests. Please wait a little and try again.",
  daily_limit: "Curbside has reached its limit for today. Please try again tomorrow.",
} as const;

export class SpendCeilingError extends Error {
  constructor() {
    super(MESSAGES.daily_limit);
    this.name = "SpendCeilingError";
  }
}

/** Live paid calls since 00:00 UTC today. */
export function paidCallsToday(db: DB, now = new Date()): number {
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const marks = PAID_PROVIDERS.map(() => "?").join(", ");
  const row = db
    .prepare(`SELECT count(*) AS n FROM usage WHERE source = 'live' AND provider IN (${marks}) AND ts >= ?`)
    .get(...PAID_PROVIDERS, since) as { n: number };
  return row.n;
}

/** True when the ceiling is set (> 0) and reached. */
export function overDailyCeiling(db: DB, ceiling: number | undefined, now = new Date()): boolean {
  return !!ceiling && paidCallsToday(db, now) >= ceiling;
}

export type Window = { limit: number; ms: number };
export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

/** Fixed-window counters. One per AppContext (tests get a fresh one each). */
export class RateLimiter {
  private hits = new Map<string, { n: number; reset: number }>();

  /** Counts one hit against every window; false (and counts nothing) if any is already full. */
  take(key: string, windows: Window[], now = Date.now()): { ok: true } | { ok: false; retryAfterSec: number } {
    const slots = windows.map((w) => {
      const k = `${key}|${w.ms}`;
      let s = this.hits.get(k);
      if (!s || s.reset <= now) s = { n: 0, reset: now + w.ms };
      return { k, s, w };
    });
    const full = slots.filter(({ s, w }) => s.n >= w.limit);
    if (full.length) return { ok: false, retryAfterSec: Math.ceil((Math.max(...full.map(({ s }) => s.reset)) - now) / 1000) };
    for (const { k, s } of slots) this.hits.set(k, { n: s.n + 1, reset: s.reset });
    if (this.hits.size > 50_000) this.sweep(now);
    return { ok: true };
  }

  private sweep(now: number) {
    for (const [k, s] of this.hits) if (s.reset <= now) this.hits.delete(k);
  }
}

/** The caller's IP: the first X-Forwarded-For hop (set by Vercel and most proxies), else X-Real-IP. */
export function clientIp(c: Context): string {
  const fwd = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || c.req.header("x-real-ip")?.trim() || "local";
}

export function tooMany(c: Context, retryAfterSec: number) {
  c.header("Retry-After", String(retryAfterSec));
  return c.json({ error: "rate_limited", message: MESSAGES.rate_limited }, 429);
}

export function dailyLimitResponse(c: Context) {
  return c.json({ error: "daily_limit", message: MESSAGES.daily_limit }, 429);
}

/**
 * Rate limits for one endpoint, by IP and (when signed in) by session. `paid` also refuses with
 * 429 once the daily paid-call ceiling is reached, before any provider is called.
 */
export function limit(name: string, o: { ip?: Window[]; session?: Window[]; paid?: boolean }): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const ctx = c.get("ctx");
    if (o.ip?.length) {
      const r = ctx.limiter.take(`${name}|ip|${clientIp(c)}`, o.ip);
      if (!r.ok) return tooMany(c, r.retryAfterSec);
    }
    if (o.session?.length) {
      const pid = sessionProfileId(c);
      if (pid) {
        const r = ctx.limiter.take(`${name}|session|${pid}`, o.session);
        if (!r.ok) return tooMany(c, r.retryAfterSec);
      }
    }
    if (o.paid && overDailyCeiling(ctx.db, ctx.env.CURBSIDE_DAILY_PAID_CALLS)) return dailyLimitResponse(c);
    await next();
  };
}
