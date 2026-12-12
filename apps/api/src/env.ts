// Environment for the API. Values come from apps/api/.env (loaded by the dev
// script via `--env-file-if-exists`) or the real environment. Every key is
// optional so the server starts without any; features that need a key fail
// with a clear message when they are used, not at boot.
import { fileURLToPath } from "node:url";
import path from "node:path";
import { z } from "zod";

/** apps/api, resolved from this file so it works from any cwd. */
export const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

export const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8787),
  /** Comma-separated origins allowed by CORS. Vite's dev server by default. */
  CORS_ORIGINS: z.string().default("http://localhost:5173,http://127.0.0.1:5173"),
  /** SQLite file. ":memory:" for tests. */
  DATABASE_PATH: z.string().default(path.join(API_ROOT, "data", "curbside.sqlite")),

  ANTHROPIC_API_KEY: optionalString,
  TAVILY_API_KEY: optionalString,
  COURTLISTENER_TOKEN: optionalString,
  RESEND_API_KEY: optionalString,
  ADMIN_TOKEN: optionalString,
  /** HMAC key for session cookies and magic-link tokens. Set it in production; dev makes a random one per process. */
  SESSION_SECRET: optionalString,
  /** Where owners open the app. Magic links point here (Vite proxies /v1 to the API in dev). */
  PUBLIC_WEB_URL: z.string().default("http://localhost:5173"),
  /** Sender for magic-link emails sent through Resend, e.g. "Curbside <hello@example.org>". */
  EMAIL_FROM: optionalString,

  /** 0 = live, 1 = replay recorded responses only, record = live and save responses. */
  CURBSIDE_FIXTURES: z.enum(["0", "1", "record"]).default("0"),
  FIXTURES_DIR: z.string().default(path.join(API_ROOT, "fixtures")),
  /** Default response-cache lifetime for provider calls, in hours. 0 turns the cache off. */
  CACHE_TTL_HOURS: z.coerce.number().min(0).default(24),
  /** Server-side refusal fallback for Claude Sonnet 5.5 calls. Set to 0 to turn off. */
  CLAUDE_FALLBACKS: z.enum(["0", "1"]).default("1"),

  /** nominatim (default, no key) or geocodio (needs GEOCODIO_API_KEY). */
  GEOCODER: z.enum(["nominatim", "geocodio"]).default("nominatim"),
  GEOCODIO_API_KEY: optionalString,
  NOMINATIM_URL: z.string().default("https://nominatim.openstreetmap.org"),
  /** Generic app identifier for Nominatim's usage policy. No personal info. */
  GEOCODER_USER_AGENT: z.string().default("Curbside/0.1 (accessibility lawsuit map prototype)"),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  // A blank line like `DATABASE_PATH=` in .env means "use the default".
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ""));
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${issues}`);
  }
  return parsed.data;
}

/** Names of provider keys that are missing, for the health route and startup log. Never the values. */
export function missingKeys(env: Env): string[] {
  const keys = ["ANTHROPIC_API_KEY", "TAVILY_API_KEY", "COURTLISTENER_TOKEN", "RESEND_API_KEY", "ADMIN_TOKEN"] as const;
  return keys.filter((k) => !env[k]);
}
