// Small HTML pages: the dev outbox, and the unsubscribe and delete confirmations. No scripts anywhere.
import type { Context } from "hono";
import { BRAND } from "@curbside/shared";
import type { LinkAction } from "./owners.js";
import { severalServers } from "./several-servers.js";
import { CSS } from "./style.js";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const COMMON = { "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
// Sandboxed, so nothing in an email can run or submit; its links still open.
const EMAIL_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; sandbox allow-popups allow-top-navigation-by-user-activation";

export const emailHtml = (c: Context, html: string) => c.html(html, 200, { ...COMMON, "content-security-policy": EMAIL_CSP });
export const emailText = (c: Context, text: string) => c.text(text, 200, COMMON);

/** `title` is escaped here; `body` must already be safe HTML. */
function page(c: Context, title: string, body: string, { status = 200, wide = false }: { status?: 200 | 404; wide?: boolean } = {}) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | ${esc(BRAND.name)}</title><style>${CSS}</style></head>
<body><main${wide ? ' class="wide"' : ""}><p class="brand">${esc(BRAND.name)}</p>${body}</main></body></html>`;
  return c.html(html, status, { ...COMMON, "content-security-policy": PAGE_CSP });
}

const card = (title: string, body: string) => `<div class="card"><h1>${esc(title)}</h1>${body}</div>`;

export const messagePage = (c: Context, title: string, message: string, status: 200 | 404 = 200) =>
  page(c, title, card(title, `<p>${esc(message)}</p>`), { status });

// Shown instead of a promise this server can't keep for the others.
const ONE_SERVER_ONLY = "This demo runs on several servers that don't share data, so this only counts on the one that answers.";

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
  return page(c, title, card(title, `<p>${esc(text)}</p>${severalServers() ? `<p>${esc(ONE_SERVER_ONLY)}</p>` : ""}<form method="post"><button type="submit">${esc(button)}</button></form>`));
}

/** Only for a change this server has recorded. */
export function donePage(c: Context, action: LinkAction) {
  if (severalServers()) {
    return action === "unsubscribe"
      ? messagePage(c, "Unsubscribed on this server", `${ONE_SERVER_ONLY} Another one could still send your first alert if you open your dashboard.`)
      : messagePage(c, "Deleted from this server", `${ONE_SERVER_ONLY} Another one may keep a temporary copy of your profile until it restarts.`);
  }
  return action === "unsubscribe"
    ? messagePage(c, "You're unsubscribed", "You won't get any more alert emails from us.")
    : messagePage(c, "Your profile is deleted", "We removed your profile and every email we saved.");
}

/** A good link, but this server doesn't have the business: deleted before, or stored on another server. */
export const notHerePage = (c: Context) =>
  messagePage(
    c,
    "We couldn't find your profile",
    "Nothing was changed just now. If you already deleted your profile, there is nothing left to do. If not, open this link in the browser you signed up with.",
    404,
  );

export type OutboxRow = { id: string; created_at: string; kind: string; to_email: string; subject: string; status: string; error: string | null };

const emailPath = (e: OutboxRow) => `/dev/outbox/${encodeURIComponent(e.id)}`;
const details = (e: OutboxRow) =>
  `<p class="meta">To ${esc(e.to_email)}<br>${esc(e.kind)}, ${esc(e.created_at)}<br>Status: ${esc(e.status)}${e.error ? ` (${esc(e.error)})` : ""}</p>`;

export function outboxPage(c: Context, emails: OutboxRow[]) {
  const list = emails.map((e) => `<section class="card"><h2><a href="${emailPath(e)}">${esc(e.subject)}</a></h2>${details(e)}</section>`).join("");
  return page(c, "Outbox", card("Outbox", `<p>${emails.length ? "The latest 100 emails, newest first." : "No emails yet."}</p>`) + list, { wide: true });
}

/** One email as the owner would see it, in a frame, with its plain-text part below. */
export function emailPage(c: Context, e: OutboxRow & { text: string }) {
  const path = emailPath(e);
  return page(
    c,
    e.subject,
    `${card(e.subject, `${details(e)}<p><a href="/dev/outbox">All emails</a><a href="${path}?format=html">Only the HTML</a><a href="${path}?format=text">Only the text</a></p>`)}
<section class="card"><h2>HTML</h2><iframe title="HTML version of this email" src="${path}?format=html" sandbox="allow-popups"></iframe></section>
<section class="card"><h2>Plain text</h2><pre>${esc(e.text)}</pre></section>`,
    { wide: true },
  );
}
