# Onboarding API

Brief sections 3.1, 6.3, 6.4. The owner describes their business, Claude fills in a `BusinessProfile` field by field, at most one follow-up question, an optional "Is this you?" business lookup, then email confirmation by magic link.

## Sessions

No passwords. The session is an HttpOnly cookie `curbside_session` (90 days). `POST /v1/onboard/extract` never sets it: its headers go out before the extraction is done, and a failed run must not sign a returning owner out. Its `final` event (sent only after the profile is saved) carries `session_token`, which the web app trades for the cookie with `POST /v1/auth/session {"session_token"}` (`204`; `401` forged or expired, `404` no saved profile). Opening a magic link sets it too. Every other route below needs it. The web app gets it for free because Vite proxies `/v1` to the API (same origin, `fetch` sends cookies). Non-browser clients can send `Authorization: Bearer <session_token>` instead (the token is in the `final` event and in the JSON from `/v1/auth/verify`).

Errors: `401 not_signed_in`, `403 not_your_profile`, `404 profile_not_found`, plus the usual `400 invalid_request`, `502 model_output_invalid`, `503 provider_not_configured` / `fixture_missing`.

## `POST /v1/onboard/extract`

Request: `{ "text": "...", "language"?: "vi-VN" }`. `language` is the voice-typing setting, used only as a hint; `owner_language` is detected from the text.

Response: `200`, `Content-Type: application/x-ndjson`. One JSON object per line:

```jsonc
{"type":"start","profile_id":"5f0c…"}
{"type":"partial","profile":{"owner_language":"en","name":"Pho Hương Quê"}}
{"type":"partial","profile":{"business_type":"restaurant","business_type_detail":"family pho restaurant"}}
{"type":"partial","profile":{"address":"9200 Bolsa Ave","city":"Westminster","zip":null}}
{"type":"partial","profile":{"facility":{"customer_parking":{"has_lot":true,"spaces":12,"shared_lot":true}}}}
…
{"type":"partial","profile":{"source_quotes":{"facility.customer_parking":"small lot out back, maybe 12 spots"},"confidence":{"facility.customer_parking":0.9}}}
{"type":"final","profile":{…BusinessProfile…},"missing_fields":["facility.customer_restroom"],"followup_question":"One quick thing: can customers use a restroom there?","lookup_available":false,"session_token":"…"}
```

or, at any point, `{"type":"error","error":"provider_not_configured","message":"…"}` as the last line.

How to read it:

- **Partials are field-level diffs.** Deep-merge them in order (objects merge, everything else replaces). A field is sent only once it is complete, so the card never shows a half-written value like "9200 Bol". A value that changes is sent again.
- **`null` in a partial = Claude wrote "unknown"** (show "Not sure"). A field not sent yet = still coming.
- **`source_quotes` / `confidence`** arrive near the end, keyed by field path (`"address"`, `"facility.customer_parking"`, `"facility.customer_parking.spaces"`). A quote is the owner's own words; the server drops any quote that isn't in what they wrote, before it is streamed, and caps that field's confidence at 0.5. Look up a field's quote by exact path, then its parent paths.
- **`final.profile`** is a `BusinessProfile` validated with the shared Zod schema. Unknown optional fields are absent (`name`, `address`, `website_url`, …) and unknown nullable ones are `null` (`owns_building`, `facility.*`, `casp_inspected`). It already has `lat`/`lng` if the owner gave a street address and the geocoder found it. `business_type` is `"other"` with no confidence entry if the owner never said what the business does.
- **`missing_fields`**: which of the four risk-relevant fields are still unknown: `address`, `facility.customer_parking`, `facility.customer_restroom`, `online.website_url`. An owner who said "no website" is not missing a website.
- **`followup_question`**: present only when `missing_fields` is non-empty, one line in `owner_language`. It is the only question onboarding ever asks.
- **`lookup_available`**: the owner gave a business name and city but no street address, or no website (and didn't say they have none). Call `POST /v1/onboard/lookup`.

Record a real stream for the web app's dev replay: `curl -sN -X POST localhost:8787/v1/onboard/extract -H 'content-type: application/json' -d '{"text":"…"}' > apps/web/dev-recordings/<name>.ndjson`.

## `POST /v1/onboard/followup`

`{ "profile_id", "text" }` → `200 { "profile", "missing_fields" }`. Claude reads only the answer (with the question and current profile as context) and the server merges the facts it found; nothing already known is dropped. Allowed once per profile; a second call is `409 followup_already_answered`, and whatever is still missing stays "Not sure" (the owner can edit it on the card). The answer is appended to the stored ramble text.

## `POST /v1/onboard/lookup`

`{ "profile_id" }` →

```jsonc
{
  "status": "one_match" | "several_matches" | "no_match" | "not_needed",
  "suggestions": [
    { "id": "…", "field": "address", "value": "9200 Bolsa Ave, Westminster, CA 92683",
      "sources": [{ "title": "…", "url": "https://…", "publisher": "…" }], "confidence": 0.85, "status": "pending" },
    { "id": "…", "field": "online.website_url", "value": "https://…/", "sources": [ … ], "confidence": 0.9, "status": "pending" }
  ],
  "candidates": [ { "name": "…", "what_separates": "…", "sources": [ … ] } ]   // only for several_matches
}
```

Show each suggestion as "Is this you?" with its source links. **Nothing is written into the profile until the owner confirms one.** With `several_matches`, each same-name business that showed an address gets its own address suggestion with a `candidate` label and confidence 0.4; let the owner pick one or none. The result is saved: calling again returns it without new provider calls.

How it works (the tavily-entity method):

1. **Search** Tavily once with only `"<business name>" <city>, CA`. No other ramble text, never the owner's name or email.
2. **Read** the top 5 result pages with Tavily extract (the business's own site, listings, city records). Sources that couldn't be extracted fall back to the search snippet and are marked as snippets.
3. **Identify** with Claude Sonnet over numbered sources (titles and hosts, no URLs) plus the name, city and type the owner gave. One match needs two identifiers that agree (name plus city, street, type or own domain); several businesses with the name are returned as separate candidates, never merged; none is `no_match`.
4. **Check in code**: the street number and street name must appear in a cited page, or the address is dropped; the website is the URL of the source Claude marked as the business's own site, and listing/review/social/delivery/government hosts are never accepted as one; confidence is capped when only one publisher or only directories show the address.

## `POST /v1/onboard/confirm-suggestion`

`{ "profile_id", "suggestion_id", "accept"?: true }` → `{ "profile", "suggestion", "missing_fields" }`. Accepting writes the value (and a ZIP found in a suggested address if the profile has none), sets that field's confidence to 1, sets the other pending suggestions for the same field to `rejected`, and geocodes a confirmed address. `accept: false` only marks it rejected. Deciding twice is `409`.

## `GET /v1/profile`, `PATCH /v1/profile`

`GET` → `{ profile, missing_fields, email, email_confirmed, ramble_text, suggestions }` for the session's profile.

`PATCH` takes a partial profile in the same nested shape: `{ "address": "9202 Bolsa Ave", "facility": { "customer_restroom": false } }`. `null` clears a field. Edited fields get confidence 1 and lose their ramble quote. `id`, `lat`, `lng`, `source_quotes`, `confidence` can't be set (400). A changed address, city or ZIP is geocoded again. Returns the same body as `GET`.

## `POST /v1/auth/magic-link`

- `{ "profile_id", "email", "alert_instant"?, "alert_weekly"? }` (needs the session) → `202 { "status": "sent" | "outbox" | "failed" }`. Stores the alert preferences, emails a single-use link valid 24 hours. Only with `CURBSIDE_DEV_LINKS=1` (off by default, ignored in production), an `outbox` answer also carries `dev_link`: it skips the inbox, so never turn it on where strangers can reach the server.
- `{ "email" }` alone, no session: a fresh sign-in link for an email that was already confirmed. Always `202 { "status": "sent_if_registered" }`, so it doesn't reveal who is registered.

Delivery: one row in the core `emails` table, `kind = 'magic_link'`, in the owner's language. Without `RESEND_API_KEY` and `EMAIL_FROM` (or in fixture mode) it stays `status = 'outbox'`, which is where `/dev/outbox` reads it. With both set it is sent through Resend at once.

## `GET /v1/auth/verify?token=`

The link in the email is `${PUBLIC_WEB_URL}/v1/auth/verify?token=…`. Checks the signature, expiry and that the link is unused; then marks it used, confirms the email on the profile and sets the session cookie. An address belongs to one profile and verify never moves it: if another profile already has it, the link is used up and nothing changes (`409 email_in_use`, or `/#/?link=in_use` in a browser).

- Browser (`Accept: text/html`): `302` to `${PUBLIC_WEB_URL}/#/map?confirmed=1` (the web app then flies to the business and asks for the first alert), or to `/#/?link=expired` if the link is invalid or used (`/#/?link=in_use` as above).
- Otherwise: `200 { profile, missing_fields, email, email_confirmed, ramble_text, suggestions, session_token }` or `400 link_invalid_or_used`.

After this the web app can call `POST /v1/alerts/send-first` (Jerry's module).

## Privacy (brief 6.4)

- The ramble and follow-up answer go only to Claude and are stored with the profile (`businesses.ramble_text`).
- Tavily gets only the business name and city. The geocoder gets only street, city and ZIP.
- Owner emails go only into `magic_links`, `businesses.email` and the `emails` row.

## Environment

`SESSION_SECRET` (HMAC key; dev uses a random one per process, so sessions end on restart; required in production), `PUBLIC_WEB_URL` (default `http://localhost:5173`), `EMAIL_FROM`, `RESEND_API_KEY`, `ANTHROPIC_API_KEY`, `TAVILY_API_KEY`.

## Tests and rambles

`test/onboarding.test.ts` mocks Claude (streaming snapshots), Tavily and the geocoder. Made-up test rambles are in `fixtures/rambles/`. With a Claude key, record one live extraction per ramble:

```bash
CURBSIDE_FIXTURES=record pnpm --filter @curbside/api script scripts/record-rambles.ts
```

## Limits (src/lib/limits.ts)

Every endpoint that calls Claude or Tavily, or sends email, is rate limited in memory per server process (on serverless hosts, per instance). `429 { error: "rate_limited", message }` with `Retry-After`:

| Endpoint | Per IP | Per session | Other |
|---|---|---|---|
| `POST /v1/onboard/extract` | 5 per 10 min, 20 per day | (none yet) | ramble at most 6,000 characters |
| `POST /v1/onboard/followup` | 20 per hour | 3 per hour | answer at most 2,000 characters |
| `POST /v1/onboard/lookup` | 10 per hour | 5 per day | one run at a time per profile |
| `POST /v1/onboard/confirm-suggestion`, `PATCH /v1/profile` | 60 per hour | 30 per hour | |
| `POST /v1/auth/magic-link` | 10 per hour, 30 per day | 3 per hour, 6 per day | 3 per hour, 6 per day per address (signed out: same `sent_if_registered`, nothing sent) |
| `GET /v1/feed/near-me`, `GET /v1/checklist` | 120 per hour | 60 per hour | |

The daily ceiling `CURBSIDE_DAILY_PAID_CALLS` counts live Claude and Tavily calls since 00:00 UTC in the `usage` table, background jobs included. Past it, the paid endpoints above answer `429 { error: "daily_limit", message }` before calling anything, and any other live paid call fails with the same error. Off in development unless set; 300 in production unless set.
