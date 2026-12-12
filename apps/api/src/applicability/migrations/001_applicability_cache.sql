-- What goes with matches.applicability: the sources its source_index values
-- point into (record sources first, then official rule pages), and a hash of the
-- inputs so a changed profile or record is explained again.
CREATE TABLE applicability_cache (
  business_id  TEXT NOT NULL,
  record_kind  TEXT NOT NULL,
  record_id    TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  sources      TEXT NOT NULL,                    -- Source[] JSON
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (business_id, record_kind, record_id),
  FOREIGN KEY (business_id, record_kind, record_id)
    REFERENCES matches(business_id, record_kind, record_id) ON DELETE CASCADE
);
