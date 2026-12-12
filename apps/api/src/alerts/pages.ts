// Small HTML pages: the dev outbox, and the unsubscribe and delete confirmations. No scripts anywhere.
import type { Context } from "hono";
import { BRAND } from "@curbside/shared";
import type { LinkAction } from "./owners.js";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const COMMON = { "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
// Sandboxed, so nothing in an email can run or submit; its links still open.
const EMAIL_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; sandbox allow-popups allow-top-navigation-by-user-activation";

export const emailHtml = (c: Context, html: string) => c.html(html, 200, { ...COMMON, "content-security-policy": EMAIL_CSP });
export const emailText = (c: Context, text: string) => c.text(text, 200, COMMON);

/** `title` is escaped here; `body` must already be safe HTML. Colors are the email-safe set in docs/JERRY.md. */
function page(c: Context, title: string, body: string, status: 200 | 404 = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} | ${esc(BRAND.name)}</title>
<style>:root{color-scheme:light}body{font:17px/1.55 system-ui,sans-serif;margin:0;padding:24px;color:#14233C;background:#F3EEE6}main{max-width:960px;margin:0 auto}a{color:#0B5F59}
button{font:inherit;font-weight:700;min-height:48px;padding:10px 24px;border:0;border-radius:999px;color:#FFFBF5;background:#14233C;cursor:pointer}button:focus-visible,a:focus-visible{outline:3px solid #0F766E;outline-offset:3px}
td,th{text-align:left;vertical-align:top;padding:8px 16px 8px 0;border-bottom:1px solid rgba(20,35,60,.12)}</style></head><body><main><h1>${esc(title)}</h1>${body}</main></body></html>`;
  return c.html(html, status, { ...COMMON, "content-security-policy": PAGE_CSP });
}

export const messagePage = (c: Context, title: string, message: string, status: 200 | 404 = 200) => page(c, title, `<p>${esc(message)}</p>`, status);

const CONFIRM = {
  unsubscribe: {
    title: "Unsubscribe from alerts?",
    text: `You won't get any more alert emails from ${BRAND.name}. Your profile stays.`,
    button: "Unsubscribe",
  },
  delete: {
    title: "Delete your profile and emails?",
    text: "This removes what you told us about your business, your checklist and every email we saved. It can't be undone.",
    button: "Delete my profile and emails",
  },
} satisfies Record<LinkAction, object>;

/** Opening the link changes nothing, because mail scanners open links. The button posts back to the same address. */
export function confirmPage(c: Context, action: LinkAction) {
  const { title, text, button } = CONFIRM[action];
  return page(c, title, `<p>${esc(text)}</p><form method="post"><button type="submit">${esc(button)}</button></form>`);
}

export type OutboxRow = { id: string; created_at: string; kind: string; to_email: string; subject: string; status: string; error: string | null };

export function outboxPage(c: Context, emails: OutboxRow[]) {
  const row = (e: OutboxRow) => {
    const href = `/dev/outbox/${encodeURIComponent(e.id)}`;
    const status = e.error ? `${e.status} (${e.error})` : e.status;
    return `<tr>${[e.created_at, e.kind, e.to_email, e.subject, status].map((v) => `<td>${esc(v)}</td>`).join("")}
<td><a href="${href}" aria-label="HTML version of ${esc(e.subject)}">HTML</a> <a href="${href}?format=text" aria-label="Text version of ${esc(e.subject)}">Text</a></td></tr>`;
  };
  const head = ["Created", "Kind", "To", "Subject", "Status", "View"].map((h) => `<th scope="col">${h}</th>`).join("");
  return page(c, "Outbox", emails.length ? `<table><thead><tr>${head}</tr></thead><tbody>${emails.map(row).join("")}</tbody></table>` : "<p>No emails yet.</p>");
}
