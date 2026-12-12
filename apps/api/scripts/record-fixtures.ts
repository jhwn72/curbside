// `pnpm record-fixtures` (brief 9): runs the real pipeline live with CURBSIDE_FIXTURES=record and
// saves every provider response (Claude, Tavily, CourtListener, geocoder) under apps/api/fixtures/.
//
//   1. lawsuit radar backfill for OC          (--months, default 24; --skip-radar)
//   2. rule radar                              (--skip-rules)
//   3. for each ramble in fixtures/rambles/:   onboarding → map → email → near me → first alert
//                                              (--ramble <part of a file name> for one)
//   4. help programs                           (--skip-programs; --programs-city Westminster for statewide + one city)
//   5. fixtures/seed/*.json                    public records from the DB, for `pnpm seed`
// Rules come before the flows so rule matches get their "how this applies" recorded too.
//
// Needs ANTHROPIC_API_KEY, TAVILY_API_KEY and COURTLISTENER_TOKEN in apps/api/.env. Uses the same
// database as the server (DATABASE_PATH), so responses still in its cache cost nothing and are
// saved as fixtures too. Spending caps stop the run before a live call would go over them:
//   --max-tavily-credits 60   --max-claude-usd 2   (defaults)
//   --phase-credits radar=10,rules=25   optional Tavily caps per phase, so one phase can't use
//                                       up what the flows need
// Prints provider usage (same numbers as GET /dev/usage) at the end.
import fs from "node:fs";
import path from "node:path";
import { createApp } from "../src/app.js";
import { createContext } from "../src/context.js";
import { exportSeed } from "../src/db/seed.js";
import { runOwnerFlow } from "../src/dev/flow.js";
import { API_ROOT, loadEnv } from "../src/env.js";
import { discoverModules } from "../src/modules.js";
import { usageSummary } from "../src/lib/provider.js";
import { depsFromContext, formatReport, refreshLawsuits } from "../src/radar/run.js";
import { refreshRules } from "../src/rules/store.js";
import { refreshPrograms } from "../src/programs/refresh.js";
import { runMatching } from "../src/matching/job.js";

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const arg = (name: string, fallback: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1]! : (argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback);
};

const months = Number(arg("months", "24"));
const maxTavily = Number(arg("max-tavily-credits", "60"));
const maxClaudeUsd = Number(arg("max-claude-usd", "2"));
const onlyRamble = arg("ramble", "");
const programsCity = arg("programs-city", "") || undefined;
const phaseCredits = Object.fromEntries(
  arg("phase-credits", "").split(",").filter(Boolean).map((kv) => kv.split("=") as [string, string]).map(([k, v]) => [k, Number(v)]),
) as Record<string, number>;
let phaseKey = "";
let phaseStartCredits = 0;

/** USD per million tokens (input, output, cache read). */
const PRICES: Record<string, [number, number, number]> = {
  "claude-sonnet-5-5": [2, 10, 0.1],
  "claude-haiku-5-5": [0.1, 0.5, 0.01],
  "claude-opus-5-5": [4, 20, 0.2],
};

const env = loadEnv({ ...process.env, CURBSIDE_FIXTURES: "record", CURBSIDE_DEV_LINKS: "1" });
const missing = (["ANTHROPIC_API_KEY", "TAVILY_API_KEY", "COURTLISTENER_TOKEN"] as const).filter((k) => !env[k]);
if (missing.length) {
  console.error(`Missing ${missing.join(", ")} in apps/api/.env (scripts/set-key.sh saves one from the clipboard).`);
  process.exit(1);
}

const ctx = createContext(env);
const startedAt = new Date().toISOString();

type Spend = { tavilyCredits: number; claudeUsd: number; byModel: Record<string, { input: number; output: number; cacheRead: number; calls: number }> };
function spend(): Spend {
  const rows = ctx.db
    .prepare(
      `SELECT provider, model, COUNT(*) AS calls, COALESCE(SUM(credits),0) AS credits, COALESCE(SUM(input_tokens),0) AS input,
         COALESCE(SUM(output_tokens),0) AS output, COALESCE(SUM(cache_read_tokens),0) AS cache_read
       FROM usage WHERE source = 'live' AND ts >= ? GROUP BY provider, model`,
    )
    .all(startedAt) as { provider: string; model: string | null; calls: number; credits: number; input: number; output: number; cache_read: number }[];
  const s: Spend = { tavilyCredits: 0, claudeUsd: 0, byModel: {} };
  for (const r of rows) {
    if (r.provider === "tavily") s.tavilyCredits += r.credits;
    if (r.provider === "claude") {
      const model = r.model ?? "unknown";
      // Unknown model: price it as Opus so the cap errs on the safe side.
      const [pi, po, pc] = PRICES[model] ?? PRICES["claude-opus-5-5"]!;
      s.claudeUsd += (r.input * pi + r.output * po + r.cache_read * pc) / 1e6;
      s.byModel[model] = { input: r.input, output: r.output, cacheRead: r.cache_read, calls: r.calls };
    }
  }
  return s;
}

class BudgetExceeded extends Error {}
ctx.providers.beforeLive = (c) => {
  const s = spend();
  if (c.provider === "tavily" && s.tavilyCredits >= maxTavily)
    throw new BudgetExceeded(`Tavily cap reached (${s.tavilyCredits}/${maxTavily} credits); raise --max-tavily-credits to go on`);
  const phaseCap = phaseCredits[phaseKey];
  if (c.provider === "tavily" && phaseCap !== undefined && s.tavilyCredits - phaseStartCredits >= phaseCap)
    throw new BudgetExceeded(`Tavily cap for ${phaseKey} reached (${s.tavilyCredits - phaseStartCredits}/${phaseCap} credits)`);
  if (c.provider === "claude" && s.claudeUsd >= maxClaudeUsd)
    throw new BudgetExceeded(`Claude cap reached ($${s.claudeUsd.toFixed(2)}/$${maxClaudeUsd}); raise --max-claude-usd to go on`);
};

const report: string[] = [];
async function phase(name: string, skip: boolean, fn: () => Promise<string>, key = name.split(/[ :]/)[0]!) {
  if (skip) return void report.push(`${name}: skipped`);
  console.log(`\n== ${name}`);
  phaseKey = key;
  phaseStartCredits = spend().tavilyCredits;
  try {
    const line = await fn();
    report.push(`${name}: ${line}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`  ${name} failed: ${msg}`);
    report.push(`${name}: FAILED (${msg})`);
  }
}

await phase(`radar: lawsuits, ${months} months`, flag("skip-radar"), async () => {
  const r = await refreshLawsuits(depsFromContext(ctx), { months });
  console.log(formatReport(r));
  return `${r.totals.records} records, ${r.totals.created_this_run} new`;
});

await phase("rules: rule radar", flag("skip-rules"), async () => {
  const r = await refreshRules(ctx, { log: (m) => console.log(`  ${m}`) });
  return `${r.records.length} rule changes (${r.added} new), ${r.dropped.length} dropped`;
});

await phase("matching: all businesses", false, async () => {
  const r = runMatching(ctx.db);
  return `${r.businesses} businesses × ${r.lawsuits} lawsuits + ${r.rules} rules`;
});

const app = createApp(ctx, await discoverModules());
const ramblesDir = path.join(API_ROOT, "fixtures", "rambles");
for (const file of fs.readdirSync(ramblesDir).filter((f) => f.endsWith(".txt")).sort()) {
  if (onlyRamble && !file.includes(onlyRamble)) continue;
  await phase(`flow: ${file}`, flag("skip-flow"), async () => {
    const text = fs.readFileSync(path.join(ramblesDir, file), "utf8").trim();
    const r = await runOwnerFlow(app, ctx, text, { log: console.log });
    return r.ok
      ? `ok, ${r.map_features} on map, ${r.near_me.length} near me, ${r.alert?.items.length ?? 0} alert item(s)`
      : `stopped at ${r.steps.at(-1)?.step}: ${r.steps.at(-1)?.detail}`;
  });
}

await phase("programs" + (programsCity ? ` (statewide + ${programsCity})` : ""), flag("skip-programs"), async () => {
  const r = await refreshPrograms(ctx, { city: programsCity });
  return `${r.saved} programs saved, ${r.failed.length} topics failed`;
});

await phase("seed: snapshot", flag("skip-seed"), async () => {
  const counts = exportSeed(ctx.db, path.join(env.FIXTURES_DIR, "seed"));
  return Object.entries(counts).map(([t, n]) => `${t} ${n}`).join(", ");
});

const s = spend();
const usage = usageSummary(ctx.db, startedAt);
console.log("\n== summary");
for (const line of report) console.log(`  ${line}`);
console.log("\n== provider usage this run (GET /dev/usage?since=" + startedAt + ")");
for (const t of usage.totals)
  console.log(`  ${t.provider.padEnd(14)} ${t.source.padEnd(8)} ${String(t.calls).padStart(4)} calls  ${t.errors} errors  in ${t.input_tokens}  out ${t.output_tokens}  credits ${t.credits}`);
console.log(`  Tavily credits (live): ${s.tavilyCredits} of ${maxTavily}`);
console.log(`  Claude (live): $${s.claudeUsd.toFixed(3)} of $${maxClaudeUsd}  ${JSON.stringify(s.byModel)}`);
console.log(`\nFixtures in ${path.relative(process.cwd(), env.FIXTURES_DIR)}/. Scan before committing: pnpm --filter @curbside/api script scripts/scan-fixtures.ts`);
ctx.db.close();
