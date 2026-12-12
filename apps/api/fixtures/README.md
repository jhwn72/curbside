# Fixtures

Recorded provider responses for `CURBSIDE_FIXTURES=1` (brief section 9).

- `<provider>/<operation>-<hash>.json` (`claude/`, `tavily/`, `courtlistener/`, `geocoder/`): one real provider response each, with the request that produced it. Written by the API itself in record mode; the hash covers provider, operation and the full request, so a changed prompt or parameter needs a new recording.
- `seed/<table>.json`: the public records a real run stored (lawsuits, lawsuit_sources, firms, plaintiffs, radar context stats and link checks, rule changes, help programs), exactly as the pipeline saved them. `pnpm seed` loads them into the database; in fixture mode the API loads them by itself when the database has no lawsuits. Owners' data (businesses, emails, matches, sessions) is never exported.
- `rambles/`: the made-up onboarding test rambles (plain text, brief 9): a pho restaurant on Bolsa Ave in Westminster, a nail salon in Garden Grove (name and city only, so it triggers the business lookup), a Spanish-speaking market in Santa Ana, a dental office in Irvine, and a Vietnamese-language pho shop. The owners and businesses are invented; websites use the reserved `.example` domain.

## Recording

```bash
pnpm record-fixtures                               # from the repo root; needs ANTHROPIC_API_KEY, TAVILY_API_KEY, COURTLISTENER_TOKEN
pnpm record-fixtures --skip-radar --ramble dental  # one ramble's flow only
pnpm --filter @curbside/api scan-fixtures          # before committing: fails on anything that looks like a key
```

`record-fixtures` runs, in record mode against `DATABASE_PATH`: the lawsuit radar backfill (`--months`, default 24), the rule radar, then for each ramble the whole owner flow through the real routes (onboarding extraction and geocoding, map, magic link, verify, near me with "how this applies to you", first alert rendered with `@curbside/emails`), then help programs (`--programs-city <city>` for statewide plus one city), and finally exports `seed/`. Spending caps: `--max-tavily-credits` (60), `--max-claude-usd` (2), optional per-phase `--phase-credits radar=10,rules=25`. Responses still in the database's response cache are saved without a new provider call. It ends with the same usage numbers as `GET /dev/usage`.

The offline acceptance test, `test/offline-flow.test.ts`, replays all of this with outbound network blocked.

## Rules

- Never hand-write or edit a fixture or seed file. They contain only what real Claude, Tavily, CourtListener and geocoder calls returned, and what the pipeline stored from them.
- Fixtures never contain keys: requests are recorded without headers, and `scan-fixtures` checks.
- Only the five rambles above have recorded onboarding answers. Any other text in fixture mode gets `fixture_missing`, as do the follow-up answer and the "Is this you?" lookup (both depend on what the owner types or confirms).
