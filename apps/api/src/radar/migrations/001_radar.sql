-- Lawsuit radar (src/radar). Core tables (lawsuits, lawsuit_sources, firms, plaintiffs,
-- source_cursors) are in src/db/migrations; these two hold radar-only state.

-- CCDA statewide statistics: context and checklist ranking only, never map pins.
CREATE TABLE radar_context_stats (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('top_violation', 'complaint_count')),
  period     TEXT NOT NULL,
  label      TEXT NOT NULL,
  rank       INTEGER,
  count      INTEGER NOT NULL,
  percent    TEXT,
  source_url TEXT NOT NULL,
  source_title TEXT NOT NULL,
  publisher  TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

-- Link-check history per lawsuit source URL. lawsuit_sources.link_status mirrors the latest result
-- ('ok' | 'dead' | 'unchecked' for "could not verify"), which is what /v1/map/lawsuits filters on.
CREATE TABLE radar_link_checks (
  lawsuit_id TEXT NOT NULL REFERENCES lawsuits(id) ON DELETE CASCADE,
  url        TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('live', 'dead', 'unverified')),
  http       INTEGER,
  checked_at TEXT NOT NULL,
  last_live  TEXT,
  PRIMARY KEY (lawsuit_id, url)
);
