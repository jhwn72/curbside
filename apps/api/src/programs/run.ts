// Reads the official pages, updates the help programs and prints what it found:
//   pnpm --filter @curbside/api script src/programs/run.ts [city]
// With a city it skips the other cities, e.g. "Huntington Beach". Needs ANTHROPIC_API_KEY and TAVILY_API_KEY.
import { createContext } from "../context.js";
import { loadEnv } from "../env.js";
import { usageSummary } from "../lib/provider.js";
import { ocCity, refreshPrograms } from "./refresh.js";

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

const name = process.argv.slice(2).filter((arg) => arg !== "--").join(" ");
const city = name ? (ocCity(name) ?? stop(`"${name}" is not an Orange County city we cover`)) : undefined;

const env = loadEnv();
const missing = (["ANTHROPIC_API_KEY", "TAVILY_API_KEY"] as const).filter((key) => !env[key]);
if (missing.length && env.CURBSIDE_FIXTURES !== "1") stop(`Missing ${missing.join(" and ")}. Add to apps/api/.env`);

const ctx = createContext(env);
const started = new Date();
console.log(`Checking ${city ?? "every city"} plus state and federal programs. This takes a few minutes.`);
const { topics, removed, dropped, left_out, failed } = await refreshPrograms(ctx, { city, now: started });

const kept = topics.flatMap((t) => t.programs);
console.log(`\nKEPT (${kept.length})`);
for (const p of kept) {
  const { max_employees, owns_building, other_checks } = p.eligibility;
  console.log(`\n* ${p.name}\n  ${p.city ?? p.jurisdiction} | ${p.run_by}\n  ${p.summary_plain}`);
  if (p.amount_text) console.log(`  Amount: ${p.amount_text}`);
  if (p.deadline || p.deadline_text) console.log(`  Deadline: ${p.deadline ?? p.deadline_text}`);
  if (owns_building !== undefined) console.log(`  For: ${owns_building ? "building owners" : "tenants"} only`);
  if (p.open_not_stated) console.log("  Its pages don't say whether it is still open");
  for (const check of [...(max_employees ? [max_employees.check] : []), ...other_checks]) console.log(`  Check: ${check}`);
  for (const s of p.sources) console.log(`  Source: ${s.publisher}\n  ${s.url}`);
}

const section = (title: string, lines: string[]) => console.log(`\n${title} (${lines.length})${lines.map((l) => `\n  ${l}`).join("")}`);
section("DROPPED", dropped.map((d) => `${d.name} [${d.topic}]: ${d.reason}`));
section("LEFT OUT OF KEPT PROGRAMS", left_out.map((d) => `${d.name}: ${d.reason}`));
section("NOTHING FOUND", topics.filter((t) => !t.programs.length && !dropped.some((d) => d.topic === t.topic)).map((t) => `${t.topic}: ${t.pagesRead} pages read`));
section("REMOVED FROM THE DATABASE", removed);
section("FAILED, left as they were", failed.map((f) => `${f.topic}: ${f.error}`));

console.log("\nUSAGE");
for (const u of usageSummary(ctx.db, started.toISOString()).totals) {
  const spent = u.provider === "claude" ? `${u.input_tokens} tokens in, ${u.output_tokens} out` : `${u.credits} credits`;
  console.log(`  ${u.provider} (${u.source}): ${u.calls} calls, ${u.errors} errors, ${spent}`);
}
ctx.db.close();
if (failed.length && !topics.length) process.exitCode = 1;
