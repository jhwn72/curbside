// `pnpm seed`: loads the recorded public records (fixtures/seed/*.json: lawsuits and their
// sources, firms, plaintiffs, rule changes, help programs) into the database, so a fresh clone
// has the same real map without keys or a backfill. Rows already in the database are kept.
//   pnpm seed              load fixtures/seed into DATABASE_PATH (default apps/api/data/curbside.sqlite)
//   pnpm seed --export     write fixtures/seed from the database (record-fixtures does this too)
import path from "node:path";
import { openDb } from "../src/db/index.js";
import { exportSeed, importSeed } from "../src/db/seed.js";
import { loadEnv } from "../src/env.js";

const env = loadEnv();
const dir = path.join(env.FIXTURES_DIR, "seed");
const db = openDb(env.DATABASE_PATH);
const counts = process.argv.includes("--export") ? exportSeed(db, dir) : importSeed(db, dir);
db.close();
const verb = process.argv.includes("--export") ? "Exported" : "Loaded";
console.log(`${verb} ${path.relative(process.cwd(), dir)} ${process.argv.includes("--export") ? "from" : "into"} ${path.relative(process.cwd(), env.DATABASE_PATH)}:`);
for (const [table, n] of Object.entries(counts)) console.log(`  ${table.padEnd(20)} ${n}`);
if (!Object.keys(counts).length) console.log("  (no seed files found; record them with pnpm record-fixtures)");
