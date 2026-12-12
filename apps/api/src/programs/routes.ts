// GET  /v1/programs?city=              help programs; with a city, only its own plus state and federal ones
// POST /v1/admin/programs/refresh?city= re-read the official pages (admin); with a city, skips the other cities
// Choosing by profile needs the owner session: call programsFor(profile, listPrograms(db)) from ./select.js there.
import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin, sendJson, validate } from "../lib/http.js";
import { defineModule, type AppContext, type AppEnv } from "../modules.js";
import { listPrograms, ocCity, refreshDue, refreshPrograms } from "./refresh.js";
import { HelpProgramSchema } from "./types.js";

const Query = z.object({
  city: z
    .string()
    .transform((name, c) => ocCity(name) ?? (c.addIssue("Not an Orange County city we cover"), z.NEVER))
    .optional(),
});

const router = new Hono<AppEnv>()
  .get("/v1/programs", validate("query", Query), (c) =>
    sendJson(c, z.object({ programs: z.array(HelpProgramSchema) }), {
      programs: listPrograms(c.get("ctx").db, c.req.valid("query").city),
    }),
  )
  .post("/v1/admin/programs/refresh", requireAdmin, validate("query", Query), async (c) =>
    c.json(await refreshPrograms(c.get("ctx"), c.req.valid("query"))),
  );

/** Looks every hour whether the weekly refresh is due, so restarts neither skip it nor repeat it. */
function start(ctx: AppContext) {
  const { ANTHROPIC_API_KEY, TAVILY_API_KEY, CURBSIDE_FIXTURES } = ctx.env;
  if (!ANTHROPIC_API_KEY || !TAVILY_API_KEY || CURBSIDE_FIXTURES === "1") return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      if (!refreshDue(ctx.db)) return;
      const { saved, removed, failed } = await refreshPrograms(ctx);
      console.log(`[programs] weekly refresh: ${saved} saved, ${removed.length} removed, ${failed.length} topics failed`);
    } catch (err) {
      console.error("[programs] weekly refresh failed:", err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(() => void tick(), 3_600_000).unref();
}

export default defineModule({ name: "programs", router, start });
