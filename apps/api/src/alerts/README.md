# Alerts

Builds and sends the first alert, instant alerts and the weekly summary. Who owns what is in [docs/JERRY.md](../../../../docs/JERRY.md).

## Running it

```bash
pnpm install
pnpm --filter @curbside/emails preview            # templates at http://localhost:3100
pnpm --filter @curbside/emails preview input.json # the same, with one real AlertEmailInput
pnpm --filter @curbside/emails dev:alerts         # endpoints and http://localhost:3101/dev/outbox
pnpm --filter @curbside/emails test
```

Samples are `[placeholders]`, never made-up records. Nothing here needs a package in `apps/api`.

`dev:alerts` sends a real email only when `apps/api/.env` has both `RESEND_API_KEY` and `ALERTS_TEST_TO` (a team inbox). `ALERTS_FROM` sets the sender; without it, Resend's test sender is used, which only delivers to the Resend account owner.

## How it fits together

- `sendAlert(input, recipient, deps)` in `send.ts` is the one way to send. Call it once per business per run; repeat calls are safe.
- `createAlertRoutes` in `routes.ts` holds the endpoints. The app passes in `loadAlert`, which turns a session into an `AlertEmailInput` and a recipient.
- `outbox.ts` creates the `emails` and `email_records` tables in whichever SQLite database it is given.
- No duplicates: each email has a unique key (first once ever, instant once per Pacific day, weekly once per Pacific week), instant alerts skip records already emailed, and retries resend the stored copy with the same Resend idempotency key. If Resend never confirmed an email within 23 hours, it is marked `needs_review` instead of being sent again.
