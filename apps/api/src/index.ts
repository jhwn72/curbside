// API entry point: `pnpm --filter @curbside/api dev`.
// Loads env (apps/api/.env via --env-file-if-exists), opens SQLite and runs
// migrations, discovers route modules (src/*/routes.ts), starts their jobs and
// serves on PORT. Starts fine without any API keys.
import path from "node:path";
import { serve } from "@hono/node-server";
import { BRAND } from "@curbside/shared";
import { createApp } from "./app.js";
import { createContext } from "./context.js";
import { importSeed } from "./db/seed.js";
import { loadEnv, missingKeys } from "./env.js";
import { discoverModules } from "./modules.js";

export const SERVICE = `${BRAND.name} API`;

const env = loadEnv();
const ctx = createContext(env);

// Fixture mode on an empty database: load the recorded public records so the map has the
// same real data offline (pnpm seed does the same by hand).
if (env.CURBSIDE_FIXTURES === "1" && !(ctx.db.prepare("SELECT 1 FROM lawsuits LIMIT 1").get())) {
  const loaded = importSeed(ctx.db, path.join(env.FIXTURES_DIR, "seed"));
  if (Object.keys(loaded).length) console.log(`  seeded from fixtures/seed: ${Object.entries(loaded).map(([t, n]) => `${t} ${n}`).join(", ")}`);
}
const modules = await discoverModules();
const app = createApp(ctx, modules);

for (const m of modules) await m.start?.(ctx);

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`${SERVICE} on http://localhost:${info.port}`);
  console.log(`  modules: ${modules.map((m) => m.name).join(", ") || "(none)"}`);
  console.log(`  fixtures: ${env.CURBSIDE_FIXTURES === "1" ? "replay" : env.CURBSIDE_FIXTURES === "record" ? "record" : "off"}`);
  const missing = missingKeys(env);
  if (missing.length) console.log(`  not set (features that need them return 503): ${missing.join(", ")}`);
});

const shutdown = () => {
  server.close();
  ctx.db.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
