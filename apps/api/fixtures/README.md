# Fixtures

Recorded provider responses for `CURBSIDE_FIXTURES=1` (brief section 9).

- Files are written by the API itself in record mode: `CURBSIDE_FIXTURES=record pnpm --filter @curbside/api dev` (needs real keys), then run the flow. Each provider call saves `<provider>/<operation>-<hash>.json` with the request and the real response.
- In replay mode (`CURBSIDE_FIXTURES=1`) the API reads only these files and never calls a provider. A call with no recording fails with `fixture_missing`.
- Never hand-write or edit a fixture. They contain only what real Claude, Tavily, CourtListener and geocoder calls returned.
- `rambles/` will hold the made-up onboarding test rambles (plain text).
