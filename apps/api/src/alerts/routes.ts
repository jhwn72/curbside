// Alert endpoints, the dev outbox, and the links in every email footer.
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { validate } from "../lib/http.js";
import { defineModule, type AppEnv } from "../modules.js";
import { sessionProfileId } from "../onboarding/session.js";
import { buildAlert } from "./build.js";
import { alertOwner, startJobs } from "./dispatch.js";
import { renderEmail } from "./emails.js";
import { getByKey, needsReview, type StoredEmail } from "./outbox.js";
import { businessForToken, deleteBusiness, getOwner, unsubscribe, type Owner } from "./owners.js";
import { confirmPage, emailHtml, emailPage, emailText, messagePage, outboxPage, type OutboxRow } from "./pages.js";
import { clock, type AlertDeps } from "./send.js";
import { dedupeKey } from "./time.js";

/** The signed-in owner's business. ?business_id= is a testing shortcut that production ignores, since anyone could type it. */
function businessForRequest(c: Context<AppEnv>): Owner {
  const { db, env } = c.get("ctx");
  const id = sessionProfileId(c) ?? (env.NODE_ENV === "production" ? undefined : c.req.query("business_id"));
  if (!id) throw new HTTPException(401, { message: "not_signed_in" });
  // The web app reads any 404 as "nothing to show yet", so an unknown business is a sign-in problem.
  const owner = getOwner(db, id);
  if (!owner) throw new HTTPException(401, { message: "not_signed_in" });
  return owner;
}

export function alertRoutes(deps: AlertDeps = {}) {
  const router = new Hono<AppEnv>();

  // Writes and sends the first alert, or returns the stored one. `status` is sent, duplicate (written
  // earlier) or outbox (saved, not delivered yet). 404 only when there is nothing to send yet.
  router.post("/v1/alerts/send-first", async (c) => {
    const ctx = c.get("ctx");
    const owner = businessForRequest(c);
    const result = await alertOwner(ctx, owner.id, "first", deps);
    // Someone who has unsubscribed can still look at the email they were sent.
    const stored = "email" in result ? result.email : getByKey(ctx.db, dedupeKey("first", owner.id, clock(deps)));
    if (stored) {
      const status = !("email" in result) ? "duplicate" : result.status === "retry_later" || result.status === "needs_review" ? "outbox" : result.status;
      const { subject, html, text } = stored;
      return c.json({ status, subject, html, text });
    }
    if (result.status === "not_ready") return c.json({ error: "not_ready", message: result.reason }, 404);
    if (result.status === "skipped") return c.json({ error: result.reason }, 409);
    return c.json({ error: "blocked_by_content_rules" }, 422);
  });

  // Shows the email that would go out now. Sends nothing, saves no email and marks nothing as alerted.
  router.get("/v1/alerts/preview", validate("query", z.object({ kind: z.enum(["instant", "weekly"]), business_id: z.string().optional() })), async (c) => {
    const { kind } = c.req.valid("query");
    const alert = await buildAlert(c.get("ctx"), businessForRequest(c), kind, deps);
    const empty = !alert.input.items.length;
    if (empty && alert.withheld) return messagePage(c, "Not ready yet", "Records matched this business, but none has an explanation that can be sent, so no email would go out.");
    if (empty && kind === "instant") return messagePage(c, "No instant alert right now", "Nothing new closely matches this business, so no email would go out.");
    return emailHtml(c, (await renderEmail(c.get("ctx"), alert)).html);
  });

  for (const action of ["unsubscribe", "delete"] as const) {
    const find = (c: Context<AppEnv>) => businessForToken(c.get("ctx").db, action, c.req.param("token") ?? "");
    const gone = (c: Context<AppEnv>) => messagePage(c, "This link no longer works", "If you deleted your profile, there is nothing left to do and you won't get more emails.", 404);

    router.get(`/v1/alerts/${action}/:token`, (c) => (find(c) ? confirmPage(c, action) : gone(c)));
    router.post(`/v1/alerts/${action}/:token`, async (c) => {
      const id = find(c);
      if (!id) return gone(c);
      const { db } = c.get("ctx");
      if (action === "unsubscribe") {
        unsubscribe(db, id, clock(deps));
        // Mail apps post List-Unsubscribe=One-Click themselves and expect a blank page.
        if ((await c.req.parseBody())["List-Unsubscribe"]) return c.body("", 200);
        return messagePage(c, "You're unsubscribed", "You won't get any more alert emails from us.");
      }
      deleteBusiness(db, id);
      return messagePage(c, "Your profile is deleted", "We removed your profile and every email we saved.");
    });
  }

  // The outbox shows owners' emails and sign-in links, so it doesn't exist in production.
  router.use("/dev/outbox/*", async (c, next) => {
    if (c.get("ctx").env.NODE_ENV === "production") return c.json({ error: "not_found" }, 404);
    await next();
  });

  type Row = OutboxRow & { html: string; text: string; state: StoredEmail["state"] | null; unconfirmed_since: string | null };
  // LEFT JOIN, so sign-in emails are listed too.
  const SELECT = `SELECT e.id, e.created_at, e.kind, e.to_email, e.subject, e.html, e.text, e.status, e.error, d.state, d.unconfirmed_since
    FROM emails e LEFT JOIN alert_deliveries d ON d.email_id = e.id`;
  /** Core `status` has no word for "handed to Resend, no clear answer", so alerts show their own state. */
  const withStatus = ({ state, ...row }: Row) => ({
    ...row,
    status: !state ? row.status : needsReview({ state, unconfirmed_since: row.unconfirmed_since }, clock(deps)) ? "needs review" : state,
  });

  router.get("/dev/outbox", (c) => {
    const rows = c.get("ctx").db.prepare(`${SELECT} ORDER BY e.created_at DESC LIMIT 100`).all() as Row[];
    return outboxPage(c, rows.map(withStatus));
  });

  router.get("/dev/outbox/:id", validate("query", z.object({ format: z.enum(["html", "text"]).optional() })), (c) => {
    const row = c.get("ctx").db.prepare(`${SELECT} WHERE e.id = ?`).get(c.req.param("id")) as Row | undefined;
    if (!row) return c.json({ error: "not_found" }, 404);
    const { format } = c.req.valid("query");
    if (!format) return emailPage(c, withStatus(row));
    return format === "text" ? emailText(c, row.text) : emailHtml(c, row.html);
  });

  return router;
}

export default defineModule({
  name: "alerts",
  router: alertRoutes(),
  start: (ctx) => void startJobs(ctx),
});
