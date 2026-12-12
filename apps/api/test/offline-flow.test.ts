// Acceptance (brief 10, Data): "CURBSIDE_FIXTURES=1 runs the full onboarding → map → first alert
// flow with the network disabled." A fresh in-memory database is seeded from fixtures/seed, every
// outbound connection is blocked, and each test ramble goes through the real routes with no keys.
// Everything Claude, Tavily and the geocoder answer comes from fixtures recorded by
// `pnpm record-fixtures`.
//
// The clock is pinned to when the seed was recorded, so lawsuit recency (and with it which
// matches cross the alert threshold) is the same as during the recording.
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { createContext, type AppContext } from "../src/context.js";
import { importSeed, type SeedFile } from "../src/db/seed.js";
import { runOwnerFlow } from "../src/dev/flow.js";
import { API_ROOT, loadEnv } from "../src/env.js";
import { discoverModules } from "../src/modules.js";
import { blockNetwork, type NetworkGuard } from "./no-network.js";

const FIXTURES = path.join(API_ROOT, "fixtures");
const rambles = fs
  .readdirSync(path.join(FIXTURES, "rambles"))
  .filter((f) => f.endsWith(".txt"))
  .sort();

let guard: NetworkGuard;
let ctx: AppContext;
let app: Awaited<ReturnType<typeof createApp>>;

beforeAll(async () => {
  const seed = JSON.parse(fs.readFileSync(path.join(FIXTURES, "seed", "lawsuits.json"), "utf8")) as SeedFile;
  vi.useFakeTimers({ now: new Date(seed.exported_at), toFake: ["Date"] });
  guard = blockNetwork();
  ctx = createContext(
    loadEnv({
      NODE_ENV: "test",
      CURBSIDE_FIXTURES: "1",
      CURBSIDE_DEV_LINKS: "1",
      DATABASE_PATH: ":memory:",
      SESSION_SECRET: "offline-flow-test-secret-not-a-real-key",
      PUBLIC_WEB_URL: "http://localhost:5173",
    }),
  );
  importSeed(ctx.db, path.join(FIXTURES, "seed"));
  app = createApp(ctx, await discoverModules());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterAll(() => {
  guard?.restore();
  vi.useRealTimers();
  vi.restoreAllMocks();
  ctx?.db.close();
});

describe("CURBSIDE_FIXTURES=1 with the network disabled", () => {
  it("has the recorded seed: lawsuits with sources, on the map", async () => {
    const res = await app.request("/v1/map/lawsuits");
    const body = (await res.json()) as { features: { properties: { sources: { url: string }[] } }[] };
    expect(res.status).toBe(200);
    expect(body.features.length).toBeGreaterThan(0);
    for (const f of body.features) expect(f.properties.sources.length).toBeGreaterThan(0);
  });

  it.each(rambles)("runs onboarding → map → email → near me → first alert for %s", async (file) => {
    const text = fs.readFileSync(path.join(FIXTURES, "rambles", file), "utf8").trim();
    const r = await runOwnerFlow(app, ctx, text);
    expect(r.steps.filter((s) => !s.ok)).toEqual([]);
    expect(r.ok).toBe(true);
    // Every match got its applicability from a fixture: "failed" would mean a missing recording.
    for (const m of r.near_me) expect(m.applicability_status).not.toBe("failed");
    expect(r.alert?.held.filter((h) => h.reason === "failed")).toEqual([]);
    if (r.alert?.items.length) {
      expect(r.alert.email?.subject).toBeTruthy();
      expect(r.alert.email?.text.length).toBeGreaterThan(100);
    }
  });

  it("made no network connections", () => {
    expect(guard.attempts).toEqual([]);
  });

  it("really blocks the network (fetch and node:https), so the checks above mean something", async () => {
    const before = guard.attempts.length;
    await expect(fetch("https://api.anthropic.com/v1/messages")).rejects.toThrow(/network disabled/);
    await expect(
      new Promise((resolve, reject) => https.get("https://api.tavily.com/search", resolve).on("error", reject)),
    ).rejects.toThrow(/network disabled/);
    expect(guard.attempts.length).toBeGreaterThan(before);
  });

  it("served every provider call from fixtures", () => {
    const rows = ctx.db.prepare("SELECT source, COUNT(*) AS n FROM usage GROUP BY source").all() as { source: string; n: number }[];
    expect(rows.map((r) => r.source)).toEqual(["fixture"]);
    // No fixture_missing (or any other provider error), including the geocoder's.
    expect(ctx.db.prepare("SELECT provider, operation, error FROM usage WHERE ok = 0").all()).toEqual([]);
  });
});
