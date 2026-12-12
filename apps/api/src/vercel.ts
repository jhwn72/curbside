// Entry for the public deployment on Vercel (one Node function behind /v1/*).
// scripts/vercel-build.mjs bundles this with a static list of every
// src/*/routes.ts and ships, next to the bundle:
//   seed.sqlite  public tables only (see scripts/vercel-seed.sh), optional
//   src/**/migrations/*.sql
//
// The filesystem is read-only except /tmp, so each instance copies the seed to
// /tmp on its first request and writes there. Background jobs (radar, matching
// poll, programs refresh) don't run here: data is refreshed by rebuilding the
// seed on a machine with the radar and redeploying.
import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { createApp } from "./app.js";
import { createContext } from "./context.js";
import { loadEnv } from "./env.js";
import { PAID_ROUTE_LIMITS, rateLimit } from "./lib/ratelimit.js";
import { profileSnapshot } from "./onboarding/snapshot.js";
import type { AppEnv } from "./context.js";
import type { RouteModule } from "./modules.js";

export type VercelOptions = {
  /** Folder holding the bundle, seed.sqlite and src/ migrations. */
  bundleDir: string;
  /** Writable database file. */
  databasePath?: string;
};

export function createVercelApp(modules: RouteModule[], opts: VercelOptions) {
  const dbPath = opts.databasePath ?? "/tmp/curbside.sqlite";
  const seed = path.join(opts.bundleDir, "seed.sqlite");
  if (!fs.existsSync(dbPath) && fs.existsSync(seed)) fs.copyFileSync(seed, dbPath);
  const bundledSrc = path.join(opts.bundleDir, "src");
  if (fs.existsSync(bundledSrc)) process.env.CURBSIDE_SRC_DIR ||= bundledSrc;

  const env = loadEnv({
    ...process.env,
    NODE_ENV: "production",
    DATABASE_PATH: dbPath,
    // Replay mode reads repo fixtures, which aren't shipped; jobs never start here.
    CURBSIDE_FIXTURES: "0",
    RADAR_SCHEDULE: "0",
  });
  const ctx = createContext(env);
  const inner = createApp(ctx, modules);

  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("ctx", ctx);
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  });
  app.use("*", rateLimit(PAID_ROUTE_LIMITS));
  // Each instance has its own /tmp database: carry the owner's profile in a signed cookie.
  app.use("/v1/*", profileSnapshot());
  app.all("*", (c) => inner.fetch(c.req.raw));
  return { app, ctx };
}
