# Alerts

Writes and sends the first alert, instant alerts and the weekly summary. Who owns what is in [docs/JERRY.md](../../../../docs/JERRY.md).

## Send yourself one test email

1. Set these where the server runs. In a Codespace, add them as Codespaces secrets and restart it; on your own machine, put them in `apps/api/.env`.
   - `RESEND_API_KEY`
   - `ALERTS_TEST_TO`: your own inbox. Outside production, alerts go nowhere else.
   - `EMAIL_FROM`: a sender on a domain you verified in Resend. Without it, alerts use `onboarding@resend.dev`, which only delivers to the address the Resend account was opened with. Production has no such fallback: alerts stay in the outbox.
2. Start the app, onboard with the `ALERTS_TEST_TO` address and open the sign-in link. If it doesn't arrive, it's at `/dev/outbox`.
3. Run:

   ```bash
   pnpm --filter @curbside/api script src/alerts/test-email.ts
   ```

4. Run it again. It should say the email already went out.

To skip step 2, add `--test-shop Huntington Beach` (or another city) to the command. It makes a clearly labeled test shop for `ALERTS_TEST_TO`. It doesn't work in production.

It sends that business's real first alert, so it needs at least one stored lawsuit or rule that matches. If there is none, it says so and sends nothing.

## Routes

| Route | What |
|---|---|
| `POST /v1/alerts/send-first` | Writes, stores and sends the first alert for the signed-in owner. Returns `{ status, subject, html, text }` |
| `GET /v1/alerts/preview?kind=instant\|weekly` | The email that would go out now. Sends and stores nothing |
| `GET`, `POST /v1/alerts/unsubscribe/:token`, `/v1/alerts/delete/:token` | The footer links. Only the `POST` changes anything, because mail scanners open links |
| `GET /dev/outbox`, `/dev/outbox/:id` | Every stored email, sign-in links included. Not in production |

`send-first` answers 200 with `status` set to `sent`, `duplicate` (written earlier) or `outbox` (saved, not delivered yet). Otherwise:

| Code | `error` | Meaning |
|---|---|---|
| 401 | `not_signed_in` | No session, or its business is gone |
| 404 | `not_ready` | Records matched, but none has an explanation yet |
| 409 | `email_not_confirmed`, `unsubscribed` | This owner can't be emailed |
| 422 | `blocked_by_content_rules` | The text broke a product rule |

Outside production, `?business_id=` works in place of a session for the first two routes.

## How it works

- `build.ts` picks the matches. Scores and text come from `src/matching`, and links for the checks from `src/applicability`.
- `send.ts` is the one way out. It checks the owner and the content, stores the email, then sends the stored copy.
- `dispatch.ts` holds the jobs. Retries and first alerts run every minute, instant and weekly every 15. Weekly only sends on Mondays from 8am Pacific.
- `alert_deliveries` is the real delivery state. Core `emails.status` has no value for "handed to Resend, no answer", so those rows say `outbox` there.

## Why nothing goes out twice

- Each email has a unique key: first once ever, instant once per Pacific day, weekly once per Pacific week.
- Instant alerts skip every record the owner was already emailed about. A rule sent as proposed can be sent once more when it becomes law.
- Retries send the stored copy with the same Resend idempotency key. It is made from the unique key, so every server uses the same one.
- After a lasting refusal, such as an unverified domain or a full quota, the job waits a day. `/dev/outbox` shows why.
- Resend forgets keys after 24 hours. An email without a clear answer for 23 hours is held as "needs review" in `/dev/outbox` and never resent.
- An email that was only saved to the outbox stays there, even if a key is added later. The test script is the one exception.

## Several servers (the Vercel demo)

Each server there has its own temporary database and no jobs run, so there are no retries, instant alerts or weekly summaries.

- **First alert:** Resend drops the second copy, or answers 409 if its wording differs. Then nothing more is sent and the owner sees `duplicate`. Resend only remembers a day, so a server never sends a first alert more than 23 hours after the owner confirmed.
- **Links:** they are signed with `SESSION_SECRET`, so every server accepts them. A server can only change its own database. If it doesn't have the business, the page says nothing was changed, and a mail app's one-click unsubscribe gets a 404.
- **What needs a shared database:** an unsubscribe or deletion that counts on every server.
