// Runs the radar live and prints what it found:
//   pnpm --filter @curbside/api script src/rules/run.ts
// Needs ANTHROPIC_API_KEY and TAVILY_API_KEY in apps/api/.env. Also saves the records to out/rules.json.
import { mkdirSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { tavily } from "@tavily/core";
import { runRuleRadar } from "./radar";

const missing = ["ANTHROPIC_API_KEY", "TAVILY_API_KEY"].filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Missing ${missing.join(" and ")} in apps/api/.env`);
  process.exit(1);
}

const { records, dropped, topics, usage } = await runRuleRadar({
  tavily: tavily({ apiKey: process.env.TAVILY_API_KEY }),
  claude: new Anthropic(),
  log: console.log,
});

console.log("\nTOPICS");
for (const t of topics) console.log(`  ${t.topic}: ${t.pages} pages, ${t.found} found${t.error ? ` (${t.error})` : ""}`);

console.log(`\nRULE CHANGES (${records.length})`);
for (const r of records) {
  const affects = r.affects_business_types === "all" ? "all businesses" : r.affects_business_types.join(", ");
  console.log(`\n* ${r.title}
  ${r.status === "proposed" ? "Proposed, not law yet" : r.status} | ${r.jurisdiction} | ${r.kind} | effective ${r.effective_date ?? "date not in source"} | confidence ${r.confidence}
  ${r.summary_plain}
  Affects: ${affects}${r.affects_features.length ? ` | ${r.affects_features.join(", ")}` : ""}`);
  for (const s of r.sources) console.log(`  Source: ${s.title} (${s.publisher})\n          ${s.url}`);
}

console.log(`\nDROPPED (${dropped.length})`);
for (const d of dropped) console.log(`  ${d.title}: ${d.reason}`);
console.log(`\nClaude tokens: ${usage.input} in, ${usage.output} out`);

const out = new URL("./out/", import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL("rules.json", out), JSON.stringify(records, null, 2));
