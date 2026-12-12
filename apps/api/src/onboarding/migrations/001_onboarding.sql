-- Onboarding state (brief 3.1). The profile itself lives in businesses.profile.

-- Follow-up bookkeeping and extraction flags that are not part of BusinessProfile:
-- { missing_fields, followup_question, followup_answered_at, no_website }
ALTER TABLE businesses ADD COLUMN onboarding TEXT NOT NULL DEFAULT '{}';

-- Business lookup suggestions (Tavily search + extract, Claude resolves the entity).
-- A suggestion is never written into the profile until the owner confirms it.
CREATE TABLE onboarding_lookups (
  business_id TEXT PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  status      TEXT NOT NULL CHECK (status IN ('one_match', 'several_matches', 'no_match')),
  result      TEXT NOT NULL,                     -- LookupResult JSON (candidates, notes)
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE onboarding_suggestions (
  id          TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  field       TEXT NOT NULL,                     -- profile path: address | online.website_url | business_type_detail
  value       TEXT NOT NULL,
  candidate   TEXT,                              -- which entity this belongs to when several matched
  sources     TEXT NOT NULL,                     -- Citation[] JSON, URLs from Tavily results only
  confidence  REAL NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at  TEXT
);
CREATE INDEX onboarding_suggestions_business ON onboarding_suggestions(business_id);

-- Magic links: the token is signed; this row makes it single-use and holds the email until it is confirmed.
CREATE TABLE magic_links (
  id          TEXT PRIMARY KEY,                  -- jti inside the signed token
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  email       TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX magic_links_business ON magic_links(business_id);
