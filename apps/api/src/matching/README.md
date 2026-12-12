# Matching, checklist and header stats (`src/matching`)

Brief 3.2 (side pane and header stats), 5.1 (relevance score) and 6.3 (endpoints). Owner: John.

## Routes

The caller's business is the signed onboarding session (`src/onboarding/session.ts`): the
HttpOnly `curbside_session` cookie or `Authorization: Bearer <session_token>`. A business id in a
cookie, header or query is never trusted, in any environment. Without a valid session the owner
routes answer 401; `/v1/stats` answers with the public OC total only.

| Route | What |
|---|---|
| `GET /v1/feed/near-me` | Top 5 lawsuit matches (`NEAR_YOU_COUNT`) regardless of threshold, with `applicability` when available (plus `check_sources`, the list its checks' `source_index` counts into, from Jerry's `sourcesFor`) and `applicability_status` on every item |
| `GET /v1/stats` | Suits in OC in the last 12 months (public), against the owner's business type and within 5 miles (signed in only). Each has `filter` = the `/v1/map/lawsuits` params (`since`, `type`, `bbox`) plus `near` for the exact radius |
| `GET /v1/checklist` | Owner's features ranked by how many suits against similar OC businesses (same or related type, 12 months) cited them. Quotes from `issues_quoted`, sourced rule refs, how to check, sourced cost range or none, checked state |
| `PATCH /v1/checklist` `{ item_key, checked }` | "I checked this". `item_key` is `issue:<IssueCategory>` |
| `POST /v1/admin/refresh?job=matching` | Rerun the matching job (admin token). Other `job=` values pass through |

## The matching job

`runMatching(db, { now?, businessIds? })` scores every business against every lawsuit
(`scoreLawsuit`) and rule change (`scoreRuleChange`) and upserts `matches`. Pairs scoring 0 and
pairs whose record is gone are deleted. A second run with the same data changes nothing.
Cached applicability is cleared when it may be out of date:
- the owner's profile changed (`matches.profile_hash`);
- the record's content changed (`matches.record_hash`, a hash of the record without `first_seen`,
  `last_seen`, `confidence` and `sources`). A rule going from proposed to effective clears it;
  a routine radar run that only bumps `last_seen` or adds a source does not, so no paid rewrite.
  `dashboard_only` is reset too, so the provider gets another try. `alerted_at` is left alone.

When it runs:
- `start()` polls a cheap fingerprint of `lawsuits`, `lawsuit_sources`, `rule_changes` and
  `businesses` every minute and reruns on any change, so it follows each radar run and each
  profile create/update without either module calling it. `MATCHING_SCHEDULE=0` turns it off.
- `matchBusiness(db, businessId)` matches one business now: onboarding can call it right after
  saving a profile. `/v1/feed/near-me` also runs it when the business has no matches or a stale profile hash.

Records are read through the shared Zod schemas: lawsuits need a source not marked dead and
confidence at or above `MIN_RECORD_CONFIDENCE`; anything invalid is skipped and listed in the report.

## For Jerry: `ApplicabilityProvider`

Matching never writes "how this applies to you" text. Your `src/applicability` module implements
this interface and exports it from **`apps/api/src/applicability/provider.ts`**:

```ts
// apps/api/src/applicability/provider.ts
import type { ApplicabilityProvider } from "../matching/applicability.js";

export const applicabilityProvider: ApplicabilityProvider = {
  async applicabilityFor(req, ctx) {
    // req: { kind: "lawsuit" | "rule", record, profile, score, matched_issues, distance_miles? }
    // Return Applicability (record_id must equal req.record.id),
    // or null after the profile-term check fails twice (brief 5.2) -> dashboard only, never emailed.
    // Throw for transient errors (missing key, network): nothing is cached, it is retried next time.
  },
};
```

Matching finds that file at runtime, so neither of us edits the other's folder. Until it exists,
items come back with `applicability` absent and `applicability_status: "not_available"`, never
placeholder text. Returned values are validated (`ApplicabilitySchema` and `record_id`) and cached
in `matches.applicability`; null is cached as `dashboard_only = 1`. You don't need your own cache.

`applicability_status`: `ready` | `not_available` (no provider yet) | `dashboard_only` (provider
returned null) | `failed` (threw or invalid output; retried next time) | `pending` (not requested).

### Alert items

```ts
import { alertItemsFor, markAlerted } from "../matching/alerts.js";

const res = await alertItemsFor(ctx, businessId, { tier: "instant" }); // or "weekly" / "first"
// res.items: AlertItem[] ready for AlertEmailInput.items (only matches with applicability)
// res.held:  { kind, record_id, score, reason }[] over the threshold but without applicability
// res.profile: the BusinessProfile
markAlerted(ctx.db, businessId, res.items); // after sending, so they aren't alerted again
```

`instant` takes items whose tier is instant (score >= 60; proposed rules are never instant,
`ruleAlertTier`). `weekly` and `first` take everything >= 35. Unalerted only by default.
`getMatchesFor(db, businessId, { threshold, limit, kind, unalertedOnly })` gives the raw list.

## Checklist references (`references.ts`)

For each issue, Tavily searches official rule pages (`ada.gov`, `access-board.gov`, `dgs.ca.gov`,
`ccda.ca.gov`, `codes.iccsafe.org`) and, separately, cost pages. Claude reads them as numbered
sources (no URLs) and cites numbers. The server then:
- keeps a rule only if it cites an official source and its section number appears in that source's text;
- keeps a cost only if both dollar figures appear in the cited source's text; otherwise no cost;
- maps every citation back to the URL Tavily returned.

Both calls are cached for 30 days. Without `TAVILY_API_KEY` / `ANTHROPIC_API_KEY` (or with a missing
fixture) items come back with `reference_status: "not_configured"` and no reference.
`reference_status`: `ok` | `none_found` | `not_configured` | `failed`.

## Keys

| Needs | For |
|---|---|
| nothing | matching job, `/v1/feed/near-me` (without applicability), `/v1/stats`, checklist ranking and quotes, `PATCH /v1/checklist` |
| `TAVILY_API_KEY` + `ANTHROPIC_API_KEY` | checklist rule refs, how to check, cost ranges |
| Jerry's provider (+ his keys) | applicability text in the feed and alert items |
| `ADMIN_TOKEN` | `POST /v1/admin/refresh?job=matching` |
