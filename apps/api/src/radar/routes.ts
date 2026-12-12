// POST /v1/admin/refresh?job=lawsuits[&months=24][&sources=courtlistener,tavily_news]
// Admin token only. Runs the lawsuit radar and returns the run report (per-source counts, sample).
// Other jobs (job=rules, Jerry's rule radar) pass through to the next matching route via next().
// start(): reruns the radar every 6 hours (brief 4) unless RADAR_SCHEDULE=0.
import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin } from "../lib/http.js";
import { defineModule, type AppContext, type AppEnv } from "../modules.js";
import { depsFromContext, formatReport, refreshLawsuits } from "./run.js";
import { SOURCE_IDS, type SourceId } from "./schema.js";

const Query = z.object({
  job: z.string(),
  months: z.coerce.number().int().min(1).max(60).optional(),
  sources: z.string().optional(),
});

export function parseSources(s: string | undefined): SourceId[] | undefined {
  if (!s) return undefined;
  const list = s.split(",").filter((x): x is SourceId => (SOURCE_IDS as string[]).includes(x));
  return list.length ? list : undefined;
}

const router = new Hono<AppEnv>().post("/v1/admin/refresh", requireAdmin, async (c, next) => {
  const q = Query.safeParse(c.req.query());
  if (!q.success) return c.json({ error: "invalid_request", issues: q.error.issues }, 400);
  if (q.data.job !== "lawsuits") return next();
  const ctx = c.get("ctx");
  const deps = depsFromContext(ctx, () => {});
  const report = await refreshLawsuits(deps, { months: q.data.months, sources: parseSources(q.data.sources) });
  console.log(formatReport(report));
  return c.json(report);
});

const SIX_HOURS = 6 * 3_600_000;

export default defineModule({
  name: "radar",
  router,
  start(ctx: AppContext) {
    if (process.env.RADAR_SCHEDULE === "0") return;
    const timer = setInterval(() => {
      refreshLawsuits(depsFromContext(ctx), { months: 1 })
        .then((r) => console.log(formatReport(r)))
        .catch((e) => console.error(`[radar] scheduled run failed: ${e instanceof Error ? e.message : e}`));
    }, SIX_HOURS);
    timer.unref();
  },
});
