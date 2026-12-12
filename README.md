# Curbside

Curbside helps small businesses in Orange County fix accessibility problems before a drive-by lawsuit does it for them. An owner describes their business in their own words; Curbside maps the real ADA lawsuits and rule changes near them and emails a plain-language alert about the ones that apply.

Spec: [docs/BRIEF.md](docs/BRIEF.md).

## Prerequisites

- git, Node 20 or newer, and pnpm 9 (`npm install -g pnpm@9`)
- For live data only: an Anthropic API key, a Tavily API key and a CourtListener token. Offline fixture mode needs none of them.

## Quick start: offline, no keys

Everything below runs on recorded real responses (fixture mode) with no network calls to Claude, Tavily, CourtListener or the geocoder. Only the map's background tiles (OpenFreeMap) load from the internet, in the browser; without a connection the lawsuits and your business still show on a blank map.

```bash
git clone https://github.com/jhwn72/curbside.git && cd curbside
pnpm install
CURBSIDE_FIXTURES=1 CURBSIDE_DEV_LINKS=1 pnpm api   # API on http://localhost:8787, seeds the empty database from fixtures/seed
```

In a second terminal:

```bash
pnpm web                          # web app on http://localhost:5173
```

Then open http://localhost:5173 and walk the flow:

1. **Onboarding.** Paste one of the test rambles from [apps/api/fixtures/rambles/](apps/api/fixtures/rambles/) (in fixture mode only these five have recorded answers). The profile card fills in as it streams.
2. **Email.** Enter any address. Without an email provider the link stays in the outbox, and with `CURBSIDE_DEV_LINKS=1` (local development only, never on a server others can reach) the dev build shows "open your confirmation link".
3. **Map.** The link confirms the email and opens the map, which flies to the business and shows the real lawsuits around it, with sources.
4. **First alert.** The inbox preview opens with the first alert. Until `POST /v1/alerts/send-first` is on the server it shows the real near-me matches instead.

## Live mode, with keys

```bash
cp apps/api/.env.example apps/api/.env
scripts/set-key.sh ANTHROPIC_API_KEY      # copy the key first: saves it from the clipboard (macOS) without printing it
scripts/set-key.sh TAVILY_API_KEY
scripts/set-key.sh COURTLISTENER_TOKEN
```

On Linux or Windows, paste the values into `apps/api/.env` by hand. Never commit that file.

Fill the database, either from the recorded snapshot (free, instant) or with a real backfill (costs credits, takes a while because CourtListener allows about one request every 14 seconds):

```bash
pnpm seed                         # load the recorded lawsuits, rule changes and help programs
pnpm backfill --months 24         # or: run the lawsuit radar over 24 months for every OC city
```

Then run `pnpm api` and `pnpm web` as above (without `CURBSIDE_FIXTURES=1`), and any ramble works. Provider calls, cache hits and fixture hits are listed at http://localhost:8787/dev/usage.

## Fixture mode

- `CURBSIDE_FIXTURES=1` replays only what real providers returned, from `apps/api/fixtures/<provider>/<operation>-<hash>.json`. A request with no recording fails with `fixture_missing` instead of reaching the network. On an empty database the API first loads `apps/api/fixtures/seed/` (the public records of a real run: lawsuits and their sources, firms, plaintiffs, rule changes, help programs).
- `CURBSIDE_FIXTURES=record` calls providers live (or uses the response cache) and saves every response as a fixture.
- `pnpm record-fixtures` (needs all three keys) runs the real pipeline in record mode: the lawsuit radar backfill, the rule radar, the full onboarding → map → email → near me → first alert flow for every test ramble, and the help programs, then writes `fixtures/seed/`. It stops before a live call would pass `--max-tavily-credits` (default 60) or `--max-claude-usd` (default 2), and prints what it used. Responses still in the database's cache cost nothing.
- `pnpm --filter @curbside/api scan-fixtures` checks the fixtures for keys and tokens before you commit them.
- Never write or edit a fixture or seed file by hand (brief section 2: real records only).

Matches depend on today's date (recent lawsuits count for more), so weeks after a recording a fixture-mode alert can pick a match that has no recorded "how this applies to you" yet. It then stays on the dashboard without that text. Record again to refresh.

## Tests

```bash
pnpm test         # every package: API, shared, web, emails. No keys, no network.
pnpm typecheck
```

`apps/api/test/offline-flow.test.ts` is the fixture-mode acceptance check: a fresh database seeded from fixtures, all outbound connections blocked, each test ramble through onboarding, map, email confirmation, near me and the first alert.

## Repo layout

```
apps/api        Hono + SQLite backend: radars, onboarding, matching, alerts, fixtures/   (README inside)
apps/web        Vite + React app: onboarding, map dashboard, inbox preview               (README inside)
packages/shared types, Zod schemas, issue taxonomy, relevance scoring
packages/emails alert email templates
docs/           BRIEF.md (spec), WORKFLOW.md (how we work), JERRY.md (Jerry's half)
```

## Team docs

- [docs/WORKFLOW.md](docs/WORKFLOW.md): branches, PRs and how two people build at once without overwriting each other.
- [CLAUDE.md](CLAUDE.md): who owns which folders, and the rules every AI session follows.
- [docs/JERRY.md](docs/JERRY.md): plugging rules, programs, applicability and emails into the API.
- [apps/api/README.md](apps/api/README.md): routes, provider layer, cache, fixtures, adding modules.
- [apps/web/README.md](apps/web/README.md) and [apps/web/DESIGN.md](apps/web/DESIGN.md): the web app and its design system.

## Public deployment (Vercel)

Web app and API in one Vercel project (`curbside`, Hobby plan). Deploys come from the CLI, not from Git pushes, because the deployment ships a seed database that isn't in the repo.

```bash
scripts/vercel-seed.sh path/to/curbside.sqlite   # public tables only -> apps/api/seed/curbside.sqlite
scripts/vercel-env.sh path/to/apps/api/.env       # once: keys to Vercel (prints names + last 4 only)
vercel deploy                                     # preview; add --prod for the public URL
```

- `scripts/vercel-build.mjs` (the Vercel build command) writes `.vercel/output`: the web app as static files and the API as one Node function (`src/vercel.ts`) behind `/v1/*` and `/health`. `/dev/*` is 404.
- Each function instance copies the seed to `/tmp` and writes there. The owner's profile also travels in a signed cookie (`src/onboarding/snapshot.ts`), so a new instance can pick up where another left off. Checklist ticks and the outbox stay per instance.
- No background jobs run on Vercel. To refresh data, run the radar locally, then seed and deploy again.
- Routes that spend Claude or Tavily credits are rate limited per IP and per day (`src/lib/ratelimit.ts`). Also set a spend limit on the Anthropic workspace.
