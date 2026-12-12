# Jerry's part: everything after a match

John's side finds lawsuits, builds the owner's profile and scores each lawsuit against it. Your side takes it from there, and also runs its own data pipeline for rule changes.

| What | Folder | Brief section |
|---|---|---|
| Rule-change radar: Tavily finds CA code changes, bills, DOJ guidance, OC city programs; Claude extracts `RuleChange` records with sources | `apps/api/src/rules/` | 4.2 |
| Help programs: IRS Form 8826 credit, IRC §190, CASp, CCDA, city grants, only with a current official page | `apps/api/src/programs/` | 3.2 "Help that exists" |
| "How this applies to you": Claude writes `Applicability` for each match, with the profile-term check and one retry | `apps/api/src/applicability/` | 5.2 |
| Emails: first alert, instant, weekly (React Email), Resend sending, `/dev/outbox` fallback, one-per-day cap, Monday job | `packages/emails/`, `apps/api/src/alerts/` | 3.3 |

## The handoff

- **You receive** from John: `BusinessProfile`, `LawsuitRecord` and a relevance score (`packages/shared/src/types.ts`).
- **You produce**: `RuleChange` records, `Applicability` text, and the emails (`AlertEmailInput` is the email input).
- **The UI is John's.** You expose data through API routes (`/v1/rules`, `/v1/alerts/*`) and he renders it.
- Need a change to `packages/shared`? Make a small PR with only that change and tell John.

## Rules that bite in your area

- Every URL comes from a Tavily or official source, never from Claude's output: send sources as numbered blocks, have Claude return indices, map them back to URLs in code.
- Never invent records, even for testing. Rule changes from your radar are real, so test emails against those first.
- Never "you are in violation" or "you will be sued". Calm, 6th grade, in the owner's language.
- Only passed, effective or open-program rule changes trigger instant alerts; proposed ones say "Proposed, not law yet".

## Plugging into the API server (landed Dec 12)

The server is on main (PR #2). Read `apps/api/README.md`. Short version: create `apps/api/src/<your folder>/routes.ts` that default-exports `defineModule({ name, router, start? })`; it is mounted automatically at startup, so you never edit John's files. Write full paths in your router (`/v1/alerts/send-first`, `/v1/rules`, `/dev/outbox`). Your folder can ship its own `migrations/*.sql`. Use the clients in `apps/api/src/lib/` for Claude, Tavily and numbered sources: they give you caching, the usage log and fixture mode for free. Shared schemas and scoring (PR #1) are in `packages/shared`.
