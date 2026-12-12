# Lawsuit radar: sources (research notes, 2026-12-12)

What was checked, how, and what it means for the radar. Everything here was verified on 2026-12-12 with live calls (unauthenticated CourtListener requests, `tvly search` / `tvly extract`). Things that could not be verified without a key are marked **unverified**.

## 1. CourtListener (Free Law Project), build first

### Endpoints and auth
- Base: `https://www.courtlistener.com/api/rest/v4/`.
- Auth: header `Authorization: Token <COURTLISTENER_TOKEN>` (the word `Token`, a space, the key). Token from https://www.courtlistener.com/profile/api-token/.
- **Search and dockets now require auth.** Live checks without a token: `GET /search/?q=...` → `401 {"detail":"Authentication credentials were not provided."}` (`www-authenticate: Bearer realm="api"`); same for `/dockets/?court=cacd`. `GET /courts/cacd/` → 200 (court metadata is open). So nothing useful runs until `COURTLISTENER_TOKEN` exists.
- Docs read: `/help/api/rest/`, `/help/api/rest/search/`, `/help/api/rest/pacer/`, `/help/search-operators/`.

### Rate limits (the main constraint)
- Default authenticated limits: **5 requests/minute, 50/hour, 125/day**, rolling windows, all applied at once. A Free Law Project membership raises them. There is a usage endpoint with its own throttle (`/help/api/rest/v4/api-usage`).
- Consequence: a 24-month backfill cannot fetch per-docket parties, attorneys and complaint text for every case in one day. The adapter keeps a persistent request log and spaces calls (12 s apart, stops at the hourly/daily cap) and resumes from its cursor on the next run. Limits are env-configurable (`COURTLISTENER_PER_MINUTE`, `_PER_HOUR`, `_PER_DAY`) for when a membership is in place.

### Filtering Central District of California, ADA public accommodation, Orange County
- Court id: `cacd` (citation `C.D. Cal.`), confirmed via open `GET /courts/cacd/`.
- Nature of suit, exact string as shown on real CACD docket pages (checked on *John Ho v. Hamilton Properties HB, LLC*, 8:25-cv-01287): **`446 Civil Rights: Americans with Disabilities - Other`**. Cause on the same docket: `42:12101 Americans With Disabilities Act`. NOS 445 is ADA employment; exclude it.
- Orange County = CACD **Southern Division (Santa Ana)**. Its civil docket numbers start with **`8:`** (e.g. `8:25-cv-02181`, `8:25-cv-01627`, `8:25-cv-01193`, all seen live). `2:` is Western Division (LA), `5:` Eastern (Riverside). The adapter filters on the `8:` prefix client-side (always) and also tries it in the query.
- Search API (`/search/`) takes the same GET params as the website search; fields from the operators page: `court_id`, `suitNature`, `docketNumber`, `dateFiled` (for RECAP: "the date the case was initiated"), `caseName`, `party`, `attorney`, `firm`, `cause`. Range syntax `dateFiled:[2024-12-01 TO 2026-12-12]`. `type=d` returns one hit per docket (no per-document duplicates). Results paginate with `cursor` (`next` URL). `order_by=dateFiled desc`.
- Query used: `type=d&order_by=dateFiled desc&q=court_id:cacd AND suitNature:"446 Civil Rights: Americans with Disabilities - Other" AND dateFiled:[FROM TO TO]`. **Unverified** (needs token): whether `docketNumber:8*` works as a server-side prefix filter, and the exact result field list for `type=d` in v4. The parser accepts both camelCase search fields and snake_case docket fields and ignores the rest.

### Filed date, parties, attorneys, location
- Filed date: `dateFiled` in search results (`date_filed` on `/dockets/{id}/`).
- Parties: `caseName` is "Plaintiff v. Defendant". Exact roles: `GET /parties/?docket={id}&filter_nested_results=True` (party_types give plaintiff/defendant; nested attorneys with firm name and address). 1 request per docket.
- Attorneys: `GET /attorneys/?docket={id}&filter_nested_results=True`. The plaintiff's attorney block on the docket page includes the firm name and firm address (e.g. a North Tustin firm on 8:25-cv-01287).
- **Defendant location is not in docket metadata.** The defendant is often a property-owning LLC, not the storefront. The business address appears in the complaint (document 1). Complaint text is available only when someone bought it into RECAP: `GET /recap-documents/?docket_entry__docket={id}&document_number=1` → `plain_text`, `is_available`. 1 request per docket, often empty.
- Therefore: a CourtListener docket becomes a record only when a city can be sourced (complaint text in RECAP, or a news/tracking source that names the case). Otherwise it is kept as a pending candidate (counted in the run report, never shown). No address guessing from the defendant's name.
- Source URL for docket records: `https://www.courtlistener.com{docket_absolute_url}`. Note: plain `curl` of docket HTML pages gets **403 from CloudFront** (bot protection), so the link checker treats CourtListener docket URLs as live when the docket was just returned by the authenticated API, instead of dropping them.

## 2. Tavily news search

Ran ~25 real searches (`tvly search`, `topic=news` and `general`, `start_date=2024-12-01`). Findings:

- **Generic English news queries return few OC-specific suits.** Most hits are big-ticket stories (the In-N-Out San Bernardino verdict, Dec 2026), aggregate stories, or unrelated lawsuits sharing a city name (Westminster MD/CO). Triage must check OC + accessibility + a named business.
- **Productive English sources:** LA Times (April 2026 series on an O.C. law firm filing thousands of ADA suits, and "seven professional plaintiffs" follow-up), Patch and Disability Scoop ("1,800 lawsuits" story, May 2026), Long Beach Post (bar owners' counter-suit; Long Beach is LA County, triage drops it), Courthouse News, Daily Journal ("self-checkout restrictions" Oct 2026). Voice of OC, OC Register, Daily Pilot returned no specific accessibility-suit stories for 2025-26 in these runs.
- **Korean (best non-English coverage):** koreadaily.com ("장애인 소송 비즈니스…1명이 1800건 제기", 2026-04-27), koreatimes.com (article 1605895: CACD received ~250 ADA suits in one month; names Korean-owned businesses), knewsla.com (2026-11-16, a plaintiff's 23 records against Korean businesses, names businesses and a firm). Most named businesses are in LA County (Koreatown, Pomona, Bell Gardens, Rowland Heights), so OC filtering matters. Queries: `장애인 소송 오렌지카운티 업소 ADA`, `장애인 공익소송 한인 업주 피소`.
- **Spanish:** univision.com KMEX ("Demandan a varios comerciantes de California por no tener ins…"), infobae ("Un hombre ha presentado más de 1.800 demandas…", 2026-04-28), telemundo52.com (In-N-Out verdict). laopinion.com mostly older or unrelated. Queries: `demanda ADA discapacidad negocio Orange County`, `demandas Ley ADA Santa Ana negocios`.
- **Vietnamese:** nguoi-viet.com, vietbao.com, saigonnhonews.com, viendongdaily.com searched with `kiện ADA người khuyết tật tiệm` and `vụ kiện ADA Westminster Garden Grove`: **no OC accessibility-suit stories found** in these runs (closest: an LA $38M housing-accessibility settlement). Kept in the query set with low result caps so new coverage is picked up; expect zero most runs.
- Per-city queries ("ADA lawsuit {city}", "accessibility lawsuit {city} business") for the 34 OC cities run as `topic=news` with `start_date` = source cursor. They are cheap but mostly empty; the run report shows per-query hit counts so they can be pruned.
- Use `include_raw_content: "markdown"` on search so extraction rarely needs a separate `extract` call.
- Avoid `web.archive.org` copies of paywalled articles as sources (seen for the LA Times piece); prefer the publisher URL. The adapter drops archive and social (facebook/instagram/youtube) URLs as sources.

## 3. Tavily on tracking sites and firm blogs

- `include_domains`: `adatitleiii.com` (Seyfarth Shaw ADA Title III blog: annual and mid-year federal filing counts, e.g. 8,667 federal Title III suits in 2025, California consistently a top state), `jdsupra.com` (mirrors defense-firm newsletters), `courthousenews.com`, `dailyjournal.com`, `natlawreview.com`, `law360.com` (paywalled, snippets only), plus OC/SoCal defense-firm blogs that name active filers and cases: `nklegal.com`, `scottwu.com`, `skylinebusinesslaw.com`, `feherlawfirm.com`, `karlinlaw.com`, `ada.jeffer.com`.
- These mostly give trends, active firms and targeted issues, rarely a specific OC business. Extraction returns zero records for trend pieces; that is expected. Firm names mentioned here are not turned into counts: counts come from records only.
- **Public docket mirrors:** `dockets.justia.com` has a browse page for CACD NOS 446 and individual `8:` dockets (seen in search results), but `tvly extract` **failed to fetch** both the docket and browse pages, and the terms page did not load. Not used beyond search snippets; do not crawl it. PacerMonitor/UniCourt prohibit automated access; not used.

## 4. CCDA (California Commission on Disability Access), context only, no pins

Pages on dgs.ca.gov extract cleanly as markdown tables (`tvly extract` checked):
- "State and Federal Complaints and Demand Letters Report for {2024,2025,2026}":
  `https://www.dgs.ca.gov/CCDA/Resources/Page-Content/California-Commission-on-Disability-Access-Resources-List-Folder/State-and-Federal-Complaints-and-Demand-Letters-Report-for-2025` (quarterly counts: state court / federal court / neither, complaints vs demand letters; e.g. Jan-Mar 2025: 678 state, 99 federal, 118 neither, 895 total).
- "Top Ten Alleged Construction-Related Disability Access Violations {period}" (e.g. July-December 2025: #1 parking 668, #2 counters/tables/seating 631, #3 exterior path of travel). Statewide only; based on complaints attorneys must send CCDA under Civil Code §55.32.
- Annual report PDFs (`/-/media/Divisions/CCDA/...ANNUAL-REPORT.pdf`, 2022-2025) have more breakdowns; not parsed yet.
- No county-level breakdown on the HTML pages. Used for statewide context and checklist ranking only. Parsed deterministically from the tables (no model involved).
- Discovery: `tvly search` with `include_domains=dgs.ca.gov` for "Top Ten Alleged Construction-Related" and "Complaints and Demand Letters Report".

## 5. State court

OC Superior Court has no free bulk API and its portal terms don't allow scraping. Not touched. State suits enter only when a news or tracking source names them (CCDA's numbers show ~3/4 of construction-related complaints are filed in state court, so federal dockets undercount; the UI should say so).

## 6. What this means for data volume

Honest expectation for a first backfill: CourtListener will find many `8:` NOS-446 dockets, but only those with a sourced city become records (complaint in RECAP, or named in news). News adds a handful of OC records. Thin data shows as thin.

## 7. Running the radar

```bash
pnpm backfill --months 24                                   # from the repo root
pnpm --filter @curbside/api radar refresh --months 1        # what the 6-hour job runs
pnpm --filter @curbside/api radar refresh --sources ccda    # one source
pnpm --filter @curbside/api radar refresh --collect-only    # adapters only, no Claude, nothing saved
pnpm --filter @curbside/api test                            # radar tests: apps/api/test/radar.test.ts
```

`POST /v1/admin/refresh?job=lawsuits[&months=][&sources=]` (header `Authorization: Bearer $ADMIN_TOKEN`) runs the same job; it lives in `routes.ts` and is mounted automatically. Other `job=` values fall through to the next module (Jerry's rule radar). While the server runs, the job repeats every 6 hours (`RADAR_SCHEDULE=0` turns that off). Records go to the core `lawsuits`, `lawsuit_sources`, `firms`, `plaintiffs` and `source_cursors` tables; CCDA stats and link-check history to `radar_context_stats` and `radar_link_checks` (`src/radar/migrations`). Claude, Tavily and CourtListener calls all go through `ProviderRuntime`, so they are cached, logged in `usage` and replayable with `CURBSIDE_FIXTURES`.

Live-checked on 2026-12-12 without API keys (via `RADAR_SEARCH=tvly-cli`):
- CCDA: 116 context stats parsed from dgs.ca.gov (top-ten violation tables and complaint counts).
- Tavily news + tracking, `--collect-only`, 24 months: 126 candidates from 47 queries before the keyword prefilter; most are not OC accessibility suits (In-N-Out verdict coverage, employment suits, LA County stories), which is what the Haiku triage step is for.
- CourtListener: request shapes unit-tested; live calls return 401 until `COURTLISTENER_TOKEN` is set.
