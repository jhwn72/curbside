// Plain Request -> Response, so it mounts in Hono without adding a dependency here:
//   const alerts = createAlertRoutes({ outbox, resend, loadAlert });
//   app.all("/v1/alerts/*", (c) => alerts(c.req.raw));
//   app.all("/dev/outbox/*", (c) => alerts(c.req.raw));  // also matches /dev/outbox
import { renderAlertEmail, type AlertEmailInput } from "./emails.ts";
import type { StoredEmail } from "./outbox.ts";
import { sendAlert, type AlertRecipient, type SendDeps } from "./send.ts";

/**
 * John's side: work out which business the request's session belongs to, then return its matches.
 * Return null when there is no valid session.
 */
export type LoadAlert = (kind: AlertEmailInput["kind"], request: Request) => Promise<{ input: AlertEmailInput; recipient: AlertRecipient } | null>;

export type AlertRouteDeps = SendDeps & { loadAlert: LoadAlert; /** /dev/outbox shows owners' emails, so it is off in production. */ devOutbox?: boolean };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "sandbox allow-popups allow-top-navigation-by-user-activation; script-src 'none'" } });
const error = (message: string, status: number) => Response.json({ error: message }, { status });

const page = (title: string, body: string) =>
  html(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>:root{color-scheme:light}body{font:16px system-ui;margin:24px;color:#14213D;background:#fff}a{color:#0F6B63}td,th{text-align:left;padding:8px 16px 8px 0;border-bottom:1px solid #ddd}</style>
<h1>${title}</h1>${body}</html>`);

const outboxPage = (emails: StoredEmail[]) =>
  page(
    "Outbox",
    emails.length
      ? `<table><tr><th>Created</th><th>Kind</th><th>To</th><th>Subject</th><th>Status</th><th>View</th></tr>${emails
          .map(
            (e) => `<tr><td>${esc(e.created_at)}</td><td>${esc(e.kind)}</td><td>${esc(e.to_email)}</td><td>${esc(e.subject)}</td>
<td>${esc(e.status)}${e.error ? ` (${esc(e.error)})` : ""}</td>
<td><a href="/dev/outbox/${e.id}">HTML</a> <a href="/dev/outbox/${e.id}?format=text">Text</a></td></tr>`,
          )
          .join("")}</table>`
      : "<p>No emails yet.</p>",
  );

export function createAlertRoutes(deps: AlertRouteDeps) {
  const devOutbox = deps.devOutbox ?? process.env.NODE_ENV !== "production";

  return async (request: Request): Promise<Response> => {
    const { pathname, searchParams } = new URL(request.url);

    if (request.method === "POST" && pathname === "/v1/alerts/send-first") {
      const alert = await deps.loadAlert("first", request);
      if (!alert) return error("Not signed in", 401);
      const result = await sendAlert({ ...alert.input, kind: "first" }, alert.recipient, deps);
      if (!("email" in result)) return error(result.reason, 422);
      const { subject, html, text } = result.email;
      return Response.json({ status: result.status, subject, html, text });
    }

    if (request.method === "GET" && pathname === "/v1/alerts/preview") {
      const kind = searchParams.get("kind");
      if (kind !== "instant" && kind !== "weekly") return error("kind must be instant or weekly", 400);
      const alert = await deps.loadAlert(kind, request);
      if (!alert) return error("Not signed in", 401);
      return html((await renderAlertEmail({ ...alert.input, kind })).html);
    }

    if (devOutbox && request.method === "GET" && pathname === "/dev/outbox") return outboxPage(deps.outbox.list());
    if (devOutbox && request.method === "GET" && pathname.startsWith("/dev/outbox/")) {
      const email = deps.outbox.get(pathname.slice("/dev/outbox/".length));
      if (!email) return error("Not found", 404);
      return searchParams.get("format") === "text" ? new Response(email.text, { headers: { "content-type": "text/plain; charset=utf-8" } }) : html(email.html);
    }
    return error("Not found", 404);
  };
}
