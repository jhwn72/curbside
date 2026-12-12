// CLI: `pnpm backfill --months 24` (from the repo root) or `pnpm --filter @curbside/api radar refresh`.
// Uses the same SQLite database, provider clients, cache, usage log and fixture mode as the server.
// Prints per-source counts and a sample; sources whose key is missing are reported as skipped.
import { createContext } from "../context.js";
import { loadEnv } from "../env.js";
import { depsFromContext, formatReport, refreshLawsuits } from "./run.js";
import { parseSources } from "./routes.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0) return process.argv[i + 1];
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
}

async function main() {
  const cmd = process.argv[2] ?? "refresh";
  const months = Number(arg("months") ?? (cmd === "backfill" ? 24 : 1));
  if (!Number.isFinite(months) || months <= 0 || months > 60) throw new Error("--months must be between 1 and 60");
  const ctx = createContext(loadEnv());
  try {
    const report = await refreshLawsuits(depsFromContext(ctx), {
      months,
      sources: parseSources(arg("sources")),
      collectOnly: process.argv.includes("--collect-only"),
      locateMax: arg("locate-max") ? Number(arg("locate-max")) : undefined,
    });
    console.log(formatReport(report));
    if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
  } finally {
    ctx.db.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
