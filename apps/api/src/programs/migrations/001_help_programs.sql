-- Help programs (brief 3.2 "Help that exists"). Only programs whose official page
-- supported them at the last refresh; the rest are deleted, so a row means "show it".
CREATE TABLE help_programs (
  id         TEXT PRIMARY KEY,
  topic      TEXT NOT NULL,       -- which target in targets.ts found it
  record     TEXT NOT NULL,       -- HelpProgram JSON
  checked_at TEXT NOT NULL
);
CREATE INDEX help_programs_topic ON help_programs(topic);
