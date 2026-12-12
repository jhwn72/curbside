// Fail-closed configuration and the shared spend ceiling (security review).
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { DEFAULT_DAILY_PAID_CALLS_PRODUCTION, loadEnv } from "../src/env.js";
import { RateLimiter, SpendCeilingError } from "../src/lib/limits.js";
import devModule from "../src/dev/routes.js";
import { TEST_SECRET, testContext } from "./helpers.js";

describe("production configuration fails closed", () => {
  it("VERCEL=1 means production whatever NODE_ENV says", () => {
    expect(loadEnv({ VERCEL: "1", NODE_ENV: "development", SESSION_SECRET: TEST_SECRET }).NODE_ENV).toBe("production");
  });

  it("refuses to start in production without a real SESSION_SECRET", () => {
    expect(() => loadEnv({ NODE_ENV: "production" })).toThrow(/SESSION_SECRET/);
    expect(() => loadEnv({ VERCEL: "1" })).toThrow(/SESSION_SECRET/);
    expect(() => loadEnv({ NODE_ENV: "production", SESSION_SECRET: "short" })).toThrow(/SESSION_SECRET/);
  });

  it("turns dev links off and sets a daily ceiling in production", () => {
    const env = loadEnv({ VERCEL: "1", SESSION_SECRET: TEST_SECRET, CURBSIDE_DEV_LINKS: "1" });
    expect(env.CURBSIDE_DEV_LINKS).toBe("0");
    expect(env.CURBSIDE_DAILY_PAID_CALLS).toBe(DEFAULT_DAILY_PAID_CALLS_PRODUCTION);
    expect(loadEnv({ VERCEL: "1", SESSION_SECRET: TEST_SECRET, CURBSIDE_DAILY_PAID_CALLS: "50" }).CURBSIDE_DAILY_PAID_CALLS).toBe(50);
    expect(loadEnv({}).CURBSIDE_DEV_LINKS).toBe("0");
  });

  it("closes /dev/* on Vercel", async () => {
    const ctx = testContext({ VERCEL: "1", SESSION_SECRET: TEST_SECRET });
    expect((await createApp(ctx, [devModule]).request("/dev/usage")).status).toBe(404);
  });
});

describe("daily paid-call ceiling", () => {
  it("stops live Claude and Tavily calls past the ceiling, and leaves free providers alone", async () => {
    const ctx = testContext({ CURBSIDE_DAILY_PAID_CALLS: "1" });
    const call = (provider: string, n: number) =>
      ctx.providers.call({ provider, operation: "op", request: { n }, ttlHours: 0, live: async () => ({ value: n }) });
    expect((await call("claude", 1)).value).toBe(1);
    await expect(call("tavily", 2)).rejects.toBeInstanceOf(SpendCeilingError);
    expect((await call("geocoder", 3)).value).toBe(3);
  });
});

describe("RateLimiter", () => {
  it("counts per key and window, and refuses without counting once full", () => {
    const l = new RateLimiter();
    const w = [{ limit: 2, ms: 1000 }];
    expect(l.take("a", w, 0).ok).toBe(true);
    expect(l.take("a", w, 10).ok).toBe(true);
    expect(l.take("a", w, 20)).toEqual({ ok: false, retryAfterSec: 1 });
    expect(l.take("b", w, 20).ok).toBe(true);
    expect(l.take("a", w, 1000).ok).toBe(true); // new window
  });
});
