// Route modules. Each feature folder that serves HTTP has a `routes.ts` whose
// default export is a RouteModule:
//
//   // apps/api/src/alerts/routes.ts
//   import { Hono } from "hono";
//   import { defineModule, type AppEnv } from "../modules.js";
//
//   const router = new Hono<AppEnv>()
//     .get("/v1/alerts/preview", (c) => { const { db, claude } = c.get("ctx"); ... });
//
//   export default defineModule({ name: "alerts", router });
//
// The server finds src/*/routes.ts at startup and mounts each router at "/",
// so a module writes its full paths (/v1/alerts/..., /dev/outbox). Nobody has
// to edit a shared list to plug a module in. Optional `start(ctx)` runs after
// mounting, for cron jobs; it is skipped in tests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Hono } from "hono";
import type { AppContext, AppEnv } from "./context.js";

export type { AppContext, AppEnv } from "./context.js";

export type RouteModule = {
  name: string;
  router: Hono<AppEnv>;
  /** Start background jobs (node-cron etc.). Not called in tests. */
  start?: (ctx: AppContext) => void | Promise<void>;
};

export function defineModule(m: RouteModule): RouteModule {
  return m;
}

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Import every src/<folder>/routes.ts (or .js when built), sorted by folder name. */
export async function discoverModules(srcDir = SRC_DIR): Promise<RouteModule[]> {
  const folders = fs
    .readdirSync(srcDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const modules: RouteModule[] = [];
  for (const folder of folders) {
    const file = ["routes.ts", "routes.js"].map((f) => path.join(srcDir, folder, f)).find((f) => fs.existsSync(f));
    if (!file) continue;
    const mod = (await import(pathToFileURL(file).href)) as { default?: RouteModule };
    if (!mod.default?.router) {
      throw new Error(`${path.relative(srcDir, file)} must default-export defineModule({ name, router })`);
    }
    modules.push(mod.default);
  }
  return modules;
}
