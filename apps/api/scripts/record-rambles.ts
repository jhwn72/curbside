// Runs one live onboarding extraction per ramble in fixtures/rambles/.
//   CURBSIDE_FIXTURES=record pnpm --filter @curbside/api script scripts/record-rambles.ts
// With CURBSIDE_FIXTURES=record each Claude response is saved under fixtures/claude/.
// Prints the profile summary, missing fields and follow-up question for each.
import fs from "node:fs";
import path from "node:path";
import { createContext } from "../src/context.js";
import { API_ROOT, loadEnv } from "../src/env.js";
import { runExtraction } from "../src/onboarding/extract.js";
import { toBusinessProfile } from "../src/onboarding/schema.js";

const env = loadEnv();
const ctx = createContext(env);
const dir = path.join(API_ROOT, "fixtures", "rambles");
const only = process.argv[2];

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".txt")).sort()) {
  if (only && !file.includes(only)) continue;
  const text = fs.readFileSync(path.join(dir, file), "utf8").trim();
  let partials = 0;
  const started = Date.now();
  const out = await runExtraction(ctx, text, undefined, () => partials++);
  const p = toBusinessProfile("ramble", out.shaped);
  console.log(`\n== ${file} (${Date.now() - started} ms, ${partials} partials, fixtures=${env.CURBSIDE_FIXTURES})`);
  console.log(JSON.stringify({ name: p.name, type: p.business_type, detail: p.business_type_detail, address: p.address, city: p.city, owner_language: p.owner_language, facility: p.facility, online: p.online, languages: p.languages }, null, 2));
  console.log("quotes:", Object.keys(p.source_quotes).length, "missing:", out.missing.join(", ") || "none");
  if (out.followupQuestion) console.log("follow-up:", out.followupQuestion);
}
