// Alert endpoints, the dev outbox, and the links in every email footer.
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { validate } from "../lib/http.js";
import { defineModule, type AppEnv } from "../modules.js";
import { sessionProfileId } from "../onboarding/session.js";
import { buildAlert } from "./build.js";
import { alertOwner, startJobs } from "./dispatch.js";
import { renderAlertEmail } from "./emails.js";
import { needsReview, type StoredEmail } from "./outbox.js";
import { businessForToken, deleteBusiness, getOwner, unsubscribe, type Owner } from "./owners.js";
import { confirmPage, emailHtml, emailText, messagePage, outboxPage, type OutboxRow } from "./pages.js";
import { clock, type AlertDeps } from "./send.js";

/** The signed-in owner's business. ?business_id= is a testing shortcut that production ignores, since anyone could type it. */
function businessForRequest(c: Context<AppEnv>): Owner {
  const { db, env } = c.get("ctx");
  const id = sessionProfileId(c) ?? (env.NODE_ENV === "production" ? undefined : c.req.query("business_id"));
  if (!id) throw new HTTPException(401, { message: "not_signed_in" });
  const owner = getOwner(db, id);
  if (!owner) throw new HTTPException(404, { message: "business_not_found" });
  return owner;
}

export function alertRoutes(deps: AlertDeps = {}) {
  const router = new Hono<AppEnv>();

  router.post("/v1/alerts/send-first", async (c) => {
    const result = await alertOwner(c.get("ctx"), businessForRequest(c).id, "first", deps);
    if (!("email" in result)) return c.json({ error: result.status, message: result.reason }, result.status === "not_ready" ? 503 : 422);
    const { subject, html, text } = result.email;
    return c.json({ status: result.status, subject, html, text });
  });

  // Shows the email that would go out now. Sends nothing, saves no email and marks nothing as alerted.
  router.get("/v1/alerts/preview", validate("query", z.object({ kind: z.enum(["instant", "weekly"]), business_id: z.string().optional() })), async (c) => {
    const { kind } = c.req.valid("query");
    const { input, withheld } = await buildAlert(c.get("ctx"), businessForRequest(c), kind, deps);
    if (!input.items.length && withheld) return messagePage(c, "Not ready yet", "Records matched this business, but none has an explanation that can be sent, so no email would go out.");
    if (!input.items.length && kind === "instant") return messagePage(c, "No instant alert right now", "Nothing new closely matches this business, so no email would go out.");
    return emailHtml(c, (await renderAlertEmail(input)).html);
  });

  for (const action of ["unsubscribe", "delete"] as const) {
    const find = (c: Context<AppEnv>) => businessForToken(c.get("ctx").db, action, c.req.param("token") ?? "");
    const gone = (c: Context<AppEnv>) => messagePage(c, "This link no longer works", "If you deleted your profile, there is nothing left to do and you won't get more emails.", 404);

    router.get(`/v1/alerts/${action}/:token`, (c) => (find(c) ? confirmPage(c, action) : gone(c)));
    // For unsubscribe this also answers the one-click POST that mail apps send (List-Unsubscribe-Post).
    router.post(`/v1/alerts/${action}/:token`, (c) => {
      const id = find(c);
      if (!id) return gone(c);
      const { db } = c.get("ctx");
      if (action === "unsubscribe") {
        unsubscribe(db, id, clock(deps));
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

  router.get("/dev/outbox", (c) => {
    const rows = c
      .get("ctx")
      .db.prepare(
        `SELECT e.id, e.created_at, e.kind, e.to_email, e.subject, e.status, e.error, d.state, d.unconfirmed_since
         FROM emails e LEFT JOIN alert_deliveries d ON d.email_id = e.id ORDER BY e.created_at DESC LIMIT 100`,
      )
      .all() as (OutboxRow & Pick<StoredEmail, "unconfirmed_since"> & { state: StoredEmail["state"] | null })[];
    // Core `status` has no word for "handed to Resend, no clear answer", so show ours when there is one.
    const status = (r: (typeof rows)[number]) =>
      r.state === null ? r.status : needsReview({ state: r.state, unconfirmed_since: r.unconfirmed_since }, clock(deps)) ? "needs review" : r.state;
    return outboxPage(c, rows.map((r) => ({ ...r, status: status(r) })));
  });

  router.get("/dev/outbox/:id", validate("query", z.object({ format: z.enum(["html", "text"]).default("html") })), (c) => {
    const email = c.get("ctx").db.prepare("SELECT html, text FROM emails WHERE id = ?").get(c.req.param("id")) as { html: string; text: string } | undefined;
    if (!email) return c.json({ error: "not_found" }, 404);
    return c.req.valid("query").format === "text" ? emailText(c, email.text) : emailHtml(c, email.html);
  });

  return router;
}

export default defineModule({
  name: "alerts",
  router: alertRoutes(),
  start: (ctx) => void startJobs(ctx),
});
