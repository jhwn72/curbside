// Seed snapshot: the public records a real pipeline run produced, so a fresh clone gets the
// same map, rule changes and help programs without keys or credits (brief 8, 9).
//
//   exportSeed(db, dir)  writes fixtures/seed/<table>.json from a database filled by real runs
//   importSeed(db, dir)  adds those rows to a database; rows it already has (same key) are left alone
//
// Only public-record tables are included. Never owners' data: businesses, emails, matches,
// sessions, checklists, usage and the provider cache stay out. Rows are written exactly as the
// pipeline stored them; never edit these files by hand (record them with `pnpm record-fixtures`).
import fs from "node:fs";
import path from "node:path";
import type { DB } from "./index.js";

/** In load order (parents before children). */
export const SEED_TABLES = [
  "firms",
  "plaintiffs",
  "lawsuits",
  "lawsuit_sources",
  "radar_context_stats",
  "radar_link_checks",
  "rule_changes",
  "help_programs",
] as const;

export type SeedTable = (typeof SEED_TABLES)[number];
export type SeedFile = { table: SeedTable; exported_at: string; columns: string[]; rows: Record<string, unknown>[] };
export type SeedReport = Partial<Record<SeedTable, number>>;

function tableExists(db: DB, table: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
}

function columns(db: DB, table: string): { name: string; pk: number }[] {
  return db.prepare(`PRAGMA table_info(${JSON.stringify(table)})`).all() as { name: string; pk: number }[];
}

export function exportSeed(db: DB, dir: string, now = new Date()): SeedReport {
  fs.mkdirSync(dir, { recursive: true });
  const report: SeedReport = {};
  for (const table of SEED_TABLES) {
    if (!tableExists(db, table)) continue;
    const cols = columns(db, table);
    const pk = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => JSON.stringify(c.name));
    // Stable order so a re-export with the same data gives the same file.
    const order = pk.length ? pk.join(", ") : cols.map((c) => JSON.stringify(c.name)).join(", ");
    const rows = db.prepare(`SELECT * FROM ${JSON.stringify(table)} ORDER BY ${order}`).all() as Record<string, unknown>[];
    const body: SeedFile = { table, exported_at: now.toISOString(), columns: cols.map((c) => c.name), rows };
    fs.writeFileSync(path.join(dir, `${table}.json`), JSON.stringify(body, null, 2) + "\n");
    report[table] = rows.length;
  }
  return report;
}

export function importSeed(db: DB, dir: string): SeedReport {
  const report: SeedReport = {};
  const files = SEED_TABLES.map((table) => ({ table, file: path.join(dir, `${table}.json`) })).filter(
    ({ table, file }) => fs.existsSync(file) && tableExists(db, table),
  );
  db.transaction(() => {
    for (const { table, file } of files) {
      const seed = JSON.parse(fs.readFileSync(file, "utf8")) as SeedFile;
      // Columns this database has; a column added later keeps its default.
      const have = new Set(columns(db, table).map((c) => c.name));
      const cols = seed.columns.filter((c) => have.has(c));
      if (!cols.length) continue;
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO ${JSON.stringify(table)} (${cols.map((c) => JSON.stringify(c)).join(", ")})
         VALUES (${cols.map(() => "?").join(", ")})`,
      );
      for (const row of seed.rows) stmt.run(...cols.map((c) => row[c] ?? null));
      report[table] = seed.rows.length;
    }
  })();
  return report;
}
