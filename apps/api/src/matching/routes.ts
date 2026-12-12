// Matching routes (brief 3.2, 5.1, 6.3):
//   GET   /v1/feed/near-me                  top 5 lawsuit matches for the session's business, any score;
//                                           with applicability, check_sources is what its source_index counts into
//   GET   /v1/stats                         header numbers, each with the map filter that shows them
//                                           (OC total is public; type and radius need a session)
//   GET   /v1/checklist                     ranked, sourced checklist
//   PATCH /v1/checklist {item_key, checked} "I checked this"
//   POST  /v1/admin/refresh?job=matching    rerun the matching job (admin token)
// The caller's business is always the signed onboarding session (src/onboarding/session.ts:
// `curbside_session` cookie or `Authorization: Bearer <token>`). A bare business id is never trusted.
// start(): reruns matching whenever lawsuits, rule changes or profiles change (polled each minute).
import { Hono } from "hono";
import { NEAR_YOU_COUNT, NOT_LEGAL_ADVICE } from "@curbside/shared";
import type { DB } from "../db/index.js";
import { requireAdmin, sendJson, validate } from "../lib/http.js";
import { HOUR, limit } from "../lib/limits.js";
import { defineModule, type AppContext, type AppEnv } from "../modules.js";
import { buildChecklist, issueFromKey, setChecked } from "./checklist.js";
import { checkSourcesFor } from "./applicability.js";
import { fillApplicability, getMatchesFor, matchBusiness, matchesStale, runMatching } from "./job.js";
import { loadBusiness } from "./records.js";
import { ChecklistPatch, ChecklistPatchResponse, ChecklistResponse, NearMeResponse, StatsResponse } from "./schemas.js";
import { requireProfile, sessionProfileId } from "../onboarding/session.js";
import { headerStats } from "./stats.js";
import type { Context } from "hono";

/** The signed-in owner's profile. 401 without a valid session (thrown by requireProfile). */
function sessionProfile(c: Context<AppEnv>) {
  const id = requireProfile(c);
  const profile = loadBusiness(c.get("ctx").db, id);
  if (!profile) return { error: c.json({ error: "business_not_found" }, 404) };
  return { profile };
}

// near-me writes applicability (Claude) for uncached matches; the checklist looks up rule references
// (Tavily, Claude). Cached after the first time, so these limits only bite on abuse.
const paidRead = (name: string) =>
  limit(name, { ip: [{ limit: 120, ms: HOUR }], session: [{ limit: 60, ms: HOUR }], paid: true });

const router = new Hono<AppEnv>()
  .get("/v1/feed/near-me", paidRead("near-me"), async (c) => {
    const s = sessionProfile(c);
    if (s.error) return s.error;
    const ctx = c.get("ctx");
    if (matchesStale(ctx.db, s.profile)) matchBusiness(ctx.db, s.profile.id);
    const top = getMatchesFor(ctx.db, s.profile.id, { kind: "lawsuit", limit: NEAR_YOU_COUNT });
    const items = (await fillApplicability(ctx, s.profile, top)).map((m) =>
      m.applicability ? { ...m, check_sources: checkSourcesFor(ctx.db, s.profile.id, m.kind, m.record) } : m,
    );
    return sendJson(c, NearMeResponse, { business_id: s.profile.id, items, disclaimer: NOT_LEGAL_ADVICE });
  })
  .get("/v1/stats", (c) => {
    const { db } = c.get("ctx");
    // Signed out (or a session for a deleted profile): only the public OC total.
    const id = sessionProfileId(c);
    const profile = id ? loadBusiness(db, id) : undefined;
    return sendJson(c, StatsResponse, headerStats(db, profile));
  })
  .get("/v1/checklist", paidRead("checklist"), async (c) => {
    const s = sessionProfile(c);
    if (s.error) return s.error;
    const list = await buildChecklist(c.get("ctx"), s.profile);
    return sendJson(c, ChecklistResponse, { ...list, disclaimer: NOT_LEGAL_ADVICE });
  })
  .patch("/v1/checklist", validate("json", ChecklistPatch), (c) => {
    const s = sessionProfile(c);
    if (s.error) return s.error;
    const body = c.req.valid("json");
    if (!issueFromKey(body.item_key)) return c.json({ error: "unknown_item", item_key: body.item_key }, 400);
    return sendJson(c, ChecklistPatchResponse, setChecked(c.get("ctx").db, s.profile.id, body.item_key, body.checked));
  })
  .post("/v1/admin/refresh", requireAdmin, async (c, next) => {
    if (c.req.query("job") !== "matching") return next();
    return c.json(runMatching(c.get("ctx").db));
  });

/** Cheap fingerprint of everything matching reads; a change means "run again". */
export function inputsWatermark(db: DB): string {
  const r = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) || ':' || IFNULL(MAX(last_seen), '') FROM lawsuits) AS l,
         (SELECT COUNT(*) || ':' || IFNULL(MAX(link_status || checked_at), '') FROM lawsuit_sources) AS s,
         (SELECT COUNT(*) || ':' || IFNULL(MAX(last_seen), '') FROM rule_changes) AS r,
         (SELECT COUNT(*) || ':' || IFNULL(MAX(updated_at), '') FROM businesses) AS b`,
    )
    .get() as Record<string, string>;
  return `${r.l}|${r.s}|${r.r}|${r.b}`;
}

const POLL_MS = 60_000;

export default defineModule({
  name: "matching",
  router,
  start(ctx: AppContext) {
    if (process.env.MATCHING_SCHEDULE === "0") return;
    let last = "";
    const tick = () => {
      try {
        const mark = inputsWatermark(ctx.db);
        if (mark === last) return;
        const report = runMatching(ctx.db);
        last = mark;
        if (report.changed || report.removed) {
          console.log(`[matching] ${report.businesses} businesses: ${report.changed} changed, ${report.removed} removed`);
        }
      } catch (e) {
        console.error(`[matching] run failed: ${e instanceof Error ? e.message : e}`);
      }
    };
    tick();
    setInterval(tick, POLL_MS).unref();
  },
});
