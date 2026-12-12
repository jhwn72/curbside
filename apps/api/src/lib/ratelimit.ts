// In-memory request limits for routes that spend provider credits (Claude, Tavily).
// Used by the public deployment (src/vercel.ts). Counts live in one process, so
// on a serverless host each instance keeps its own: a floor against abuse, not
// an exact quota. Pair it with a spend limit on the provider account.
import type { MiddlewareHandler } from "hono";

export type LimitRule = {
  /** Matched against "METHOD /path" (no query string). */
  match: RegExp;
  /** Requests per IP per window. */
  perIp: number;
  windowMs: number;
  /** Requests per instance per UTC day, all IPs together. */
  perDay: number;
};

const MIN = 60_000;

/** Every route that calls Claude or Tavily on a request. */
export const PAID_ROUTE_LIMITS: LimitRule[] = [
  { match: /^POST \/v1\/onboard\/extract$/, perIp: 6, windowMs: 10 * MIN, perDay: 300 },
  { match: /^POST \/v1\/onboard\/followup$/, perIp: 10, windowMs: 10 * MIN, perDay: 300 },
  { match: /^POST \/v1\/onboard\/lookup$/, perIp: 6, windowMs: 10 * MIN, perDay: 200 },
  { match: /^POST \/v1\/auth\/magic-link$/, perIp: 6, windowMs: 10 * MIN, perDay: 300 },
  { match: /^PATCH \/v1\/profile$/, perIp: 20, windowMs: 10 * MIN, perDay: 600 },
  { match: /^GET \/v1\/(feed\/near-me|checklist)$/, perIp: 40, windowMs: 10 * MIN, perDay: 2000 },
  { match: /^POST \/v1\/alerts\//, perIp: 6, windowMs: 10 * MIN, perDay: 300 },
];

export function clientIp(headers: Headers): string {
  return (
    headers.get("x-real-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

export function rateLimit(rules: LimitRule[], now: () => number = Date.now): MiddlewareHandler {
  const hits = new Map<string, number[]>();
  const daily = new Map<string, { day: string; count: number }>();

  return async (c, next) => {
    const key = `${c.req.method} ${c.req.path}`;
    const i = rules.findIndex((r) => r.match.test(key));
    if (i < 0) return next();
    const rule = rules[i]!;
    const t = now();

    const day = new Date(t).toISOString().slice(0, 10);
    const d = daily.get(String(i));
    const today = d && d.day === day ? d : { day, count: 0 };
    if (today.count >= rule.perDay) {
      return c.json({ error: "busy", message: "Curbside has had a lot of visitors today. Please try again tomorrow." }, 429);
    }

    const ipKey = `${i}|${clientIp(c.req.raw.headers)}`;
    const recent = (hits.get(ipKey) ?? []).filter((x) => t - x < rule.windowMs);
    if (recent.length >= rule.perIp) {
      const retry = Math.ceil((rule.windowMs - (t - recent[0]!)) / 1000);
      c.header("Retry-After", String(retry));
      return c.json({ error: "too_many_requests", message: "Too many tries in a short time. Please wait a few minutes." }, 429);
    }

    recent.push(t);
    hits.set(ipKey, recent);
    today.count += 1;
    daily.set(String(i), today);
    if (hits.size > 10_000) hits.clear(); // keep memory bounded
    return next();
  };
}
