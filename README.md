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

## Run it

```bash
pnpm install
cp apps/api/.env.example apps/api/.env      # add keys you have; the API starts without any
pnpm --filter @curbside/api dev             # API on http://localhost:8787 (GET /health)
pnpm --filter @curbside/api test            # API tests, no keys or network needed
```

- Offline replay of recorded provider responses: `CURBSIDE_FIXTURES=1 pnpm --filter @curbside/api dev`. Record them with `CURBSIDE_FIXTURES=record` (needs keys).
- Provider calls so far: http://localhost:8787/dev/usage
- API details, and how to add route modules: [apps/api/README.md](apps/api/README.md).

Backfill and the web app's run steps get added here as they're built.
