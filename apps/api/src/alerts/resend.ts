import type { AppContext } from "../context.js";
import { logError } from "./log.js";
import type { StoredEmail } from "./outbox.js";

export type ResendConfig = { apiKey: string; from: string };
/**
 * refused: definitely not sent, so it's safe to retry. `permanent` when retrying soon won't help.
 * unknown: it may have gone out.
 * taken: Resend already has this key with another body, so this email can never be sent.
 */
export type ResendResult =
  | { outcome: "sent"; id: string | null }
  | { outcome: "refused"; error: string; permanent: boolean }
  | { outcome: "unknown" | "taken"; error: string };

const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Resend's test sender. It only delivers to the address the Resend account was opened with.
const TEST_SENDER = "Curbside <onboarding@resend.dev>";
let warned = false;

/** Undefined means outbox: no key, no sender in production, offline fixture mode, or (outside production) anyone but the team's test inbox. */
export function resendConfig({ env }: AppContext, to: string): ResendConfig | undefined {
  if (!env.RESEND_API_KEY || env.CURBSIDE_FIXTURES === "1") return undefined;
  if (env.NODE_ENV === "production") {
    if (env.EMAIL_FROM) return { apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM };
    if (!warned) logError("alerts stay in the outbox", new Error("EMAIL_FROM is not set"));
    warned = true;
    return undefined;
  }
  if (!sameAddress(process.env.ALERTS_TEST_TO ?? "", to)) return undefined;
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
        "Idempotency-Key": email.idempotency_key,
      },
      body: JSON.stringify({
        from,
        to: [email.to_email],
        subject: email.subject,
        html: email.html,
        text: email.text,
        // One-click unsubscribe needs https, so a local http link only goes in the footer.
        ...(email.unsubscribe_url.startsWith("https://") && {
          headers: { "List-Unsubscribe": `<${email.unsubscribe_url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        }),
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
  // Only the status and the error's name are kept: the message can repeat the recipient's address.
  const body = (await response.json().catch(() => null)) as { name?: unknown } | null;
  const name = typeof body?.name === "string" && /^[a-z_]{1,60}$/.test(body.name) ? body.name : undefined;
  const { status } = response;
  const error = `Resend answered ${status}${name ? ` ${name}` : ""}`;
  if (name === "invalid_idempotent_request") return { outcome: "taken", error };
  if (status >= 500 || status === 408 || status === 409) return { outcome: "unknown", error };
  return { outcome: "refused", error, permanent: status !== 429 || name === "daily_quota_exceeded" || name === "monthly_quota_exceeded" };
}
