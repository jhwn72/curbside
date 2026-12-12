# Dev recordings (optional, dev only)

The onboarding screen shows a "Dev only: replay a recorded stream" panel when this folder has at least one `*.ndjson` file. Each file must be a real response from `POST /v1/onboard/extract`, saved as it streamed:

```bash
curl -sN -X POST localhost:8787/v1/onboard/extract -H 'content-type: application/json' -d '{"text":"..."}' > apps/web/dev-recordings/pho-westminster.ndjson
```

Recordings are never bundled into production builds. Don't hand-write or edit them (brief section 2: real records only).
