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

## Email design (use our design system)

Curbside's design system is Clear Day, re-colored for Curbside. The source of truth is `apps/web/src/design/tokens.css` and `apps/web/DESIGN.md` (being upgraded to v1.0 in the redesign PR; re-read it after that merges). The original approved boards are in `archive/scout/design/canvas/` and the system doc in `archive/scout/design/DESIGN.md`.

Email clients (Gmail, Outlook) don't support CSS variables, blur/glass or web fonts, so emails use the email-safe subset, inlined (React Email handles inlining):

| Role | Hex |
|---|---|
| Page background | `#F3EEE6` |
| Card | `#FFFBF5`, radius 28px on clients that support it |
| Text | `#14233C`; secondary `#3B4A61`; captions `#536178` |
| "You" accent (their business, their checklist) | teal `#0F766E` fill, `#0B5F59` as text |
| Recent suits | amber `#F5A524` fill/outline only, `#8A5300` as text |
| Hairlines | `rgba(20,35,60,.12)` |

- No red anywhere. Calm, not alarming: no warning icons, no all-caps urgency.
- System font stack, body 17px+, line-height 1.55, buttons as navy pills (`#14233C` fill, `#FFFBF5` text, 48px+ tall).
- Sources as numbered citation chips next to the sentence they support, like the web app's cited cards.
- Single column, max width ~600px, readable on a phone first.
