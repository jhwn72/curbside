# @curbside/api

Hono + SQLite + Zod backend. Spec: [docs/BRIEF.md](../../docs/BRIEF.md) section 6.

## Run

```bash
cp apps/api/.env.example apps/api/.env   # keys optional; fill in what you have
pnpm --filter @curbside/api dev          # http://localhost:8787, restarts on save
pnpm --filter @curbside/api test         # vitest, no network, no keys
pnpm --filter @curbside/api typecheck
```

The server starts with no keys. `GET /health` lists which key names are missing; a route that needs a missing key answers 503 `provider_not_configured`.

## Layout

```
src/
  index.ts          entry: env → db → discover modules → serve
  app.ts            Hono app: CORS, ctx middleware, /health, error mapping
  context.ts        AppContext (env, db, claude, tavily, geocoder, providers)
  modules.ts        RouteModule + discovery of src/*/routes.ts
  env.ts            Zod-validated environment
  db/               better-sqlite3, SQL migrations
  lib/
    provider.ts     cache + usage log + fixtures for every provider call
    claude.ts       structured output via tool use (streaming, Zod, retry once)
    tavily.ts       search / extract / crawl
    sources.ts      numbered-sources helper
    geocoder.ts     Nominatim or Geocodio, cached forever
    http.ts         validate(), sendJson(), requireAdmin, error mapping
  dev/routes.ts     GET /dev/usage
  map/routes.ts     GET /v1/map/lawsuits
  onboarding/       extract (NDJSON stream), follow-up, business lookup, profile, magic links (see its README)
test/               vitest, mocked transports
fixtures/           recorded provider responses (CURBSIDE_FIXTURES)
```

## Adding routes (how Jerry's modules plug in)

Put a `routes.ts` in your folder. The server finds every `src/<folder>/routes.ts` at startup and mounts it at `/`, so nobody edits a shared list. Write full paths in the router.

```ts
// apps/api/src/alerts/routes.ts
import { Hono } from "hono";
import { z } from "zod";
import { defineModule, type AppEnv } from "../modules.js";
import { validate, requireAdmin } from "../lib/http.js";

const router = new Hono<AppEnv>()
  .get("/v1/alerts/preview", validate("query", z.object({ kind: z.enum(["instant", "weekly"]) })), async (c) => {
    const { db, claude, tavily, env } = c.get("ctx");
    const { kind } = c.req.valid("query");
    return c.json({ kind });
  })
  .get("/dev/outbox", (c) => c.json(c.get("ctx").db.prepare("SELECT * FROM emails ORDER BY created_at DESC").all()));

export default defineModule({
  name: "alerts",
  router,
  // Optional: start jobs (node-cron etc.). Runs after the server mounts modules; skipped in tests.
  start: (ctx) => { /* schedule the weekly summary */ },
});
```

`src/rules/routes.ts` works the same way (`/v1/rules`). Folders without a `routes.ts` (e.g. `src/applicability/`) are plain libraries: import them from a module.

In tests, build an app with fake providers:

```ts
import { createApp } from "../src/app.js";
import { testContext, fakeClaude, toolReply } from "../test/helpers.js";
const ctx = testContext({}, { claudeTransport: fakeClaude([toolReply("my_tool", {...})]).transport });
const res = await createApp(ctx, [myModule]).request("/v1/alerts/preview?kind=weekly");
```

### Tables of your own

Add migrations to `src/<folder>/migrations/NNN_name.sql`. They run after the core migrations (`src/db/migrations`), folders alphabetically, files by name, each once (tracked in `schema_migrations` as `<folder>/<file>`). Never edit a merged migration; add a new one. The core schema already has `rule_changes`, `matches`, `emails` and `checklist_state` (see `src/db/migrations/001_init.sql`); if one needs a column, ask John or add an `ALTER TABLE` migration in your folder.

## Database

SQLite through **better-sqlite3**, with hand-written SQL migrations instead of Drizzle. Why: it is synchronous and fast, queries are plain SQL anyone can read, there is no codegen step, and `json_each()` handles the JSON columns (issues, sources). File: `apps/api/data/curbside.sqlite` (gitignored), or `DATABASE_PATH`. Delete the file to start over.

Tables (brief 6.2): `businesses`, `lawsuits`, `lawsuit_sources`, `firms`, `plaintiffs`, `rule_changes`, `matches`, `emails`, `checklist_state`, `source_cursors`, `geocode_cache`, `usage`, plus `cache` (provider responses) and `schema_migrations`.

## Provider calls

Every call to Claude, Tavily or the geocoder goes through `ProviderRuntime` (`src/lib/provider.ts`), which gives each caller three things:

- **Response cache.** Keyed by a SHA-256 of provider + operation + request. A repeat within `CACHE_TTL_HOURS` (default 24) makes zero provider calls. Per call: `ttlHours: 0` (no cache) or `null` (forever).
- **Usage log.** One `usage` row per call with `source` = `live`, `cache` or `fixture`, tokens and Tavily credits. `GET /dev/usage` shows totals and `provider_calls` (live calls only).
- **Fixtures.** `CURBSIDE_FIXTURES=record` calls live and saves each response to `fixtures/<provider>/<operation>-<hash>.json`. `CURBSIDE_FIXTURES=1` replays only from those files and never touches the network; a missing fixture is a 503 `fixture_missing`. Fixtures hold only what real providers returned (brief 9).

For a new provider (CourtListener, Resend), wrap the request the same way: `ctx.providers.call({ provider, operation, request, live })`.

### Claude

```ts
const { data } = await ctx.claude.structured({
  model: MODELS.sonnet,                         // claude-sonnet-5-5; MODELS.haiku = claude-haiku-5-5
  system: "…",
  prompt: "…",                                  // or messages: [...]
  tool: { name: "record_profile", description: "…", schema: ProfileSchema },  // a z.object
  onPartial: (snapshot) => { /* growing tool-input JSON while streaming */ },
  effort: "low",                                // optional
});
```

Always streams, with `eager_input_streaming` on the tool, so `onPartial` sees fields as Claude writes them. `tool_choice` is `auto` (these models reject forced tool choice) and the system prompt tells Claude to answer only with the tool. Output is Zod-validated; on a missing, cut-off or invalid tool call it retries once, sending the validation error back as a `tool_result`, then throws `StructuredOutputError` (502). A refusal throws `ClaudeRefusalError`. Sonnet calls turn on the server-side refusal fallback (`fallbacks: "default"`); `CLAUDE_FALLBACKS=0` turns it off. On cache or fixture hits `onPartial` gets the final value once.

### Numbered sources

The model never writes a URL. Sources go in as numbered blocks without URLs; the model returns numbers; the server maps them back and rejects unknown ones.

```ts
import { numberSources, fromTavilyResult, sourceIndexes } from "../lib/sources.js";

const numbered = numberSources(search.results.map(fromTavilyResult));
const Out = z.object({ summary: z.string(), source_indexes: sourceIndexes() })
  .refine((o) => numbered.allKnown(o.source_indexes), "cite only the numbered sources");  // bad numbers trigger the retry
const { data } = await ctx.claude.structured({ model: MODELS.sonnet, prompt: `${numbered.text}\n\n…`, tool: { name: "summarize", description: "…", schema: Out } });
const sources = numbered.resolve(data.source_indexes);   // [{ title, url, publisher, published_at }]
```

### Tavily

`ctx.tavily.search(query, opts)`, `.extract(urls, opts)` (max 20 URLs), `.crawl(url, opts)`. Options use the `@tavily/core` camelCase names (`topic`, `timeRange`, `includeDomains`, `maxResults`, `extractDepth`, `chunksPerSource`, …).

### Geocoder

`ctx.geocoder.geocode(address)` → `{ lat, lng, display_name, provider }` or `null`. Sends only the address. Results, including "not found", are stored in `geocode_cache` forever by normalized address. Default Nominatim at 1 request per second with a generic user agent; `GEOCODER=geocodio` + `GEOCODIO_API_KEY` for a keyed provider.

## Routes so far

| Route | What |
|---|---|
| `GET /health` | ok, fixture mode, missing key names, mounted modules |
| `GET /v1/map/lawsuits?bbox=minLng,minLat,maxLng,maxLat&type=a,b&issue=x,y&since=YYYY-MM-DD` | GeoJSON FeatureCollection of lawsuits with coordinates and at least one live source; `approximate: true` for city-level records; `recency_weight` for the heat layer |
| `POST /v1/onboard/extract` | NDJSON stream of field-level BusinessProfile partials, then `final` ([wire format](src/onboarding/README.md)) |
| `POST /v1/onboard/followup` | the single follow-up answer → updated profile |
| `POST /v1/onboard/lookup`, `POST /v1/onboard/confirm-suggestion` | "Is this you?" suggestions from Tavily (name + city only), applied only when the owner confirms |
| `GET/PATCH /v1/profile` | the signed-in owner's profile; corrections |
| `POST /v1/auth/magic-link`, `GET /v1/auth/verify?token=` | single-use email link; outbox without Resend |
| `GET /v1/feed/near-me`, `GET /v1/stats`, `GET/PATCH /v1/checklist`, `POST /v1/admin/refresh?job=matching` | matching, header stats and checklist; see [src/matching/README.md](src/matching/README.md) |
| `GET /dev/usage[?since=ISO]` | provider calls by provider and source (off when `NODE_ENV=production`) |

Admin routes: put `requireAdmin` in front (`Authorization: Bearer $ADMIN_TOKEN`; closed when unset).
