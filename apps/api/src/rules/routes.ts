// GET  /v1/rules                       every stored rule change
// GET  /v1/rules?relevant=1            only those that matter to the signed-in business
// POST /v1/admin/refresh?job=rules     run the radar now (admin token)
// start(): runs the radar daily unless RADAR_SCHEDULE=0.
import { RuleChangeSchema, type BusinessProfile } from "@curbside/shared";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { requireAdmin, sendJson, validate } from "../lib/http.js";
import { defineModule, type AppEnv } from "../modules.js";
import { loadBusiness } from "../matching/records.js";
import { sessionProfileId } from "../onboarding/session.js";
import { listRules, refreshIsDue, refreshRules, rulesFor } from "./store.js";

/** The signed-in owner's profile. Outside production ?business_id= works too, for testing. */
function ownerProfile(c: Context<AppEnv>): BusinessProfile | undefined {
  const { db, env } = c.get("ctx");
  const id = sessionProfileId(c) ?? (env.NODE_ENV === "production" ? undefined : c.req.query("business_id"));
  return id ? loadBusiness(db, id) : undefined;
}

const router = new Hono<AppEnv>()
  .get("/v1/rules", validate("query", z.object({ relevant: z.enum(["0", "1"]).default("0") }).loose()), (c) => {
    let rules = listRules(c.get("ctx").db);
    if (c.req.valid("query").relevant === "1") {
      const profile = ownerProfile(c);
      if (!profile) return c.json({ error: "not_signed_in" }, 401);
      rules = rulesFor(profile, rules);
    }
    return sendJson(c, z.object({ rules: z.array(RuleChangeSchema) }), { rules });
  })
  // Other jobs belong to other modules, so pass them on.
  .post("/v1/admin/refresh", requireAdmin, async (c, next) => {
    if (c.req.query("job") !== "rules") return next();
    return c.json(await refreshRules(c.get("ctx")));
  });

const HOUR = 3_600_000;

export default defineModule({
  name: "rules",
  router,
  start(ctx) {
    const { env, db } = ctx;
    if (process.env.RADAR_SCHEDULE === "0" || env.CURBSIDE_FIXTURES === "1" || !env.ANTHROPIC_API_KEY || !env.TAVILY_API_KEY) return;
    const tick = () => {
      if (!refreshIsDue(db)) return;
      refreshRules(ctx)
        .then((r) => console.log(`[rules] ${r.added} new, ${r.updated} updated, ${r.dropped.length} dropped`))
        .catch((e) => console.error(`[rules] run failed: ${e instanceof Error ? e.message : e}`));
    };
    setInterval(tick, HOUR).unref();
  },
});
