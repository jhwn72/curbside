# Lawsuit radar: sources (research notes, 2026-12-12)

What was checked, how, and what it means for the radar. Everything here was verified on 2026-12-12 with live calls (unauthenticated CourtListener requests, `tvly search` / `tvly extract`). Things that could not be verified without a key are marked **unverified**.

## 1. CourtListener (Free Law Project), build first

### Endpoints and auth
- Base: `https://www.courtlistener.com/api/rest/v4/`.
- Auth: header `Authorization: Token <COURTLISTENER_TOKEN>` (the word `Token`, a space, the key). Token from https://www.courtlistener.com/profile/api-token/.
- **Search and dockets now require auth.** Live checks without a token: `GET /search/?q=...` → `401 {"detail":"Authentication credentials were not provided."}` (`www-authenticate: Bearer realm="api"`); same for `/dockets/?court=cacd`. `GET /courts/cacd/` → 200 (court metadata is open). So nothing useful runs until `COURTLISTENER_TOKEN` exists.
- Docs read: `/help/api/rest/`, `/help/api/rest/search/`, `/help/api/rest/pacer/`, `/help/search-operators/`.

### Rate limits (the main constraint)
- Default authenticated limits: **5 requests/minute, 50/hour, 125/day**, all applied at once. A Free Law Project membership raises them.
- **The windows are fixed, not rolling** (verified live 2026-12-12 on `GET /api/rest/v4/api-usage/`): each window starts at the first request in it and ends at `reset_at`. The usage endpoint returns `current_usage`, a list of `{scope, rate, used, limit, remaining, window_seconds, reset_at, blocked}`; scope `user` holds the 5/min, 50/hour and 125/day windows. The endpoint itself is throttled separately (scope `api_usage`, 10/min, 120/hour), so checking usage does not spend search budget.
- **Why the first live backfill got a 429 after a few calls:** the token and header were fine. The old throttle let 5 requests through in 4 s (19:19:47.0 to 19:19:51.2), then sent the next one at 19:20:46.9, 50 ms after its own rolling window opened but 0.1 s before the server's fixed window reset (19:20:47). The client treated every 429 as "hourly budget used up" and stopped. The usage endpoint then showed 10/50 hourly and 10/125 daily used, not blocked.
- Fix: requests are spaced evenly (60 s / perMinute + 2 s margin, so one every 14 s at defaults) with a 2 s margin on every window edge. On a 429 the client reads `Retry-After` (or, if absent, the usage endpoint) and sleeps off waits up to 2 minutes, retrying at most twice; only a long wait stops the source. Each run first checks the usage endpoint and does not start if a user window is blocked. Limits stay env-configurable (`COURTLISTENER_PER_MINUTE`, `_PER_HOUR`, `_PER_DAY`).

### Filtering Central District of California, ADA public accommodation, Orange County
- Court id: `cacd` (citation `C.D. Cal.`), confirmed via open `GET /courts/cacd/`.
- Nature of suit, exact string as shown on real CACD docket pages (checked on *John Ho v. Hamilton Properties HB, LLC*, 8:25-cv-01287): **`446 Civil Rights: Americans with Disabilities - Other`**. Cause on the same docket: `42:12101 Americans With Disabilities Act`. NOS 445 is ADA employment; exclude it.
- Orange County = CACD **Southern Division (Santa Ana)**. Its civil docket numbers start with **`8:`** (e.g. `8:25-cv-02181`, `8:25-cv-01627`, `8:25-cv-01193`, all seen live). `2:` is Western Division (LA), `5:` Eastern (Riverside). The adapter filters on the `8:` prefix client-side (always) and also tries it in the query.
- Search API (`/search/`) takes the same GET params as the website search; fields from the operators page: `court_id`, `suitNature`, `docketNumber`, `dateFiled` (for RECAP: "the date the case was initiated"), `caseName`, `party`, `attorney`, `firm`, `cause`. Range syntax `dateFiled:[2024-12-01 TO 2026-12-12]`. `type=d` returns one hit per docket (no per-document duplicates). Results paginate with `cursor` (`next` URL). `order_by=dateFiled desc`.
- Query used: `type=d&order_by=dateFiled desc&q=court_id:cacd AND suitNature:"446 Civil Rights: Americans with Disabilities - Other" AND dateFiled:[FROM TO TO] AND docketNumber:8*`. **Verified live 2026-12-12:** `docketNumber:8*` filters on the server; for 2024-12-12 to 2026-12-12 the count is **297 dockets, all `8:`**, 20 per page, so a full 24-month sweep is about 15 requests. Without the filter about 2 in 3 results were Western/Eastern Division and wasted budget.
- `type=d` result fields (v4, verified): `assignedTo, assigned_to_id, attorney, attorney_id, caseName, case_name_full, cause, chapter, court, court_citation_string, court_id, dateArgued, dateFiled, dateTerminated, docketNumber, docket_absolute_url, docket_id, firm, firm_id, jurisdictionType, juryDemand, meta, pacer_case_id, party, party_id, referredTo, referred_to_id, suitNature, trustee_str`. `party` lists plaintiff, defendants, landlord LLCs, individuals and "Does" without roles. `firm` holds the plaintiff's firm at filing and later adds defense firms, so the adapter names a plaintiff firm only when exactly one (normalized) firm is listed.
- Not every `8:` docket is in Orange County: the Southern Division also takes cases from elsewhere (e.g. a Koreatown, Los Angeles restaurant seen live). The location check below catches these.

### Filed date, parties, attorneys, location
- Filed date: `dateFiled` in search results (`date_filed` on `/dockets/{id}/`).
- Parties: `caseName` is "Plaintiff v. Defendant". Exact roles: `GET /parties/?docket={id}&filter_nested_results=True` (party_types give plaintiff/defendant; nested attorneys with firm name and address). 1 request per docket.
- Attorneys: `GET /attorneys/?docket={id}&filter_nested_results=True`. The plaintiff's attorney block on the docket page includes the firm name and firm address (e.g. a North Tustin firm on 8:25-cv-01287).
- **Defendant location is not in docket metadata.** The defendant is often a property-owning LLC, not the storefront. The business address appears in the complaint (document 1). Complaint text is available only when someone bought it into RECAP: `GET /recap-documents/?docket_entry__docket={id}&document_number=1` → `plain_text`, `is_available`. 1 request per docket, often empty.
- Therefore: a CourtListener docket becomes a record only when a city can be sourced. It is parked as pending (counted in the run report, never shown) until one of these places it:
  1. **Defendant lookup (main path, `locate.ts`).** Follows the tavily-entity method: one Tavily basic search per docket (`<business defendant names> Orange County CA`, 1 credit), case trackers, court sites and company registries excluded (a registry address is usually the filer's or agent's, not the storefront). Results that do not contain every distinctive word of a business defendant's name are discarded before Claude sees anything. Sonnet then gets the docket and the remaining results as numbered sources and says whether one result is clearly a listing for that business (its own site or a directory listing), quoting the name and the address or city. The server checks both quotes against the listing text, that the name quote contains the defendant's distinctive words, that the city is in Orange County, and that the model did not flag the match as ambiguous or the page as a landlord, registry, news or legal page. A record keeps the docket and the listing as its two sources; `location_precision` is `address` when the quote has a street number, else `city`. Anything else is dropped with a reason and looked up again after 30 days. Dockets naming only individuals are skipped (too many namesakes). Up to `RADAR_LOCATE_MAX` (default 40) lookups per run, newest first.
  2. A news or tracking record that names the case number.
  3. Complaint text in RECAP, opt-in with `RADAR_CL_COMPLAINTS=1` (1 extra request per docket, usually empty).
- Records from the lookup carry no `issues`: the docket does not say which barriers were claimed. No address guessing from the defendant's name.
- The cursor resumes from the newest filed date only after a sweep has covered the whole window; a sweep that stops early (budget) leaves it, so the next run re-reads from the start (cached pages cost nothing) and skips dockets already seen.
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

### Why news and tracking returned "nothing new" (fixed 2026-12-12)

Replaying the cached 24-month backfill showed no cache-key bug. The query list was static and every result URL lands in `seen_keys`, so every rerun got the same pages back and dropped them all as already seen (news: 159 hits = 53 social/video hosts, 72 already seen, 34 without access terms, 0 new). Now:

- News queries run over 3-month slices of the window (`timeSlices`), so a backfill asks for each period separately and Tavily returns different articles per slice.
- Each query is logged in the cursor (`query_log`) and deferred for 30 days after it runs (`pickQueries`); only the current news slice always reruns. A capped run (`RADAR_TAVILY_QUERY_MAX`, default 30) walks the rest of the list on later runs.
- Per-city queries are grouped 5 cities per query, plus Korean, Spanish and Vietnamese queries; social and video hosts are excluded at search time (`excludeDomains`) instead of being dropped after the credit is spent.
- The run report prints a funnel per source: queries run and deferred, hits, already seen, duplicate, unusable host, no access terms, kept.

First run after the fix (copy of the live DB): news 30 queries (7 deferred), 228 hits, 126 new candidates; tracking 50 hits, 7 new. Triage kept 0: the new pages were real ADA stories outside Orange County (New York, Kentucky, DOJ settlements). Orange County news coverage of individual suits is genuinely thin; the adapters now reach new pages and say why each is dropped.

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

OC Superior Court has no free bulk API and its portal terms don't allow scraping. Not touched. Trellis (trellis.law) lists OC Superior Court Unruh filings, but its terms prohibit any programmatic or automated use, so it is not used either (section 8). State suits enter only when a news or tracking source names them (CCDA's numbers show ~3/4 of construction-related complaints are filed in state court, so federal dockets undercount; the UI should say so).

## 6. What this means for data volume

Honest expectation for a first backfill: CourtListener will find many `8:` NOS-446 dockets, but only those with a sourced city become records (complaint in RECAP, or named in news). News adds a handful of OC records. Thin data shows as thin.

## 7. Running the radar

```bash
pnpm backfill --months 24                                   # from the repo root
pnpm --filter @curbside/api radar refresh --months 1        # what the 6-hour job runs
pnpm --filter @curbside/api radar refresh --sources ccda    # one source (courtlistener, tavily_dockets, tavily_news, tavily_tracking, ccda)
pnpm --filter @curbside/api radar refresh --collect-only    # adapters only, no Claude, nothing saved
pnpm --filter @curbside/api test                            # radar tests: apps/api/test/radar.test.ts
```

`POST /v1/admin/refresh?job=lawsuits[&months=][&sources=]` (header `Authorization: Bearer $ADMIN_TOKEN`) runs the same job; it lives in `routes.ts` and is mounted automatically. Other `job=` values fall through to the next module (Jerry's rule radar). While the server runs, the job repeats every 6 hours (`RADAR_SCHEDULE=0` turns that off). Records go to the core `lawsuits`, `lawsuit_sources`, `firms`, `plaintiffs` and `source_cursors` tables; CCDA stats and link-check history to `radar_context_stats` and `radar_link_checks` (`src/radar/migrations`). Claude, Tavily and CourtListener calls all go through `ProviderRuntime`, so they are cached, logged in `usage` and replayable with `CURBSIDE_FIXTURES`.

Live-checked on 2026-12-12 without API keys (via `RADAR_SEARCH=tvly-cli`):
- CCDA: 116 context stats parsed from dgs.ca.gov (top-ten violation tables and complaint counts).
- Tavily news + tracking, `--collect-only`, 24 months: 126 candidates from 47 queries before the keyword prefilter; most are not OC accessibility suits (In-N-Out verdict coverage, employment suits, LA County stories), which is what the Haiku triage step is for.
- CourtListener: request shapes unit-tested; live calls return 401 until `COURTLISTENER_TOKEN` is set.

## 8. Tavily docket discovery (`tavily_dockets`, 2026-12-12)

Goal: find ADA and Unruh filings against OC businesses on public court-record pages, so the map does not depend on CourtListener's hourly API budget alone. Terms and robots.txt were checked for each candidate site in the browser on 2026-12-12:

| Site | Terms / robots.txt | Used |
|---|---|---|
| storage.courtlistener.com (RECAP complaint PDFs, `gov.uscourts.cacd.*`) | No robots.txt; Free Law Project terms allow automated access within its limits | Yes, through Tavily search and extract only |
| www.courtlistener.com HTML pages | robots.txt: `User-agent: *` `Disallow: /` (AI and search agents too), asks crawlers to use the REST API | No. CourtListener data comes through its API (`courtlistener.ts`) |
| pacermonitor.com | robots.txt allows `/public/case/`, but terms section 5: no "program, spider or bot" to gather information | No |
| trellis.law (OC Superior Court filings) | Terms: "Use of the Online Services via mechanical, programmatic, robotic, scripted or any other automated means is strictly prohibited" | No |
| unicourt.com | robots.txt disallows `/case/` | No |
| dockets.justia.com | Cloudflare challenge, robots.txt unreadable, extract fails | No |

The blocked hosts are in `BLOCKED_HOSTS` (`sources.ts`), so neither news, tracking nor dockets read them, and the defendant lookup already excludes them as listings.

How it works (`dockets.ts`): queries restricted to `storage.courtlistener.com` (seeded with plaintiffs and firms already on records, plus case-number years, city groups and business kinds, rotated with `pickQueries`), short results extracted in full, cheap screens (access terms, an `8:` Santa Ana case number), then one Haiku call per file that quotes the page. Code checks every quote: court, Santa Ana case number, filing date inside the window, ADA or Unruh claim, a business defendant. A complaint that states where the business is (in OC) becomes a record directly; otherwise the case is parked for the defendant lookup like a CourtListener docket. A case already on the map only gains the file as a source (same file under another URL is not added twice), and a parked CourtListener docket with the same case number is taken over.

Result on a copy of the live DB (24 months, 33 queries): 330 hits, 236 duplicates (Tavily's index of RECAP files is small, so queries keep returning the same files), 57 unusable URLs, 27 other courts, 5 files read: 1 new record (El Tapatio Dos Mexicanos Grill, Santa Ana, 8:25-cv-02181), 1 source added to an existing record (Mygalley), 3 rejected (1 outside the window, 1 no ADA/Unruh claim, 1 model output cut off, since fixed). Cost: 33 Tavily credits, about $0.01 of Claude. Expect a handful of records per month at most; OC Superior Court (Unruh) suits still have no permitted free source.

An earlier version of this adapter read PacerMonitor, Trellis and CourtListener HTML pages and found 6 more real OC cases (Mariscos Las Gueritas, Hotel Laguna, Fujiwa Group USA, Noble Ale Works, Honor Coffee Roasters, Balboa Beach & Bicycle Boutique). It was removed before merge once those sites' terms were read; those cases can still come in through the CourtListener API as its budget allows.

Run it alone:

```bash
RADAR_TAVILY_QUERY_MAX=35 pnpm --filter @curbside/api radar refresh --months 24 --sources tavily_dockets --locate-max 30
```
