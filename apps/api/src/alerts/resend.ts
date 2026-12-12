import type { AppContext } from "../context.js";
import type { StoredEmail } from "./outbox.js";

export type ResendConfig = { apiKey: string; from: string };
/** refused: definitely not sent, safe to retry any time. unknown: it may have gone out. */
export type ResendResult = { outcome: "sent"; id: string | null } | { outcome: "refused" | "unknown"; error: string };

const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Resend's test sender. It only delivers to the Resend account owner's own inbox.
const TEST_SENDER = "Curbside <onboarding@resend.dev>";

/** Undefined means outbox: no key, offline fixture mode, or (outside production) anyone but the team's test inbox. */
export function resendConfig({ env }: AppContext, to: string): ResendConfig | undefined {
  if (!env.RESEND_API_KEY || env.CURBSIDE_FIXTURES === "1") return undefined;
  if (env.NODE_ENV !== "production" && !sameAddress(process.env.ALERTS_TEST_TO ?? "", to)) return undefined;
  return { apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM ?? TEST_SENDER };
}

/**
 * Sends one email. Resend drops repeats that carry the same Idempotency-Key for 24 hours.
 * This skips ctx.providers on purpose: its cache and fixtures would report an email as sent when it wasn't.
 */
export async function sendWithResend(email: StoredEmail, { apiKey, from }: ResendConfig, send: typeof fetch = fetch): Promise<ResendResult> {
  let response: Response;
  try {
    response = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": "curbside-alerts",
        "Idempotency-Key": email.id,
      },
      body: JSON.stringify({
        from,
        to: [email.to_email],
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: { "List-Unsubscribe": `<${email.unsubscribe_url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { outcome: "unknown", error: "No answer from Resend" };
  }
  if (response.ok) {
    const body = (await response.json().catch(() => null)) as { id?: unknown } | null;
    return { outcome: "sent", id: typeof body?.id === "string" ? body.id : null };
  }
  // 409 means Resend already has this key: still being handled, or sent before with another sender address.
  // Only the status is kept: response bodies can repeat the recipient's address.
  const error = `Resend answered ${response.status}`;
  const maybeSent = response.status >= 500 || response.status === 408 || response.status === 409;
  return { outcome: maybeSent ? "unknown" : "refused", error };
}
