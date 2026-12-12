-- Matching job (src/matching). Which version of the owner's profile a match row was scored
-- against, so a profile edit clears cached Applicability text written for the old profile.
ALTER TABLE matches ADD COLUMN profile_hash TEXT;
-- When the matching job last scored the row (score may change as records age).
ALTER TABLE matches ADD COLUMN scored_at TEXT;
