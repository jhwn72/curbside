# Curbside web app

Vite + React + TypeScript + Tailwind v4 + MapLibre GL. Design rules: [DESIGN.md](DESIGN.md).

```bash
pnpm --dir apps/web dev
```

Runs on http://localhost:5173 and proxies `/v1` and `/dev` to the API at `http://localhost:8787` (set `CURBSIDE_API_URL` to change it). Without the API running, every screen shows an honest "server isn't running" state; nothing is faked.

- `#/` onboarding: text or voice (Web Speech API, hidden when unsupported), streamed profile card.
- `#/map` dashboard: map, filters, list view, side panel.
- `?axe` then `window.__runAxe()` in the console: accessibility check (dev only).

## API contract this app expects

- `POST /v1/onboard/extract { text, language? }` streams NDJSON (or SSE `data:` lines), one object per line: `{"type":"partial","profile":{...}}`, then `{"type":"final","profile":{...},"missing_fields":[...],"followup_question":"..."}`, or `{"type":"error","message":"..."}`. Partials are deep-merged in order.
- `GET /v1/map/lawsuits?since=YYYY-MM-DD` returns a GeoJSON FeatureCollection whose feature `properties` are `LawsuitRecord`s and whose geometry is the record's point (city centroid for `location_precision: "city"`).
- `GET /v1/stats?type=` is read as `{ total_12mo, same_type_12mo?, within_5mi? }` (to confirm).
- `/v1/feed/near-me` (`{ items: AlertItem[] }` or an array), `/v1/checklist` (`{ items }`), `/v1/rules?relevant=1` (`{ rules }` or an array). A 404 shows "Not connected yet".
