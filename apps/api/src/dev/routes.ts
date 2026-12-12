// Developer routes. Off when NODE_ENV=production.
// GET /dev/usage[?since=ISO]  provider calls by provider and source (live | cache | fixture), plus the last 100.
import { Hono } from "hono";
import { z } from "zod";
import { defineModule, type AppEnv } from "../modules.js";
import { validate } from "../lib/http.js";
import { usageSummary } from "../lib/provider.js";

const router = new Hono<AppEnv>();

router.use("/dev/*", async (c, next) => {
  if (c.get("ctx").env.NODE_ENV === "production") return c.json({ error: "not_found" }, 404);
  await next();
});

router.get("/dev/usage", validate("query", z.object({ since: z.iso.datetime().optional() })), (c) => {
  const { since } = c.req.valid("query");
  const summary = usageSummary(c.get("ctx").db, since);
  const live = summary.totals.filter((t) => t.source === "live").reduce((n, t) => n + t.calls, 0);
  return c.json({ provider_calls: live, ...summary });
});

export default defineModule({ name: "dev", router });
