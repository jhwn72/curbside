// Builds the Hono app: CORS, per-request context, health, error mapping, and
// every discovered route module. No network or port here, so tests use
// app.request(...) directly.
import { Hono } from "hono";
import { cors } from "hono/cors";
import { BRAND } from "@curbside/shared";
import type { AppContext, AppEnv } from "./context.js";
import { missingKeys } from "./env.js";
import { errorResponse } from "./lib/http.js";
import type { RouteModule } from "./modules.js";

export function createApp(ctx: AppContext, modules: RouteModule[]) {
  const app = new Hono<AppEnv>();
  const origins = ctx.env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);

  app.use("*", cors({ origin: origins, credentials: true }));
  app.use("*", async (c, next) => {
    c.set("ctx", ctx);
    await next();
  });

  app.get("/health", (c) =>
    c.json({
      ok: true,
      service: `${BRAND.name} API`,
      fixtures: ctx.env.CURBSIDE_FIXTURES,
      // Names only, never values.
      missing_keys: missingKeys(ctx.env),
      modules: modules.map((m) => m.name),
    }),
  );

  for (const m of modules) app.route("/", m.router);

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.onError(errorResponse);
  return app;
}
