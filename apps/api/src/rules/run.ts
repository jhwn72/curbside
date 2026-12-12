// Runs the radar, stores the rules and prints what it found:
//   pnpm --filter @curbside/api script src/rules/run.ts
// Needs ANTHROPIC_API_KEY and TAVILY_API_KEY.
import { createContext } from "../context.js";
import { loadEnv } from "../env.js";
import { refreshRules } from "./store.js";

const env = loadEnv();
const missing = (["ANTHROPIC_API_KEY", "TAVILY_API_KEY"] as const).filter((name) => !env[name]);
if (missing.length && env.CURBSIDE_FIXTURES !== "1") {
  console.error(`Missing ${missing.join(" and ")}`);
  process.exit(1);
}

const { records, dropped, gone, topics, added, updated } = await refreshRules(createContext(env), { log: console.log });

console.log("\nTOPICS");
for (const t of topics) console.log(`  ${t.topic}: ${t.pages} pages, ${t.found} found${t.error ? ` (${t.error})` : ""}`);

console.log(`\nRULE CHANGES (${records.length}: ${added} new, ${updated} already known, ${gone.length} stored bills removed)`);
for (const r of records) {
  const affects = r.affects_business_types === "all" ? "all businesses" : r.affects_business_types.join(", ");
  console.log(`\n* ${r.title}
  ${r.status === "proposed" ? "Proposed, not law yet" : r.status} | ${r.jurisdiction} | ${r.kind} | ${r.status === "proposed" ? "planned for" : "effective"} ${r.effective_date ?? "(date not in source)"} | confidence ${r.confidence}
  ${r.summary_plain}
  Affects: ${affects}${r.affects_features.length ? ` | ${r.affects_features.join(", ")}` : ""}`);
  for (const s of r.sources) console.log(`  Source: ${s.title} (${s.publisher})\n          ${s.url}`);
}

console.log(`\nDROPPED (${dropped.length})`);
for (const d of dropped) console.log(`  ${d.title}: ${d.reason}`);
