# Curbside web app

Vite + React + TypeScript + Tailwind v4 + MapLibre GL. Design rules: [DESIGN.md](DESIGN.md).

```bash
pnpm --dir apps/web dev
```

Runs on http://localhost:5173 and proxies `/v1` and `/dev` to the API at `http://localhost:8787` (set `CURBSIDE_API_URL` to change it). Without the API running, every screen shows an honest "server isn't running" state; nothing is faked.

- `#/` onboarding: text or voice (Web Speech API, hidden when unsupported), streamed profile card.
- `#/map` dashboard: map, filters, list view, side panel.
- `?axe` then `window.__runAxe()` in the console: accessibility check (dev only).

## The core flow

1. `#/` onboarding: the ramble streams into the profile card (`POST /v1/onboard/extract`). Then, on the card: the one follow-up question (`/v1/onboard/followup`), "Is this you?" lookup suggestions with their source links when `lookup_available` (`/v1/onboard/lookup`, `/v1/onboard/confirm-suggestion`), field corrections (`PATCH /v1/profile`), and the email + alert frequency step (`POST /v1/auth/magic-link`).
2. Without an email provider the link stays in the outbox. In dev builds only, the email step shows "open your confirmation link" with the `dev_link` the API returns when `CURBSIDE_DEV_LINKS=1` is set in apps/api/.env (never by default, never in production).
3. The link (`/v1/auth/verify`) redirects to `#/map?confirmed=1`: the app restores the profile from the session (`GET /v1/profile`), flies to the owner's block (about 2 s; a jump with reduced motion) and opens the inbox preview, which calls `POST /v1/alerts/send-first` and shows the returned HTML in a sandboxed frame. While that route isn't on the server (404) it says "First alert coming soon" and lists the real near-me matches. No email is ever made up.

## API contract this app expects

- `POST /v1/onboard/extract { text, language? }` streams NDJSON, one object per line: `start`, `partial` (deep-merged in order), then `final` (`profile`, `missing_fields`, `followup_question?`, `lookup_available`) or `error`. See `apps/api/src/onboarding/README.md`.
- `GET /v1/map/lawsuits?since=YYYY-MM-DD`: GeoJSON FeatureCollection; each feature's `properties` is a full shared `LawsuitRecord` (unknown fields omitted, never null) plus `approximate` and `recency_weight`, parsed with the shared `LawsuitRecordSchema`.
- Every owner request rides on the onboarding session cookie (same-origin fetch); no business id is ever put in a URL.
- `GET /v1/stats`, `GET /v1/feed/near-me`, `GET/PATCH /v1/checklist`: shapes in `apps/api/src/matching/schemas.ts` (mirrored in `src/dashboard/feed.ts`). Each header stat carries the map filter that shows the same records. Near-me items with applicability carry `check_sources`, the list each check's `source_index` counts into (Jerry's `sourcesFor`); `src/dashboard/checks.ts` links a check only through it, never through `record.sources`.
- Jerry's routes, used when the server has them and shown as "Not connected yet" on a 404: `POST /v1/alerts/send-first` (`{ status, subject, html, text }`; a 422 means nothing to send yet), `GET /v1/rules?relevant=1` (`{ rules }`), `GET /v1/programs?relevant=1` (`{ programs }`, `HelpProgramSchema` plus `notes`).
- Logic lives in hooks next to the markup, so a redesign can swap visuals without touching data: `src/lib/useEndpoint.ts`, `src/dashboard/useDashboard.ts`, `useSidePanel.ts`, `useFirstAlert.ts`, `checks.ts`, `src/onboarding/useFinish.ts`, `useProfileEdits.ts`.
