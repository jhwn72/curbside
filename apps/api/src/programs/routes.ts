// GET  /v1/programs?city=              help programs; with a city, only its own plus state and federal ones
// GET  /v1/programs?relevant=1         those that fit the signed-in business, each with "Check whether ..." notes
// GET  /v1/programs                    the same when signed in, else every program
// POST /v1/admin/programs/refresh?city= re-read the official pages (admin); with a city, skips the other cities
//
// Each program has id, title, summary_plain and sources[]. For the panel, also:
//   notes         "Check whether ..." lines (only for a signed-in business)
//   amount_text?  what it is worth, in words, e.g. to show after "Amount:"
//   deadline?     last day to apply, YYYY-MM-DD
//   deadline_text? instead of deadline when the page prints a range or a partial date; show it as is
//   open_not_stated? true when no page says whether it is still open; the summary and notes say so too
// ?relevant=1 reads the signed session only and answers 401 without one.
import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin, sendJson, validate } from "../lib/http.js";
import { defineModule, type AppContext, type AppEnv } from "../modules.js";
import { loadBusiness } from "../matching/records.js";
import { sessionProfileId } from "../onboarding/session.js";
import { listPrograms, ocCity, refreshDue, refreshPrograms } from "./refresh.js";
import { programsFor } from "./select.js";
import { HelpProgramSchema, type HelpProgram } from "./types.js";

const Query = z.object({
  city: z
    .string()
    .transform((name, c) => ocCity(name) ?? (c.addIssue("Not an Orange County city we cover"), z.NEVER))
    .optional(),
});

// The web app reads `title`, like a rule change.
const Listed = z.object({ programs: z.array(HelpProgramSchema.extend({ title: z.string(), notes: z.array(z.string()).optional() })) });
const listed = (program: HelpProgram) => ({ ...program, title: program.name });

const router = new Hono<AppEnv>()
  .get("/v1/programs", validate("query", Query.extend({ relevant: z.enum(["0", "1"]).optional() })), (c) => {
    const { db } = c.get("ctx");
    const { city, relevant } = c.req.valid("query");
    const personal = relevant === "1" || (relevant === undefined && !city);
    const id = personal ? sessionProfileId(c) : null;
    const profile = id ? loadBusiness(db, id) : undefined;
    if (profile) return sendJson(c, Listed, { programs: programsFor(profile, listPrograms(db)).map(({ program, notes }) => ({ ...listed(program), notes })) });
    if (relevant === "1") return c.json({ error: "not_signed_in" }, 401);
    return sendJson(c, Listed, { programs: listPrograms(db, city).map(listed) });
  })
  .post("/v1/admin/programs/refresh", requireAdmin, validate("query", Query), async (c) =>
    c.json(await refreshPrograms(c.get("ctx"), c.req.valid("query"))),
  );

/**
 * Looks every hour whether the weekly refresh is due, so restarts neither skip it nor repeat it.
 * Only on the deployed server: a dev machine spends credits only when someone asks for a refresh.
 */
function start(ctx: AppContext) {
  const { NODE_ENV, ANTHROPIC_API_KEY, TAVILY_API_KEY, CURBSIDE_FIXTURES } = ctx.env;
  if (NODE_ENV !== "production" || process.env.RADAR_SCHEDULE === "0") return;
  if (!ANTHROPIC_API_KEY || !TAVILY_API_KEY || CURBSIDE_FIXTURES === "1") return;
  const tick = async () => {
    try {
      if (!refreshDue(ctx.db)) return;
      const { saved, removed, failed } = await refreshPrograms(ctx);
      console.log(`[programs] weekly refresh: ${saved} saved, ${removed.length} removed, ${failed.length} topics failed`);
    } catch (err) {
      console.error("[programs] weekly refresh failed:", err instanceof Error ? err.message : err);
    }
  };
  void tick();
  setInterval(() => void tick(), 3_600_000).unref();
}

export default defineModule({ name: "programs", router, start });
