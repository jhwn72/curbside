# Curbside: build brief

> Saved from the team brief on December 12, 2026. Section 0 (pivot) is done in the "Pivot to Curbside" commit. Note: Scout never had a working backend in this repo (apps/api was empty), so the "reuse from Scout" items in section 0 are built fresh, following the same patterns. Hackathon track requirement: the product must use the Claude API combined with Tavily.

## 0. Pivot (done)

Stop building Scout. Reuse patterns: Hono + SQLite + Zod backend skeleton, env handling, packages/shared; Tavily and Claude client wrappers with retry-once-on-invalid-JSON; usage log (usage table, /dev/usage); numbered-sources citation pattern (sources go to Claude as numbered blocks, Claude returns indices, the server maps indices to URLs, so the model can never invent a link); caching layer, fixture recording (record-fixtures) and fixture mode as CURBSIDE_FIXTURES=1; Resend email sending; the scheduled radar job pattern (sweep sources, track what's new per source, Claude extracts structured records, dedupe and merge). Product name lives in one constant: packages/shared/src/brand.ts.

## 1. What Curbside is

Curbside protects small businesses in Orange County, California from "drive-by" accessibility lawsuits by helping them get accessible first.

In California, a business found to have a single accessibility barrier can owe at least $4,000 per violation in statutory damages under the Unruh Civil Rights Act (Civil Code §52 and §55.56), on top of a federal ADA Title III claim. A small number of law firms and repeat plaintiffs file thousands of these suits a year, often over small, cheap-to-fix items: a door handle that requires twisting, a mirror an inch too high, faded parking-lot signage, a website without alt text. Many owners settle for $10k to $20k because a lawyer costs more. Owners who don't speak English well, or who never heard of the rule, are hit hardest.

Curbside does three things:

1. **Onboarding by talking.** The owner rambles about their business, by typing or voice-typing, in any language. Claude turns that into a business profile: type, address, size, parking, entrance, restrooms, seating, website, languages.
2. **The dashboard.** A heat map of Orange County showing local businesses that have been sued over accessibility, with the firm, plaintiff, business type, issue cited and date, plus a panel of code and rule changes that matter to this business.
3. **Email alerts.** Automatic, personalized emails when businesses like yours get sued nearby or a relevant rule changes, and specifically how it applies to you and what to check.

The core flow, which must work flawlessly end to end: owner rambles → profile fills in on screen → map flies to their block → their first personalized alert is generated live and lands in their inbox.

Out of scope: photo audits, demand-letter analysis, accounts with passwords, billing, admin dashboards, multi-user teams.

## 2. Product principles (these override everything else)

- **Get accessible, don't fight access.** The message is "fix it before the lawsuit," never "fight disabled customers." Copy never mocks plaintiffs or people with disabilities. Accessibility fixes are framed as good for customers and good for the business. Lawyers and filers are described factually (number of suits, where, over what), never with insults. Words like "shakedown", "scam" or "extortion" never appear in product copy.
- **Real records only.** Every lawsuit on the map and every rule change comes from a real source with a working URL: a court docket, a news article, a government page. Nothing is invented, estimated or "illustrative". If a field is unknown, it stays unknown and the UI says so. There is no fake seed data anywhere, including in fixtures (see section 9).
- **Every claim has a source.** Each map pin, each code change and each line of an alert links to where it came from.
- **Information, not legal advice.** Curbside explains what suits have cited and what the rules say. It never tells someone they are or are not in violation, never predicts a lawsuit outcome and never tells them to ignore a letter. Use phrasing like "Suits nearby have cited X. Here's how to check yours." Every alert and the dashboard footer include: "Curbside shares public information, not legal advice. For a formal inspection, look for a Certified Access Specialist (CASp)."
- **Personal or nothing.** A record only reaches an owner's alert if Curbside can say in one sentence why it matters to their business. "A restaurant 0.8 miles away was sued over parking-lot signage. You told us you have a 12-space lot." Generic news goes to the map, not the inbox.
- **Plain language, the owner's language.** About a 6th grade reading level, no legal jargon unless explained in the same sentence. Detect the language the owner used in onboarding and write alerts and dashboard summaries in it (Vietnamese, Spanish, Korean, Chinese and English at minimum). Case names, code section numbers and source titles stay in the original.
- **Calm, not scary.** Show exposure as practical checklists with rough fix costs, not red alarms.

## 3. The user experience

### 3.1 Onboarding (the main AI feature)

One screen, one big input. No signup form.

- Prompt text: "Tell us about your business. Anything you want: what you sell, where you are, how long you've been open, your building, your parking, your website. Type or tap the mic and just talk."
- Voice typing: a mic button using the browser's Web Speech API (SpeechRecognition / webkitSpeechRecognition) with interim results streaming into the text box. Language picker next to the mic (defaults to the browser language). If the API isn't available, hide the mic and keep the text box.
- On submit (or after a pause in speech plus a "Done" tap), send the text to `POST /v1/onboard/extract`.
- Profile fills in live. The right side shows a profile card whose fields fill in one by one as the response streams (stream Claude's tool-call JSON and render fields as they complete). Each field shows the phrase it came from on hover ("from: 'we've got a small lot out back, maybe 12 spots'").
- One round of follow-up, max. If risk-relevant fields are missing (address, customer parking, customer restroom, website URL), Claude asks for them in one friendly line: "Two quick things: what's the street address, and do customers use a restroom there?" Never ask more than once; unknown fields stay "Not sure" and can be edited later.
- The owner can tap any field to correct it.
- Last step: email address (one field) and alert frequency (instant for nearby suits like theirs, plus a weekly summary; default on). Send a magic link to confirm the email. The profile is reachable later via that link; no passwords.
- On confirm, the map flies to their address and the first alert is generated immediately (3.3), shown in an on-screen inbox preview and sent by email at the same moment.

Business profile schema:

```ts
type BusinessProfile = {
  id: string;
  name?: string;
  business_type: BusinessType;
  business_type_detail?: string;         // "pho restaurant", "nail salon"
  address?: string; lat?: number; lng?: number; city?: string; zip?: string;
  years_open?: number;
  employees?: number;                    // matters for CA small-business rules
  owns_building?: boolean | null;        // tenants and landlords share liability
  facility: {
    customer_parking?: { has_lot: boolean; spaces?: number; shared_lot?: boolean } | null;
    entrance?: { steps?: boolean; ramp?: boolean; door_type?: string; notes?: string } | null;
    customer_restroom?: boolean | null;
    seating?: { indoor_seats?: number; outdoor_seating?: boolean; counter_service?: boolean } | null;
    sales_counter?: boolean | null;
    fitting_rooms?: boolean | null;
    pool_or_spa?: boolean | null;
    lodging_rooms?: number | null;
  };
  online: { website_url?: string; online_ordering?: boolean; booking?: boolean };
  languages: string[];                   // languages spoken with customers
  owner_language: string;                // BCP-47, drives alert language
  casp_inspected?: boolean | null;
  source_quotes: Record<string, string>; // field path -> phrase from the ramble
  confidence: Record<string, number>;    // field path -> 0..1
};

type BusinessType =
  | "restaurant" | "cafe_bakery" | "bar" | "retail" | "grocery_market"
  | "salon_nail_spa" | "medical_dental" | "auto_service" | "hotel_motel"
  | "gym_studio" | "professional_office" | "gas_station" | "other";
```

Extraction uses claude-sonnet-5-5 with a tool definition matching this schema (strict JSON, Zod-validated, retry once). Fields the owner didn't mention are null, never guessed. If the owner gives a business name and city but no address, run one Tavily search for the business listing and propose the address as a suggestion the owner must confirm ("Is this you? 9200 Bolsa Ave, Westminster"). Geocode the confirmed address (6.4).

### 3.2 The dashboard

Single page, two panes on desktop, stacked on mobile.

**Map pane (left, larger)**
- MapLibre GL with OpenStreetMap-based tiles, centered on Orange County, the owner's business as a distinct pin.
- Heat layer of accessibility lawsuits from the last 24 months, weighted by recency. Zooming in switches to individual clustered pins.
- Pin popup: business name, type, city, date filed, court and case number, plaintiff, plaintiff's firm, issues cited as plain-language chips ("Parking signage", "Door hardware", "Restroom", "Website"), and source links. Outcome with its source if known, otherwise "Outcome not reported".
- Filters: business type (default: same as theirs), issue type, time range, "within N miles of me" (default 5), firm or plaintiff.
- "Similar to you" toggle: highlights only suits against the same business type that cited features the owner has.
- City-level records sit at the city centroid with a dashed outline and the label "Exact address not in source."

**Side pane (right)**
- Near you this month: 3 to 5 most relevant recent suits, each with the one-line "why this matters to you".
- Your checklist: profile features that nearby suits cite most, ranked by frequency in suits against similar OC businesses over 12 months. Each item: what suits cite, what the rule says (code section + link), how to check it yourself, a rough fix cost range with its source, and an "I checked this" checkbox. Costs only from cited sources (contractor guides, CCDA, government); otherwise omit.
- Rule changes for you (4.2): effective date, plain summary, "what this means for you", source.
- Help that exists: real programs with source links, chosen by profile and city: federal Disabled Access Credit (IRS Form 8826), barrier-removal deduction (IRC §190), California's CASp program and how a CASp report affects damages, CCDA resources, any city CASp or grant programs found for the owner's city. Only programs with a current official page.

Header stats: "N accessibility suits in Orange County in the last 12 months · M against [restaurants] · K within 5 miles of you", computed from the database, each clickable to filter the map.

### 3.3 Email alerts

Two kinds, same template components:
- **Instant alert** when a new record matches closely (same or similar type within radius, or a cited issue matching a feature they have, or a firm newly active in their city). Batch matches from one radar run into one email. Max one instant email per day per business.
- **Weekly summary** (Monday morning, Pacific): new suits near them, rule changes, unchecked checklist items.

Every alert email contains:
- A subject that names the specific thing: "2 restaurants near you were sued over parking signage this month".
- What happened: each record in one or two sentences, linked to its source.
- How this applies to you (required, the core of the product): a short paragraph per item tied to the profile, e.g. "You told us you have a 12-space lot behind the shop. Suits nearby cited a missing 'van accessible' sign and faded access-aisle striping. Here's how to check: …"
- What to do next: one to three concrete checks, each linking to the rule text.
- The not-legal-advice line and an unsubscribe link.

Owner's language, plain HTML that renders in Gmail and Outlook (React Email or MJML), with a plain-text part.

The first alert (end of onboarding) uses the same generator on records already in the database. If nothing close matches, widen the radius step by step (1, 3, 5, 10 miles, then all of OC) and say so honestly: "No suits against restaurants within 3 miles this year. The closest was 6 miles away in Garden Grove." Never invent urgency.

Delivery via Resend. If RESEND_API_KEY is missing, write emails to the database and show them at /dev/outbox.

## 4. Data: the radar

Two scheduled jobs, each also runnable with `POST /v1/admin/refresh?job=lawsuits|rules`. Lawsuits every 6 hours, rules daily. Track last_seen per source.

### 4.1 Lawsuit radar

| Source | How | What it gives |
|---|---|---|
| CourtListener (Free Law Project) API | REST API with a free token. Federal dockets in the Central District of California, nature of suit for ADA public accommodation (typically NOS 446; verify against current data), defendants in OC cities (Santa Ana division and complaint addresses where available). | Case name, number, filed date, parties, plaintiff's attorney, docket link. Build first. |
| Tavily news search | topic news, recent range, queries like "ADA lawsuit Orange County restaurant", "accessibility lawsuit Westminster", "Unruh Act lawsuit [city]" per OC city, plus Vietnamese, Spanish and Korean local media. | Named businesses, issues, settlements, context. |
| Tavily on legal tracking sites and firm blogs | include_domains for public docket mirrors, ADA Title III tracking blogs, defense-firm newsletters. | Active firms and plaintiffs, trends, targeted issues. |
| CCDA | Tavily extract on CCDA report pages on dgs.ca.gov. | Statewide and county counts, most-cited categories. Context and checklist ranking only, no pins. |
| State court records | OC Superior Court has no free bulk API. Only capture state suits named by news or tracking sites with a source. Don't scrape portals that prohibit it. | Gaps filled where public reporting exists. |

Tavily: search to find candidates, extract to read full pages, crawl only for list pages. Check current Tavily docs for parameter names.

Extraction: each new item goes to claude-sonnet-5-5 with the numbered-sources pattern and returns zero or more records:

```ts
type LawsuitRecord = {
  id: string;                       // stable hash of court+case_number, else business+date+firm
  business_name: string;
  business_type: BusinessType;
  address?: string; city: string; zip?: string;
  lat?: number; lng?: number;
  location_precision: "address" | "street" | "city";
  filed_date?: string;              // ISO; required if from a docket
  court?: string; case_number?: string;
  plaintiff?: string;
  plaintiff_firm?: string;
  issues: IssueCategory[];
  issues_quoted: string[];          // exact phrases from the source
  laws_cited: string[];             // "ADA Title III", "Unruh Act", "CBC 11B-404"
  outcome?: { status: "settled" | "dismissed" | "judgment" | "pending"; amount?: string; source_index: number };
  sources: { title: string; url: string; publisher: string; published_at?: string }[];
  confidence: number;               // discard below 0.7
  first_seen: string; last_seen: string;
};

type IssueCategory =
  | "parking" | "path_of_travel" | "entrance_ramp" | "door_hardware" | "door_width_threshold"
  | "restroom" | "counter_height" | "dining_surfaces" | "signage" | "fitting_room"
  | "pool_spa" | "lodging_room" | "website" | "service_animal" | "other";
```

Rules:
- A record needs at least a business name, a city and one source URL. No source, no record.
- Merge duplicates (same case number, or same business + same month + same firm): union sources and issues, keep the most precise location.
- Firms and plaintiffs get their own table with counts by month and city, computed from records only. Never label anyone "serial" or "vexatious" on Curbside's own authority; show an official designation only with its source.
- Website-only suits are mapped at the business address, tagged website so the filter can hide them.

### 4.2 Rule-change radar

Sources (Tavily search with include_domains, then extract): California Building Standards Commission (CBC Title 24 Part 2 Chapter 11B) and Division of the State Architect access compliance pages; leginfo.legislature.ca.gov for bills touching Civil Code §§51-55.57, CASp, construction-related accessibility claims, website accessibility; ada.gov and the Federal Register for Title III rulemaking and guidance; OC city building and planning departments (Anaheim, Santa Ana, Irvine, Huntington Beach, Garden Grove, Westminster, Fullerton, Costa Mesa, Orange and the rest); CCDA news and education materials.

```ts
type RuleChange = {
  id: string;
  title: string;
  jurisdiction: "federal" | "california" | string;   // city name for local
  kind: "code_adoption" | "amendment" | "bill" | "guidance" | "program";
  status: "proposed" | "passed" | "effective" | "program_open";
  effective_date?: string;
  summary_plain: string;
  affects_business_types: BusinessType[] | "all";
  affects_features: IssueCategory[];
  sources: { title: string; url: string; publisher: string; published_at?: string }[];
  confidence: number;
};
```

Only passed, effective and program_open changes trigger instant alerts; proposed ones appear on the dashboard and weekly summary labeled "Proposed, not law yet".

## 5. Matching and "how this applies to you"

### 5.1 Relevance score (deterministic, no LLM)

A pure function in packages/shared scoring a record against a profile, 0 to 100:
- Same business type +35; related type (e.g. restaurant and cafe_bakery) +20.
- Distance: within 1 mile +25, 3 miles +15, 5 miles +8, same city +5.
- Each cited issue mapping to a feature the profile has (parking lot → parking; customer restroom → restroom; website → website; outdoor seating → dining_surfaces/path_of_travel): +12, max +36.
- Filed in the last 30 days +10; last 90 days +5.
- Same firm filed 3+ suits in the owner's city in the last 90 days: +10.
- Location precision city: distance points capped at the same-city value.

Thresholds: instant alert at 60+, weekly summary at 35+, dashboard "Near you" takes the top 5 regardless. Unit-test with fixture profiles and records, including must-not-alert cases (different type, different city, issues the owner doesn't have).

Rule changes use the same idea: business type and feature overlap plus jurisdiction match.

### 5.2 Personalized explanation (Claude)

For each matched record or rule change, claude-sonnet-5-5 writes the "how this applies to you" text. Inputs: profile (including source_quotes), the record, numbered sources, relevant rule text from the official source. Output, Zod-validated:

```ts
type Applicability = {
  record_id: string;
  why_it_matters: string;           // must reference a specific profile fact
  checks: { text: string; rule_ref?: string; source_index: number }[];  // 1-3
  language: string;
};
```

Prompt rules: reference only facts in the profile and provided sources (if unknown, "If you have X, check …"); never "you are in violation" or "you will be sued"; no alarmist words, no characterizing plaintiffs or lawyers; owner_language, 6th grade. A server-side check rejects output whose why_it_matters doesn't contain a profile term and regenerates once; on a second failure the record goes to the dashboard only. Cache by (profile_id, record_id).

## 6. Architecture

```
┌──────────────────────────── Web app (Vite + React) ─────────────────────────┐
│ onboarding (text + voice) │ dashboard (map, side pane) │ inbox preview       │
└───────────────────────────────────┬─────────────────────────────────────────┘
                                    │ HTTPS, magic-link session
┌───────────────────────────────────▼─────────────────────────────────────────┐
│ Backend API (Hono)                                                           │
│  /v1/onboard/extract  /v1/onboard/followup  /v1/profile  /v1/auth/magic-link │
│  /v1/map/lawsuits  /v1/rules  /v1/feed/near-me  /v1/checklist  /v1/stats     │
│  /v1/alerts/preview  /v1/alerts/send-first                                   │
│  jobs: lawsuit radar, rule radar, alert dispatcher (instant + weekly)        │
│  Tavily + CourtListener + Claude │ geocoder │ Resend │ SQLite                │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 6.1 Stack
- Monorepo (pnpm): apps/web, apps/api, packages/shared, packages/emails.
- Web: Vite + React + TypeScript + Tailwind. MapLibre GL with a heatmap layer and clustered GeoJSON source. Free OSM-based tiles that allow this use (or MapTiler/Stadia with a key in env). Respect attribution and usage policy.
- Backend: Hono + SQLite (better-sqlite3 or Drizzle) + Zod. node-cron for jobs.
- AI: Anthropic SDK. claude-sonnet-5-5 for profile extraction, record extraction and applicability. claude-haiku-5-5 for fast triage and issue normalization. Structured output via tool use, Zod validation, retry once. Stream onboarding extraction.
- Web evidence: @tavily/core (search, extract, crawl).
- Court data: CourtListener REST API (token in env, respect rate limits).
- Geocoding: a geocoder whose terms allow storing results (keyed provider, or Nominatim at its published rate limit with a generic user agent, no personal info). Cache forever by normalized address.
- Email: Resend + React Email in packages/emails.
- Secrets only in apps/api/.env: ANTHROPIC_API_KEY, TAVILY_API_KEY, COURTLISTENER_TOKEN, RESEND_API_KEY, optional map and geocoder keys. Nothing in the web bundle.

### 6.2 Storage (SQLite tables)
businesses, lawsuits, lawsuit_sources, firms, plaintiffs, rule_changes, matches (business_id, record_id, score, applicability JSON), emails (outbox and sent log), checklist_state, source_cursors, geocode_cache, usage.

### 6.3 Endpoints (all Zod-validated in and out)
- `POST /v1/onboard/extract { text, language? }` → streamed BusinessProfile partials, then `{ profile, missing_fields, followup_question? }`.
- `POST /v1/onboard/followup { profile_id, text }` → updated profile.
- `POST /v1/auth/magic-link { profile_id, email }`; `GET /v1/auth/verify?token=`.
- `GET/PATCH /v1/profile`.
- `GET /v1/map/lawsuits?bbox=&type=&issue=&since=` → GeoJSON FeatureCollection.
- `GET /v1/feed/near-me` → top matches with applicability.
- `GET /v1/checklist` → ranked items with rule refs, sources, cost ranges where sourced.
- `GET /v1/rules?relevant=1`.
- `GET /v1/stats` → header numbers.
- `POST /v1/alerts/send-first` → generates, stores and sends the first alert; returns rendered HTML for the inbox preview.
- `GET /v1/alerts/preview?kind=instant|weekly` → rendered HTML without sending.
- `POST /v1/admin/refresh?job=` (admin token only), `GET /dev/outbox`, `GET /dev/usage`.

### 6.4 Privacy
- Onboarding text is stored with the profile so the owner can see what was understood; it's never sent anywhere except Claude.
- Only the business address (not the owner's email or name) goes to the geocoder and Tavily.
- Owners can delete their profile and all emails from a link in every email footer.

## 7. UI details
- Feel: trustworthy and local, like a good neighborhood association newsletter, not a legal-tech product. Warm off-white background, deep navy text, one teal accent for "you", amber for recent suits. Red is not used.
- Type: body 17px+, large tap targets, works one-handed on a phone.
- Onboarding motion: fields fade in as they fill; smooth map fly-to (~2 s) landing where their block and the nearest pins are visible; inbox preview slides in with the first alert. Respect prefers-reduced-motion.
- Honest empty and loading states: "Looking for suits near you…" then real results, or "No suits like yours nearby in the last year. We'll keep watching."
- Languages: UI strings in a translation file for English, Vietnamese, Spanish, Korean and Chinese (Simplified and Traditional). Claude-generated text follows owner_language.
- Curbside itself must meet WCAG 2.1 AA: semantic HTML, keyboard navigation, focus styles, alt text, map data also as a list view, AA contrast.

## 8. Seeding the database
- `pnpm backfill --months 24` runs the lawsuit radar over 24 months for every OC city, and the rule radar over 24 months plus anything with a future effective date.
- Print per-source counts and a sample. Every record must have a source URL that resolves (link checker marks dead links and drops records with no live source).
- Never hand-write lawsuit or rule records. Thin data shows as thin.

## 9. Fixture mode
`CURBSIDE_FIXTURES=1` serves recorded responses so the core flow behaves identically every time, even offline.
- `pnpm record-fixtures` runs the real pipeline live (radar backfill for OC, one onboarding extraction per test ramble, first-alert generation) and saves provider responses to apps/api/fixtures/.
- Fixtures contain only what real Tavily, CourtListener and Claude calls returned. No edited or synthetic lawsuit data.
- Test rambles live in apps/api/fixtures/rambles/ as plain text: a pho restaurant on Bolsa Avenue in Westminster (family-owned, 22 years, 40 seats, small lot out back, customer restroom, website with an online menu), a nail salon in Garden Grove, a small market in Santa Ana with Spanish-speaking owners, a dental office in Irvine. These are made-up owners; the lawsuits they match must be real records.
- Both modes must work. With fixtures off, everything runs live.

## 10. Acceptance criteria

**Onboarding**
- Typing or voice-typing produces a validated BusinessProfile; fields appear progressively while streaming.
- Hovering a field shows its source phrase. Unmentioned fields are null.
- At most one follow-up question, only for missing risk-relevant fields.
- A Vietnamese ramble produces owner_language "vi" and the follow-up in Vietnamese.
- After email confirmation, the map flies to the address and the first alert appears in the inbox preview and is sent (or lands in /dev/outbox without a Resend key).

**Dashboard**
- Heat layer and clustered pins render from /v1/map/lawsuits; every popup has at least one working source link.
- Filters work; "Similar to you" highlights the right subset.
- City-precision records are visibly approximate.
- Header stats match database counts.
- Checklist items cite rule text with links; costs only when sourced.
- Rule changes show status and effective date; proposed ones labeled not law yet.
- A list view of the same records exists for keyboard and screen reader users.

**Alerts**
- Every item has a "how this applies to you" paragraph referencing a specific profile fact.
- No alert says "you are in violation", "you will be sued", or characterizes plaintiffs.
- Not-legal-advice line and unsubscribe link in every email.
- Instant alerts respect the threshold and one-per-day cap; weekly summary renders correctly.
- Renders in Gmail web, Gmail mobile and Outlook; plain-text part present.
- Written in the owner's language.

**Data**
- `POST /v1/admin/refresh?job=lawsuits` pulls from every listed source, logs per-source counts, produces Zod-valid records; a second immediate run creates no duplicates.
- Every record has at least one resolving source URL.
- Every URL shown came from Tavily, CourtListener or an official page, never from model output.
- Relevance scoring has unit tests including must-not-alert cases.
- Repeating an extraction within cache TTL makes zero provider calls (/dev/usage).
- CURBSIDE_FIXTURES=1 runs the full onboarding → map → first alert flow with the network disabled.

**Product**
- No copy uses "shakedown", "scam", "extortion", "serial plaintiff" (unless quoting an official designation with its source), or disparages people with disabilities.
- The web app passes axe with no serious issues and Lighthouse accessibility 95+.

## 11. Build order
1. Pivot commit (done).
2. packages/shared: types, Zod schemas, issue taxonomy, relevance scoring and tests.
3. Lawsuit radar: CourtListener first, then Tavily news and tracking sources. Backfill 24 months. Inspect the data.
4. Geocoding and /v1/map/lawsuits; dashboard map with heat layer, pins and popups.
5. Onboarding: streaming text extraction, then voice typing, then the follow-up.
6. Matching + applicability; /v1/feed/near-me and the side pane.
7. Email templates, first alert on onboarding completion, /dev/outbox, Resend.
8. Rule radar, rule-changes panel, checklist and help programs.
9. Alert dispatcher: instant and weekly jobs.
10. Translations, fixture recording and fixture mode, accessibility pass.

Keep the onboarding → map → first alert flow working after every step once it exists.

## 12. Repo layout

```
curbside/
  apps/
    web/            # Vite + React: onboarding, dashboard, inbox preview
    api/            # Hono backend, radars, matching, alerts, fixtures/
  packages/
    shared/         # types, zod schemas, taxonomy, relevance scoring, brand.ts
    emails/         # React Email templates (instant, weekly, first alert)
  archive/          # retired Scout extension code
  README.md         # clone → full flow in a few commands
```
