// Everything a route module needs, built once at startup and handed to each
// module's mount(). Tests build their own with fake transports.
import type { Hono } from "hono";
import type { DB } from "./db/index.js";
import { openDb } from "./db/index.js";
import type { Env } from "./env.js";
import { ClaudeClient, sdkTransport, type ClaudeTransport } from "./lib/claude.js";
import { Geocoder, type GeoFetch } from "./lib/geocoder.js";
import { ProviderRuntime } from "./lib/provider.js";
import { RateLimiter } from "./lib/limits.js";
import { TavilyClient, sdkTavilyTransport, type TavilyTransport } from "./lib/tavily.js";

export type AppContext = {
  env: Env;
  db: DB;
  /** Cache + usage + fixtures for any provider call not covered below (CourtListener, Resend...). */
  providers: ProviderRuntime;
  claude: ClaudeClient;
  tavily: TavilyClient;
  geocoder: Geocoder;
  /** In-memory rate-limit counters (src/lib/limits.ts). */
  limiter: RateLimiter;
};

/** Hono generics for every router: `new Hono<AppEnv>()`, then `c.get("ctx")`. */
export type AppEnv = { Variables: { ctx: AppContext } };
export type App = Hono<AppEnv>;

export type ContextOverrides = {
  db?: DB;
  claudeTransport?: ClaudeTransport;
  tavilyTransport?: TavilyTransport;
  geoFetch?: GeoFetch;
};

export function createContext(env: Env, o: ContextOverrides = {}): AppContext {
  const db = o.db ?? openDb(env.DATABASE_PATH);
  const providers = new ProviderRuntime(db, {
    fixtures: env.CURBSIDE_FIXTURES,
    fixturesDir: env.FIXTURES_DIR,
    cacheTtlHours: env.CACHE_TTL_HOURS,
    dailyPaidCalls: env.CURBSIDE_DAILY_PAID_CALLS,
  });
  return {
    env,
    db,
    providers,
    limiter: new RateLimiter(),
    claude: new ClaudeClient(providers, o.claudeTransport ?? sdkTransport(env.ANTHROPIC_API_KEY), {
      fallbacks: env.CLAUDE_FALLBACKS === "1",
    }),
    tavily: new TavilyClient(providers, o.tavilyTransport ?? sdkTavilyTransport(env.TAVILY_API_KEY)),
    geocoder: new Geocoder(
      db,
      providers,
      {
        provider: env.GEOCODER,
        nominatimUrl: env.NOMINATIM_URL,
        userAgent: env.GEOCODER_USER_AGENT,
        geocodioKey: env.GEOCODIO_API_KEY,
      },
      o.geoFetch,
    ),
  };
}
