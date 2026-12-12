import { findProblems, renderAlertEmail, type AlertEmailInput } from "./emails.ts";
import type { Outbox, StoredEmail } from "./outbox.ts";
import { sendWithResend, type ResendConfig } from "./resend.ts";

/** Who gets the email. AlertEmailInput doesn't carry this yet, so it's proposed here. */
export type AlertRecipient = {
  email: string;
  confirmed: boolean; // clicked the magic link
  instant: boolean; // wants instant alerts
  weekly: boolean; // wants the weekly summary
};

export type SendResult =
  | { status: "sent" | "outbox" | "duplicate"; email: StoredEmail }
  | { status: "retry_later" | "needs_review"; email: StoredEmail; reason: string }
  | { status: "skipped" | "rejected"; reason: string };

export type SendDeps = { outbox: Outbox; resend?: ResendConfig; now?: () => Date };

// Stay inside the 24 hours that Resend remembers an idempotency key.
const SAFE_RETRY_MS = 23 * 60 * 60 * 1000;

/** YYYY-MM-DD in Orange County. */
const pacificDay = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

function pacificMonday(date: Date): string {
  const day = new Date(`${pacificDay(date)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** One key per email an owner may get: first alert once, instant once a day, weekly once a week. */
export function dedupeKey(kind: AlertEmailInput["kind"], businessId: string, now: Date): string {
  if (kind === "first") return `first:${businessId}`;
  return kind === "instant" ? `instant:${businessId}:${pacificDay(now)}` : `weekly:${businessId}:${pacificMonday(now)}`;
}

/** Sends one alert, or saves it to the outbox without a Resend config. Safe to call repeatedly. */
export async function sendAlert(input: AlertEmailInput, recipient: AlertRecipient, deps: SendDeps): Promise<SendResult> {
  const { outbox, resend } = deps;
  const now = deps.now?.() ?? new Date();
  const { kind, profile } = input;

  if (!recipient.confirmed) return { status: "skipped", reason: "email address not confirmed" };
  if (kind !== "first" && !recipient[kind]) return { status: "skipped", reason: `${kind} alerts are turned off` };

  const key = dedupeKey(kind, profile.id, now);
  let email = outbox.getByKey(key);
  if (!email) {
    let items = input.items;
    if (kind === "instant") {
      const known = outbox.emailedRecordIds(profile.id);
      items = items.filter((item) => !known.has(item.record.id));
      if (input.items.length && !items.length) return { status: "skipped", reason: "already emailed about these records" };
    }
    const fresh = { ...input, items };
    const problems = findProblems(fresh);
    if (problems.length) return { status: "rejected", reason: problems.join("; ") };
    const rendered = await renderAlertEmail(fresh);
    email = outbox.claim(
      {
        ...rendered, dedupe_key: key, business_id: profile.id, kind, to_email: recipient.email,
        unsubscribe_url: input.unsubscribe_url, record_ids: items.map((i) => i.record.id),
      },
      now,
    ).email;
  }

  if (email.status === "sent" || email.status === "outbox") return { status: "duplicate", email };
  if (!resend) {
    // A pending email may already have reached Resend, but the outbox sends nothing, so saving is safe.
    outbox.setStatus(email.id, "outbox");
    return { status: "outbox", email: outbox.get(email.id)! };
  }
  if (email.status === "pending" && now.getTime() - Date.parse(email.created_at) > SAFE_RETRY_MS) {
    return { status: "needs_review", email, reason: "unconfirmed for a day; resending could duplicate it" };
  }

  // Always sends the stored copy, so a retry is identical to the first attempt.
  const result = await sendWithResend(email, resend);
  if (result.outcome === "sent") {
    outbox.setStatus(email.id, "sent");
    return { status: "sent", email: outbox.get(email.id)! };
  }
  outbox.setStatus(email.id, result.outcome === "refused" ? "failed" : "pending", result.error);
  return { status: "retry_later", email: outbox.get(email.id)!, reason: result.error };
}

/** Reads the key at startup. Undefined means outbox mode: no key, or offline fixture mode. */
export function resendFromEnv(env = process.env): ResendConfig | undefined {
  if (!env.RESEND_API_KEY || env.CURBSIDE_FIXTURES === "1") return undefined;
  // onboarding@resend.dev is Resend's test sender: it only delivers to the account owner's address.
  return { apiKey: env.RESEND_API_KEY, from: env.ALERTS_FROM || "Curbside <onboarding@resend.dev>" };
}
