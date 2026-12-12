-- Notes written before every check had to cite a readable official rule page.
-- Matching writes them again, with the new checks, the next time they are needed.
UPDATE matches SET applicability = NULL, dashboard_only = 0;
DELETE FROM applicability_sources;
