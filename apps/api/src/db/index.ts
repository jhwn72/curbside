// SQLite via better-sqlite3: synchronous, fast, one file, no ORM layer to learn.
// Migrations are plain .sql files applied in order and recorded in
// schema_migrations, so `git diff` shows exactly what the schema is.
//
// Where migrations come from:
//   1. src/db/migrations/*.sql             (core tables, brief 6.2)
//   2. src/<area>/migrations/*.sql          (any feature folder, e.g. src/alerts/migrations)
// Core runs first, then areas alphabetically, files by name. A file's id is
// "<area>/<file>", so two areas can both have a 001_*.sql. Never edit a
// migration that has been merged; add a new one.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

export type DB = Database.Database;

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function openDb(file: string): DB {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);
  return db;
}

type Migration = { id: string; file: string };

// A bundled build (Vercel) ships the .sql files next to the bundle and points here with CURBSIDE_SRC_DIR.
export function listMigrations(srcDir = process.env.CURBSIDE_SRC_DIR || SRC_DIR): Migration[] {
  const out: Migration[] = [];
  const sqlFiles = (dir: string) =>
    fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort() : [];

  for (const f of sqlFiles(path.join(srcDir, "db", "migrations"))) {
    out.push({ id: `core/${f}`, file: path.join(srcDir, "db", "migrations", f) });
  }
  const areas = fs
    .readdirSync(srcDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== "db")
    .map((d) => d.name)
    .sort();
  for (const area of areas) {
    const dir = path.join(srcDir, area, "migrations");
    for (const f of sqlFiles(dir)) out.push({ id: `${area}/${f}`, file: path.join(dir, f) });
  }
  return out;
}

export function migrate(db: DB, migrations = listMigrations()): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`);
  const done = new Set(
    (db.prepare("SELECT id FROM schema_migrations").all() as { id: string }[]).map((r) => r.id),
  );
  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    const sql = fs.readFileSync(m.file, "utf8");
    db.transaction(() => {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations (id) VALUES (?)").run(m.id);
    })();
    applied.push(m.id);
  }
  return applied;
}

/** Parse a JSON TEXT column, tolerating NULL. */
export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || value === "") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export const nowIso = () => new Date().toISOString();
