import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { listMigrations, migrate, openDb } from "../src/db/index.js";
import { discoverModules } from "../src/modules.js";
import { recencyWeight } from "../src/map/routes.js";
import { tempDir, testContext, TEST_SECRET } from "./helpers.js";
import { insertLawsuit, lawsuit } from "./matching-fixtures.js";
import { LawsuitRecordSchema } from "@curbside/shared";

async function app(env: Record<string, string> = {}) {
  const ctx = testContext(env);
  return { ctx, app: createApp(ctx, await discoverModules()) };
}

describe("database", () => {
  it("creates every brief 6.2 table plus the cache", () => {
    const db = openDb(":memory:");
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
    for (const t of [
      "businesses", "lawsuits", "lawsuit_sources", "firms", "plaintiffs", "rule_changes", "matches",
      "emails", "checklist_state", "source_cursors", "geocode_cache", "usage", "cache", "schema_migrations",
    ]) {
      expect(tables).toContain(t);
    }
  });

  it("migrations are idempotent", () => {
    const db = openDb(":memory:");
    expect(migrate(db)).toEqual([]);
  });

  it("picks up migrations from feature folders after core", () => {
    const src = tempDir();
    fs.mkdirSync(path.join(src, "db", "migrations"), { recursive: true });
    fs.mkdirSync(path.join(src, "alerts", "migrations"), { recursive: true });
    fs.writeFileSync(path.join(src, "db", "migrations", "001_a.sql"), "SELECT 1;");
    fs.writeFileSync(path.join(src, "alerts", "migrations", "001_b.sql"), "SELECT 1;");
    expect(listMigrations(src).map((m) => m.id)).toEqual(["core/001_a.sql", "alerts/001_b.sql"]);
  });
});

describe("modules", () => {
  it("discovers src/*/routes.ts", async () => {
    const names = (await discoverModules()).map((m) => m.name);
    expect(names).toEqual(expect.arrayContaining(["dev", "map"]));
  });

  it("mounts a module dropped into a folder", async () => {
    const src = tempDir();
    fs.mkdirSync(path.join(src, "alerts"));
    const honoUrl = import.meta.resolve("hono");
    fs.writeFileSync(
      path.join(src, "alerts", "routes.js"),
      `import { Hono } from ${JSON.stringify(honoUrl)};
       export default { name: "alerts", router: new Hono().get("/v1/alerts/ping", (c) => c.json({ pong: c.get("ctx").env.NODE_ENV })) };`,
    );
    const mods = await discoverModules(src);
    const ctx = testContext();
    const res = await createApp(ctx, mods).request("/v1/alerts/ping");
    expect(await res.json()).toEqual({ pong: "test" });
  });
});

describe("routes", () => {
  it("GET /health works with no keys and lists missing key names", async () => {
    const { app: a } = await app();
    const body = (await (await a.request("/health")).json()) as { ok: boolean; missing_keys: string[] };
    expect(body.ok).toBe(true);
    expect(body.missing_keys).toContain("ANTHROPIC_API_KEY");
  });

  it("CORS allows the Vite dev origin", async () => {
    const { app: a } = await app();
    const res = await a.request("/health", { headers: { Origin: "http://localhost:5173" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    const other = await a.request("/health", { headers: { Origin: "https://elsewhere.test" } });
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("GET /v1/map/lawsuits returns an empty FeatureCollection on an empty table", async () => {
    const { app: a } = await app();
    const res = await a.request("/v1/map/lawsuits?bbox=-118.2,33.4,-117.4,34&type=restaurant,retail&issue=parking&since=2025-01-01");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/geo+json");
    expect(await res.json()).toEqual({ type: "FeatureCollection", features: [] });
  });

  it("GET /v1/map/lawsuits omits unknown fields instead of sending null, so the shared schema parses each feature", async () => {
    const { ctx, app: a } = await app();
    // A record with only the required fields: no address, zip, court, case number, parties, outcome or source date.
    insertLawsuit(ctx.db, lawsuit({ id: "sparse", location_precision: "city", filed_date: "2026-11-01" }));
    const body = await (await a.request("/v1/map/lawsuits")).json();
    expect(body.features).toHaveLength(1);
    const props = body.features[0].properties;
    expect(JSON.stringify(props)).not.toContain("null");
    for (const k of ["address", "zip", "court", "case_number", "plaintiff", "plaintiff_firm", "outcome"]) expect(props).not.toHaveProperty(k);
    expect(props.sources[0]).not.toHaveProperty("published_at");
    expect(props).toMatchObject({ approximate: true, id: "sparse" });
    const { approximate: _a, recency_weight: _w, ...record } = props;
    expect(LawsuitRecordSchema.strict().safeParse(record).success).toBe(true);
  });

  it("GET /v1/map/lawsuits rejects bad filters", async () => {
    const { app: a } = await app();
    expect((await a.request("/v1/map/lawsuits?bbox=1,2,3")).status).toBe(400);
    expect((await a.request("/v1/map/lawsuits?bbox=10,0,0,10")).status).toBe(400);
    expect((await a.request("/v1/map/lawsuits?type=castle")).status).toBe(400);
    expect((await a.request("/v1/map/lawsuits?since=yesterday")).status).toBe(400);
  });

  it("GET /dev/usage reports provider calls, and is off in production", async () => {
    const { app: a } = await app();
    expect(await (await a.request("/dev/usage")).json()).toMatchObject({ provider_calls: 0, totals: [] });
    const { app: prod } = await app({ NODE_ENV: "production", SESSION_SECRET: TEST_SECRET });
    expect((await prod.request("/dev/usage")).status).toBe(404);
  });

  it("unknown routes return JSON 404", async () => {
    const { app: a } = await app();
    const res = await a.request("/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});

describe("recencyWeight", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");
  it("weighs recent filings more and floors old ones", () => {
    expect(recencyWeight("2026-11-30", now)).toBeGreaterThan(0.99);
    expect(recencyWeight("2025-12-01", now)).toBeCloseTo(0.5, 1);
    expect(recencyWeight("2020-01-01", now)).toBe(0.1);
    expect(recencyWeight(null, now)).toBe(0.3);
  });
});

describe("env", () => {
  it("treats blank values as unset so .env.example works as-is", async () => {
    const { loadEnv } = await import("../src/env.js");
    const env = loadEnv({ CURBSIDE_FIXTURES: "", GEOCODER: "", DATABASE_PATH: "", PORT: "", ANTHROPIC_API_KEY: "" });
    expect(env.CURBSIDE_FIXTURES).toBe("0");
    expect(env.GEOCODER).toBe("nominatim");
    expect(env.PORT).toBe(8787);
    expect(env.DATABASE_PATH).toMatch(/curbside\.sqlite$/);
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
  });
});
