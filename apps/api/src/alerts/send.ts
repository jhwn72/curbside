// The one way an alert email goes out. Safe to call repeatedly.
import type { AlertEmailInput } from "@curbside/shared";
import type { AppContext } from "../context.js";
import type { ApplicabilityProvider } from "../matching/applicability.js";
import { findProblems, renderAlertEmail } from "./emails.js";
import {
  beginAttempt, claim, emailedRecords, getByKey, getEmail, instantInProgress, markSaved, markSent, markUnsent, needsReview, recordKey,
  type StoredEmail,
} from "./outbox.js";
import { blockedReason, getOwner } from "./owners.js";
import { resendConfig, sendWithResend } from "./resend.js";
import { dedupeKey, type AlertKind } from "./time.js";

/** Replaceable parts. Tests pass fakes; the app uses the defaults. */
export type AlertDeps = { provider?: ApplicabilityProvider | null; fetch?: typeof fetch; now?: () => Date };

export type SendResult =
  | { status: "sent" | "outbox" | "duplicate"; email: StoredEmail }
  | { status: "retry_later" | "needs_review"; email: StoredEmail; reason: string }
  | { status: "skipped" | "rejected" | "not_ready"; reason: string };

export const clock = (deps: AlertDeps) => deps.now?.() ?? new Date();

/** Every reason not to write a new email. It costs nothing, so callers run it before paying for explanations. */
export function precheck({ db }: AppContext, businessId: string, kind: AlertKind, now: Date): { existing: StoredEmail } | { skip: string } | undefined {
  const blocked = blockedReason(getOwner(db, businessId), kind);
  if (blocked) return { skip: blocked };
  const existing = getByKey(db, dedupeKey(kind, businessId, now));
  if (existing) return { existing };
  if (kind === "instant" && instantInProgress(db, businessId, now)) return { skip: "an earlier instant alert went out today or is still being sent" };
}

export async function sendAlert(ctx: AppContext, input: AlertEmailInput, deps: AlertDeps = {}): Promise<SendResult> {
  const { kind, profile } = input;
  const now = clock(deps);
  const check = precheck(ctx, profile.id, kind, now);
  if (check) return "skip" in check ? { status: "skipped", reason: check.skip } : deliver(ctx, check.existing.id, deps);

  let items = input.items;
  if (kind === "instant") {
    const known = emailedRecords(ctx.db, profile.id);
    items = items.filter((item) => !known.has(recordKey(item)));
    if (input.items.length && !items.length) return { status: "skipped", reason: "already emailed about these records" };
  }
  const fresh = { ...input, items };
  const problems = findProblems(fresh);
  if (problems.length) return { status: "rejected", reason: problems.join("; ") };
  const rendered = await renderAlertEmail(fresh);

  // The owner may have unsubscribed or deleted the profile while the email was being written.
  const owner = getOwner(ctx.db, profile.id);
  const blocked = blockedReason(owner, kind);
  if (blocked) return { status: "skipped", reason: blocked };
  const email = claim(
    ctx.db,
    { ...rendered, items, kind, business_id: profile.id, to_email: owner!.email!, dedupe_key: dedupeKey(kind, profile.id, now), unsubscribe_url: input.unsubscribe_url },
    now,
  );
  return email ? deliver(ctx, email.id, deps) : { status: "skipped", reason: "already emailed about these records" };
}

/** Sends a stored email, or leaves it in the outbox. Always the stored copy, so a retry is identical to the first attempt. */
export async function deliver(ctx: AppContext, emailId: string, deps: AlertDeps = {}): Promise<SendResult> {
  const { db } = ctx;
  const now = clock(deps);
  const email = getEmail(db, emailId);
  if (!email) return { status: "skipped", reason: "email not found" };
  if (email.state === "sent" || email.state === "outbox") return { status: "duplicate", email };
  const owner = getOwner(db, email.business_id);
  const blocked = blockedReason(owner, email.kind);
  if (blocked) return { status: "skipped", reason: blocked };
  if (owner!.email !== email.to_email) return { status: "needs_review", email, reason: "the owner's address changed after this was written" };
  // Read the new state. The owner can delete everything mid-send, so fall back to what we had.
  const latest = () => getEmail(db, emailId) ?? email;

  const config = resendConfig(ctx, email.to_email);
  if (!config) {
    // A pending email may already have reached Resend, but the outbox sends nothing, so saving is safe.
    markSaved(db, email.id);
    return { status: "outbox", email: latest() };
  }
  if (needsReview(email, now)) return { status: "needs_review", email, reason: "unconfirmed for a day; resending could duplicate it" };
  const attempt = beginAttempt(db, email.id, now);
  if (!attempt) return { status: "retry_later", email, reason: "already being sent" };

  const result = await sendWithResend(email, config, deps.fetch);
  if (result.outcome === "sent") {
    markSent(db, email, now, result.id);
    return { status: "sent", email: latest() };
  }
  // A refusal now says nothing about an earlier attempt whose answer was lost.
  markUnsent(db, email.id, result.outcome === "refused" && !attempt.maybeSentBefore, result.error);
  return { status: "retry_later", email: latest(), reason: result.error };
}
