# Fixtures

Recorded provider responses for `CURBSIDE_FIXTURES=1` (brief section 9).

- Files are written by the API itself in record mode: `CURBSIDE_FIXTURES=record pnpm --filter @curbside/api dev` (needs real keys), then run the flow. Each provider call saves `<provider>/<operation>-<hash>.json` with the request and the real response.
- In replay mode (`CURBSIDE_FIXTURES=1`) the API reads only these files and never calls a provider. A call with no recording fails with `fixture_missing`.
- Never hand-write or edit a fixture. They contain only what real Claude, Tavily, CourtListener and geocoder calls returned.
- `rambles/` holds the made-up onboarding test rambles (plain text, brief 9): a pho restaurant on Bolsa Ave in Westminster, a nail salon in Garden Grove (name and city only, so it triggers the business lookup), a Spanish-speaking market in Santa Ana, a dental office in Irvine, and a Vietnamese-language pho shop. The owners and businesses are invented; websites use the reserved `.example` domain. Record one live extraction per ramble with `CURBSIDE_FIXTURES=record pnpm --filter @curbside/api script scripts/record-rambles.ts` (needs `ANTHROPIC_API_KEY`).
