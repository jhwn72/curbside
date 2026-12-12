# Curbside

Helps small businesses in Orange County get accessible before a drive-by accessibility lawsuit. Spec: [docs/BRIEF.md](docs/BRIEF.md).

## Start here

1. Read [docs/WORKFLOW.md](docs/WORKFLOW.md) (how we work without overwriting each other) and [CLAUDE.md](CLAUDE.md) (who owns what). Jerry: also [docs/JERRY.md](docs/JERRY.md).
2. Needs git, Node 20+ and pnpm 9 (`npm install -g pnpm@9`).
3. Clone and branch:
   ```bash
   git clone https://github.com/jhwn72/curbside.git && cd curbside
   git switch -c jerry/rule-radar
   ```
4. Shared data types: `packages/shared/src/types.ts`.
5. Keys go in `apps/api/.env` (copy `apps/api/.env.example`). Never commit it.

Setup commands (pnpm install, backfill, fixtures, run) get added here as the app is built.
