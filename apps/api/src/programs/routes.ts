// GET  /v1/programs?city=              help programs; with a city, only its own plus state and federal ones
// GET  /v1/programs?relevant=1         those that fit the signed-in business, each with "Check whether ..." notes
// POST /v1/admin/programs/refresh?city= re-read the official pages (admin); with a city, skips the other cities
import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin, sendJson, validate } from "../lib/http.js";
import { defineModule, type AppContext, type AppEnv } from "../modules.js";
import { loadBusiness } from "../matching/records.js";
import { sessionProfileId } from "../onboarding/session.js";
import { listPrograms, ocCity, refreshDue, refreshPrograms } from "./refresh.js";
import { programsFor } from "./select.js";
import { HelpProgramSchema } from "./types.js";

const Query = z.object({
  city: z
    .string()
    .transform((name, c) => ocCity(name) ?? (c.addIssue("Not an Orange County city we cover"), z.NEVER))
    .optional(),
});

const Listed = z.object({ programs: z.array(HelpProgramSchema.extend({ notes: z.array(z.string()).optional() })) });

const router = new Hono<AppEnv>()
  .get("/v1/programs", validate("query", Query.extend({ relevant: z.enum(["0", "1"]).default("0") })), (c) => {
    const { db, env } = c.get("ctx");
    const { city, relevant } = c.req.valid("query");
    if (relevant === "0") return sendJson(c, Listed, { programs: listPrograms(db, city) });
    // Outside production ?business_id= works too, for testing.
    const id = sessionProfileId(c) ?? (env.NODE_ENV === "production" ? undefined : c.req.query("business_id"));
    const profile = id ? loadBusiness(db, id) : undefined;
    if (!profile) return c.json({ error: "not_signed_in" }, 401);
    return sendJson(c, Listed, { programs: programsFor(profile, listPrograms(db)).map(({ program, notes }) => ({ ...program, notes })) });
  })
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
