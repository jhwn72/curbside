-- Curbside core schema (brief 6.2). JSON columns hold arrays/objects as TEXT;
-- read them with JSON.parse or SQLite's json_* functions. Times are ISO 8601 UTC strings.

-- Owner profiles from onboarding. `profile` is the full BusinessProfile JSON;
-- a few fields are copied into columns for queries.
CREATE TABLE businesses (
  id                 TEXT PRIMARY KEY,
  profile            TEXT NOT NULL,              -- BusinessProfile JSON
  ramble_text        TEXT,                       -- what the owner typed or said, shown back to them
  business_type      TEXT,
  city               TEXT,
  lat                REAL,
  lng                REAL,
  owner_language     TEXT NOT NULL DEFAULT 'en',
  email              TEXT,
  email_confirmed_at TEXT,
  alert_instant      INTEGER NOT NULL DEFAULT 1,
  alert_weekly       INTEGER NOT NULL DEFAULT 1,
  unsubscribed_at    TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX businesses_email ON businesses(email) WHERE email IS NOT NULL;

-- Lawsuit records from the radar (LawsuitRecord). Sources live in lawsuit_sources.
CREATE TABLE lawsuits (
  id                 TEXT PRIMARY KEY,           -- stable hash, see LawsuitRecord.id
  business_name      TEXT NOT NULL,
  business_type      TEXT NOT NULL,
  address            TEXT,
  city               TEXT NOT NULL,
  zip                TEXT,
  lat                REAL,
  lng                REAL,
  location_precision TEXT NOT NULL CHECK (location_precision IN ('address', 'street', 'city')),
  filed_date         TEXT,
  court              TEXT,
  case_number        TEXT,
  plaintiff          TEXT,
  plaintiff_firm     TEXT,
  firm_id            TEXT REFERENCES firms(id),
  plaintiff_id       TEXT REFERENCES plaintiffs(id),
  issues             TEXT NOT NULL DEFAULT '[]', -- IssueCategory[]
  issues_quoted      TEXT NOT NULL DEFAULT '[]', -- string[]
  laws_cited         TEXT NOT NULL DEFAULT '[]', -- string[]
  outcome            TEXT,                       -- { status, amount?, source_index } JSON
  confidence         REAL NOT NULL,
  first_seen         TEXT NOT NULL,
  last_seen          TEXT NOT NULL
);
CREATE INDEX lawsuits_city ON lawsuits(city);
CREATE INDEX lawsuits_type ON lawsuits(business_type);
CREATE INDEX lawsuits_filed ON lawsuits(filed_date);
CREATE INDEX lawsuits_latlng ON lawsuits(lat, lng);
CREATE UNIQUE INDEX lawsuits_case ON lawsuits(court, case_number) WHERE case_number IS NOT NULL;

-- Every source URL for a lawsuit. URLs only ever come from Tavily, CourtListener or official pages.
CREATE TABLE lawsuit_sources (
  lawsuit_id   TEXT NOT NULL REFERENCES lawsuits(id) ON DELETE CASCADE,
  url          TEXT NOT NULL,
  title        TEXT NOT NULL,
  publisher    TEXT NOT NULL,
  published_at TEXT,
  link_status  TEXT NOT NULL DEFAULT 'unchecked' CHECK (link_status IN ('unchecked', 'ok', 'dead')),
  checked_at   TEXT,
  added_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (lawsuit_id, url)
);

-- Firms and plaintiffs as they appear in records. Counts by month and city are
-- computed from lawsuits with GROUP BY, never typed in. `official_designation`
-- is only set with `designation_source_url` (brief 4.1).
CREATE TABLE firms (
  id                     TEXT PRIMARY KEY,
  name                   TEXT NOT NULL,
  normalized_name        TEXT NOT NULL UNIQUE,
  official_designation   TEXT,
  designation_source_url TEXT,
  first_seen             TEXT NOT NULL,
  last_seen              TEXT NOT NULL
);

CREATE TABLE plaintiffs (
  id                     TEXT PRIMARY KEY,
  name                   TEXT NOT NULL,
  normalized_name        TEXT NOT NULL UNIQUE,
  official_designation   TEXT,
  designation_source_url TEXT,
  first_seen             TEXT NOT NULL,
  last_seen              TEXT NOT NULL
);

-- Rule changes (RuleChange, brief 4.2; Jerry's radar writes these). `record` is the
-- full RuleChange JSON including sources; columns are copies for filtering.
CREATE TABLE rule_changes (
  id             TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  jurisdiction   TEXT NOT NULL,
  kind           TEXT NOT NULL,
  status         TEXT NOT NULL,
  effective_date TEXT,
  record         TEXT NOT NULL,
  confidence     REAL NOT NULL,
  first_seen     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX rule_changes_status ON rule_changes(status);

-- A scored pairing of a business with a lawsuit or rule change, plus Claude's
-- Applicability once written (cached by business + record, brief 5.2).
CREATE TABLE matches (
  business_id   TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  record_kind   TEXT NOT NULL CHECK (record_kind IN ('lawsuit', 'rule')),
  record_id     TEXT NOT NULL,
  score         REAL NOT NULL,
  applicability TEXT,                            -- Applicability JSON
  dashboard_only INTEGER NOT NULL DEFAULT 0,     -- applicability check failed twice
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  alerted_at    TEXT,
  PRIMARY KEY (business_id, record_kind, record_id)
);
CREATE INDEX matches_score ON matches(business_id, score DESC);

-- Outbox and sent log. Without RESEND_API_KEY emails stay status 'outbox' (/dev/outbox).
CREATE TABLE emails (
  id          TEXT PRIMARY KEY,
  business_id TEXT REFERENCES businesses(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,                     -- first | instant | weekly | magic_link
  to_email    TEXT NOT NULL,
  subject     TEXT NOT NULL,
  html        TEXT NOT NULL,
  text        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'outbox' CHECK (status IN ('outbox', 'sent', 'failed')),
  provider_id TEXT,
  error       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sent_at     TEXT
);
CREATE INDEX emails_business ON emails(business_id, created_at);

-- "I checked this" boxes on the dashboard checklist.
CREATE TABLE checklist_state (
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_key    TEXT NOT NULL,
  checked     INTEGER NOT NULL DEFAULT 0,
  checked_at  TEXT,
  PRIMARY KEY (business_id, item_key)
);

-- What each radar source has already seen (brief 4: track last_seen per source).
CREATE TABLE source_cursors (
  source     TEXT PRIMARY KEY,                   -- e.g. 'courtlistener', 'tavily-news:westminster'
  last_seen  TEXT,
  cursor     TEXT,                               -- source-specific JSON
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Geocoder results, kept forever, keyed by normalized address.
CREATE TABLE geocode_cache (
  normalized_address TEXT PRIMARY KEY,
  query              TEXT NOT NULL,
  lat                REAL,                       -- NULL when the provider found nothing
  lng                REAL,
  display_name       TEXT,
  provider           TEXT NOT NULL,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- One row per provider call attempt (live, cache hit or fixture replay). /dev/usage.
CREATE TABLE usage (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  ts                TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  provider          TEXT NOT NULL,               -- claude | tavily | geocoder | courtlistener | resend
  operation         TEXT NOT NULL,               -- e.g. structured, search, extract, crawl, geocode
  model             TEXT,
  source            TEXT NOT NULL CHECK (source IN ('live', 'cache', 'fixture')),
  request_hash      TEXT NOT NULL,
  input_tokens      INTEGER,
  output_tokens     INTEGER,
  cache_read_tokens INTEGER,
  credits           REAL,
  duration_ms       INTEGER NOT NULL,
  ok                INTEGER NOT NULL,
  error             TEXT
);
CREATE INDEX usage_ts ON usage(ts);

-- Response cache for provider calls, keyed by a hash of the request.
CREATE TABLE cache (
  key        TEXT PRIMARY KEY,
  provider   TEXT NOT NULL,
  operation  TEXT NOT NULL,
  value      TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT                                -- NULL = never expires
);
CREATE INDEX cache_expires ON cache(expires_at);
