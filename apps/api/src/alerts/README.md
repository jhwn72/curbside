# Alerts (Jerry)

Your area. Builds and sends the first alert, instant alerts and the weekly summary (brief sections 3.3 and 9 of the build order).

- Input shape: `AlertEmailInput` in `packages/shared/src/types.ts`. John's matching code produces it.
- Templates go in `packages/emails/` (React Email). Every email: subject naming the specific thing, what happened with source links, "how this applies to you", 1 to 3 checks, `NOT_LEGAL_ADVICE`, unsubscribe link, plain-text part.
- Without `RESEND_API_KEY`, write emails to the database and show them at `/dev/outbox`.
- Endpoints you own: `POST /v1/alerts/send-first`, `GET /v1/alerts/preview?kind=instant|weekly`, `GET /dev/outbox`.
- Test data: never hand-write lawsuits. Use records from the real pipeline once John's radar lands.
