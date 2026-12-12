import type { StoredEmail } from "./outbox.ts";

export type ResendConfig = { apiKey: string; from: string; fetch?: typeof fetch };
/** refused: definitely not sent, safe to retry any time. unknown: it may have gone out. */
export type ResendResult = { outcome: "sent" } | { outcome: "refused" | "unknown"; error: string };

/** Sends one email. Resend drops repeats that carry the same Idempotency-Key for 24 hours. */
export async function sendWithResend(email: StoredEmail, { apiKey, from, fetch: send = fetch }: ResendConfig): Promise<ResendResult> {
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
        headers: { "List-Unsubscribe": `<${email.unsubscribe_url}>` },
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { outcome: "unknown", error: "No answer from Resend" };
  }
  if (response.ok) return { outcome: "sent" };
  // Only the status is kept: response bodies can repeat the recipient's address.
  const error = `Resend answered ${response.status}`;
  const maybeSent = response.status >= 500 || response.status === 409;
  return { outcome: maybeSent ? "unknown" : "refused", error };
}
