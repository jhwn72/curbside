# Curbside

Helps small businesses in Orange County get accessible before a drive-by accessibility lawsuit. Spec: [docs/BRIEF.md](docs/BRIEF.md).

## Start here

1. Read [docs/WORKFLOW.md](docs/WORKFLOW.md) (how we work without overwriting each other) and [CLAUDE.md](CLAUDE.md) (who owns what).
2. Clone and branch:
   ```bash
   git clone https://github.com/jhwn72/curbside.git && cd curbside
   git switch -c jerry/first-alert-email
   ```
3. Shared data types: `packages/shared/src/types.ts`. Jerry's area: `packages/emails/` and `apps/api/src/alerts/` (see its README).
4. Keys go in `apps/api/.env` (copy `apps/api/.env.example`). Never commit it.

Setup commands (pnpm install, backfill, fixtures, run) get added here as the app is built.
