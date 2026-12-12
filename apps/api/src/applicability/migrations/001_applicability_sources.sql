-- The sources that the source_index values in matches.applicability point into:
-- the record's sources when the text was written, then official rule pages.
-- The text itself is cached by matching, in `matches`.
CREATE TABLE applicability_sources (
  business_id TEXT NOT NULL,
  record_kind TEXT NOT NULL,
  record_id   TEXT NOT NULL,
  sources     TEXT NOT NULL,                     -- Source[] JSON
  PRIMARY KEY (business_id, record_kind, record_id),
  FOREIGN KEY (business_id, record_kind, record_id)
    REFERENCES matches(business_id, record_kind, record_id) ON DELETE CASCADE
);
