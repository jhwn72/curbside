// CLI: `pnpm backfill --months 24` (from the repo root) or `pnpm --filter @curbside/api radar refresh`.
// Prints per-source counts and a sample. Exit code 0 even when sources are skipped for missing keys,
// so the run report always shows what ran and what needs a key.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { depsFromEnv, formatReport, refreshLawsuits } from "./run";
import { SOURCE_IDS, type SourceId } from "./schema";
import { JsonFileStore } from "./store";

export const DEFAULT_STORE_PATH = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../data/radar.json");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0) return process.argv[i + 1];
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
}

async function main() {
  const cmd = process.argv[2] ?? "refresh";
  const months = Number(arg("months") ?? (cmd === "backfill" ? 24 : 1));
  if (!Number.isFinite(months) || months <= 0 || months > 60) throw new Error("--months must be between 1 and 60");
  const sources = arg("sources")?.split(",").filter((s): s is SourceId => (SOURCE_IDS as string[]).includes(s));
  const store = new JsonFileStore(process.env.RADAR_STORE_PATH ?? DEFAULT_STORE_PATH);
  const report = await refreshLawsuits(depsFromEnv(store), { months, sources, collectOnly: process.argv.includes("--collect-only") });
  console.log(formatReport(report));
  if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
