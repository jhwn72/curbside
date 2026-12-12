// The one path every provider call takes (Claude, Tavily, geocoder, and later
// CourtListener and Resend). Callers get these for free:
//
//   fixtures  CURBSIDE_FIXTURES=1      replay apps/api/fixtures/<provider>/<op>-<hash>.json, never the network
//             CURBSIDE_FIXTURES=record call live (or use cache) and save the response as a fixture
//   cache     same request within TTL → stored response, zero provider calls
//   usage     one row in `usage` per call with source live | cache | fixture (GET /dev/usage)
//
// The cache key is a hash of the provider, operation and request, so a request
// must contain everything that changes the answer (model, prompt, schema, params).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DB } from "../db/index.js";

import { overDailyCeiling, PAID_PROVIDERS, SpendCeilingError } from "./limits.js";
export type FixtureMode = "0" | "1" | "record";

export type ProviderSettings = {
  fixtures: FixtureMode;
  fixturesDir: string;
  /** Default cache TTL in hours; 0 disables the cache. */
  cacheTtlHours: number;
  /** Live paid calls allowed per UTC day (src/lib/limits.ts). Unset or 0 = no ceiling. */
  dailyPaidCalls?: number;
};

export type UsageInfo = {
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  credits?: number;
};

export type ProviderCall<T> = {
  provider: string;
  operation: string;
  /** Plain JSON describing the request. Hashed for cache and fixture keys. */
  request: unknown;
  /** Performs the live call. Return the value to store and its usage. */
  live: () => Promise<{ value: T; usage?: UsageInfo }>;
  /** Hours to keep in cache. null = forever, 0 = don't cache. Defaults to settings.cacheTtlHours. */
  ttlHours?: number | null;
  /** Model name for usage rows on cache/fixture hits. */
  model?: string;
};

export type ProviderResult<T> = { value: T; source: "live" | "cache" | "fixture"; key: string };

export class FixtureMissingError extends Error {
  constructor(public readonly file: string) {
    super(
      `CURBSIDE_FIXTURES=1 but no recorded response at ${path.relative(process.cwd(), file)}. ` +
        `Record it with CURBSIDE_FIXTURES=record (needs real keys), or turn fixture mode off.`,
    );
    this.name = "FixtureMissingError";
  }
}

export class MissingKeyError extends Error {
  constructor(public readonly keyName: string) {
    super(`${keyName} is not set. Add it to apps/api/.env, or run with CURBSIDE_FIXTURES=1.`);
    this.name = "MissingKeyError";
  }
}

/** JSON with object keys sorted, so equal requests hash equally. Drops undefined and functions. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_k, v) => {
    if (typeof v === "function") return undefined;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]));
    }
    return v;
  });
}

export function requestKey(provider: string, operation: string, request: unknown): string {
  return crypto
    .createHash("sha256")
    .update(stableStringify({ provider, operation, request }))
    .digest("hex");
}

export function fixturePath(dir: string, provider: string, operation: string, key: string): string {
  const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(dir, safe(provider), `${safe(operation)}-${key.slice(0, 24)}.json`);
}

export class ProviderRuntime {
  /**
   * Runs before every live provider call (not cache or fixture hits). Throw to stop the call.
   * `pnpm record-fixtures` uses it to enforce a spending cap.
   */
  beforeLive?: (c: ProviderCall<unknown>) => void;

  constructor(
    readonly db: DB,
    readonly settings: ProviderSettings,
  ) {}

  async call<T>(c: ProviderCall<T>): Promise<ProviderResult<T>> {
    const key = requestKey(c.provider, c.operation, c.request);
    const started = Date.now();
    const file = fixturePath(this.settings.fixturesDir, c.provider, c.operation, key);

    if (this.settings.fixtures === "1") {
      if (!fs.existsSync(file)) {
        this.log(c, key, "fixture", started, {}, new FixtureMissingError(file));
        throw new FixtureMissingError(file);
      }
      const value = JSON.parse(fs.readFileSync(file, "utf8")).response as T;
      this.log(c, key, "fixture", started, { model: c.model });
      return { value, source: "fixture", key };
    }

    const ttl = c.ttlHours === undefined ? this.settings.cacheTtlHours : c.ttlHours;
    if (ttl !== 0) {
      const hit = this.cacheGet<T>(key);
      if (hit !== undefined) {
        if (this.settings.fixtures === "record") this.writeFixture(file, c, hit);
        this.log(c, key, "cache", started, { model: c.model });
        return { value: hit, source: "cache", key };
      }
    }

    // Last line of defense for spend: refuse a live paid call past the daily ceiling.
    if ((PAID_PROVIDERS as readonly string[]).includes(c.provider) && overDailyCeiling(this.db, this.settings.dailyPaidCalls)) {
      throw new SpendCeilingError();
    }

    let result: { value: T; usage?: UsageInfo };
    try {
      this.beforeLive?.(c as ProviderCall<unknown>);
      result = await c.live();
    } catch (err) {
      this.log(c, key, "live", started, { model: c.model }, err);
      throw err;
    }
    if (ttl !== 0) this.cacheSet(key, c, result.value, ttl);
    if (this.settings.fixtures === "record") this.writeFixture(file, c, result.value);
    this.log(c, key, "live", started, { model: c.model, ...result.usage });
    return { value: result.value, source: "live", key };
  }

  cacheGet<T>(key: string): T | undefined {
    const row = this.db
      .prepare("SELECT value, expires_at FROM cache WHERE key = ?")
      .get(key) as { value: string; expires_at: string | null } | undefined;
    if (!row) return undefined;
    if (row.expires_at && row.expires_at <= new Date().toISOString()) {
      this.db.prepare("DELETE FROM cache WHERE key = ?").run(key);
      return undefined;
    }
    return JSON.parse(row.value) as T;
  }

  private cacheSet(key: string, c: ProviderCall<unknown>, value: unknown, ttlHours: number | null) {
    const expires = ttlHours === null ? null : new Date(Date.now() + ttlHours * 3_600_000).toISOString();
    this.db
      .prepare(
        `INSERT INTO cache (key, provider, operation, value, expires_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
           expires_at = excluded.expires_at`,
      )
      .run(key, c.provider, c.operation, JSON.stringify(value), expires);
  }

  /**
   * In record mode, saves `value` as the fixture for this request without calling the provider.
   * For callers with their own store (the geocoder's geocode_cache) whose hits never reach call().
   */
  saveFixture(c: Pick<ProviderCall<unknown>, "provider" | "operation" | "request">, value: unknown): void {
    if (this.settings.fixtures !== "record") return;
    const key = requestKey(c.provider, c.operation, c.request);
    this.writeFixture(fixturePath(this.settings.fixturesDir, c.provider, c.operation, key), c, value);
  }

  private writeFixture(file: string, c: Pick<ProviderCall<unknown>, "provider" | "operation" | "request">, value: unknown) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = {
      provider: c.provider,
      operation: c.operation,
      recorded_at: new Date().toISOString(),
      request: c.request,
      response: value,
    };
    fs.writeFileSync(file, JSON.stringify(body, null, 2) + "\n");
  }

  private log(
    c: ProviderCall<unknown>,
    key: string,
    source: "live" | "cache" | "fixture",
    started: number,
    usage: UsageInfo,
    err?: unknown,
  ) {
    this.db
      .prepare(
        `INSERT INTO usage (provider, operation, model, source, request_hash, input_tokens, output_tokens,
           cache_read_tokens, credits, duration_ms, ok, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        c.provider,
        c.operation,
        usage.model ?? c.model ?? null,
        source,
        key,
        usage.inputTokens ?? null,
        usage.outputTokens ?? null,
        usage.cacheReadTokens ?? null,
        usage.credits ?? null,
        Date.now() - started,
        err ? 0 : 1,
        err ? String(err instanceof Error ? err.message : err).slice(0, 500) : null,
      );
  }
}

export type UsageSummary = {
  totals: {
    provider: string;
    source: string;
    calls: number;
    errors: number;
    input_tokens: number;
    output_tokens: number;
    credits: number;
  }[];
  recent: Record<string, unknown>[];
};

export function usageSummary(db: DB, since?: string): UsageSummary {
  const where = since ? "WHERE ts >= ?" : "";
  const args = since ? [since] : [];
  const totals = db
    .prepare(
      `SELECT provider, source, COUNT(*) AS calls, SUM(1 - ok) AS errors,
         COALESCE(SUM(input_tokens), 0) AS input_tokens, COALESCE(SUM(output_tokens), 0) AS output_tokens,
         COALESCE(SUM(credits), 0) AS credits
       FROM usage ${where} GROUP BY provider, source ORDER BY provider, source`,
    )
    .all(...args) as UsageSummary["totals"];
  const recent = db
    .prepare(
      `SELECT id, ts, provider, operation, model, source, input_tokens, output_tokens, credits, duration_ms, ok, error
       FROM usage ${where} ORDER BY id DESC LIMIT 100`,
    )
    .all(...args) as Record<string, unknown>[];
  return { totals, recent };
}
