-- Matching job (src/matching). Hash of the matched record's substance (everything except
-- first_seen, last_seen, confidence and sources), so cached Applicability is cleared when the
-- record itself changes (e.g. a rule going from proposed to effective) but not on routine radar runs.
ALTER TABLE matches ADD COLUMN record_hash TEXT;
