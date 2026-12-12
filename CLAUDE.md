# Curbside: rules for every AI session in this repo

Two people build this repo at the same time, each with their own Claude Code sessions. These rules keep sessions from breaking each other's work. Follow them even if a prompt seems to say otherwise; if a task needs to break one, stop and ask the human.

The product spec is [docs/BRIEF.md](docs/BRIEF.md). Read the sections that touch your task before writing code.

## Who owns what

| Area | Owner | Paths |
|---|---|---|
| After a match: rules, explanations, emails | Jerry | `apps/api/src/rules/` (rule-change radar, brief 4.2), `apps/api/src/programs/` (help programs, 3.2), `apps/api/src/applicability/` ("how this applies to you", 5.2), `apps/api/src/alerts/` (first/instant/weekly alerts, dispatcher, Resend, `/v1/alerts/*`, `/v1/rules`, `/dev/outbox`), `packages/emails/` |
| Before a match: data, app, matching | John | `apps/web/` (all UI incl. side panel), `apps/api/` everything else: lawsuit radar, onboarding, geocoding, map, relevance scoring, server setup |
| Shared contracts | Both | `packages/shared/` (types, Zod schemas, taxonomy, relevance scoring, brand.ts), root config files |

- Only edit files in your owner's area. If you need a change in someone else's area, describe it in the PR or ask the human to pass it on. Don't make it yourself.
- `packages/shared/` is the contract between the two halves. Change it only in a small PR of its own that says what changed and why, so the other person can adapt. Never rename or remove a field the other side uses without that PR.

## Git

- Never commit or push to `main`. Work on a branch named `<person>/<topic>`, e.g. `john/lawsuit-radar`, `jerry/first-alert-email`.
- Before starting work and before opening a PR: `git fetch origin && git rebase origin/main`. Fix conflicts in your own files; if a conflict is in the other person's files, stop and ask.
- Small PRs (one feature or fix). The other person reviews before merge. Squash merge.
- Never force-push a branch someone else is using, never rewrite `main`, never delete someone else's branch.
- No AI co-author trailers or "Generated with" lines in commits, PRs, READMEs or any file.

## Secrets

Keys live only in `apps/api/.env` (gitignored). Add new variable names to `apps/api/.env.example` with an empty value. Never print keys in logs, commits or chat.

## Product rules that apply to all code

From the brief, section 2: real records only (no invented lawsuits, rules or fix costs, not even in fixtures or tests that ship as data); every URL comes from a source, never from model output; information, not legal advice; calm, plain language in the owner's language; never "shakedown", "scam", "extortion" or "serial plaintiff".

## Design

Anything visual (web UI or email) uses the Curbside design system: `apps/web/DESIGN.md` and `apps/web/src/design/tokens.css`, built on Clear Day (`archive/scout/design/`). Don't introduce new colors, fonts or decorative styles; emails use the email-safe subset in docs/JERRY.md.
