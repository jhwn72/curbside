// Try it on real matches: writes the note for a few matches in the local database
// and prints everything needed to judge it. Costs a few Claude and Tavily calls.
//
//   pnpm --filter @curbside/api script src/applicability/run.ts        3 matches
//   pnpm --filter @curbside/api script src/applicability/run.ts 5      5 matches
import { pathToFileURL } from "node:url";
import { createContext, type AppContext } from "../context.js";
import { loadEnv } from "../env.js";
import { fillApplicability, getMatchesFor, matchBusiness, matchesStale, type MatchItem } from "../matching/job.js";
import { loadBusinesses, loadLawsuits, loadRuleChanges } from "../matching/records.js";
import { sourcesFor } from "./index.js";
import { createProvider } from "./provider.js";

type Print = (line: string) => void;

export async function preview(ctx: AppContext, limit: number, log: Print): Promise<void> {
  // Saved text must not be able to control the terminal.
  const print: Print = (line) => log(line.replace(/[^\P{Cc}\n]/gu, ""));
  const { db, env } = ctx;
  const keys = (["ANTHROPIC_API_KEY", "TAVILY_API_KEY"] as const).filter((k) => !env[k] && env.CURBSIDE_FIXTURES !== "1");
  const missing = keys.map((k) => `${k} is not set.\n  Next: add it to apps/api/.env`);

  const businesses = loadBusinesses(db);
  const lawsuits = loadLawsuits(db);
  const rules = loadRuleChanges(db);
  const unusable = businesses.invalid.length + lawsuits.invalid.length + rules.invalid.length;
  print(`Database: ${env.DATABASE_PATH}`);
  print(`${businesses.items.length} businesses, ${lawsuits.items.length} lawsuits, ${rules.items.length} rule changes`);
  if (unusable) print(`${unusable} saved row${unusable === 1 ? "" : "s"} can't be used (invalid, low confidence or no working source)`);

  if (!businesses.items.length) {
    missing.push(
      "There are no businesses.\n  Next: start the API and the web app, and finish onboarding:\n" +
        "  pnpm --filter @curbside/api dev\n  pnpm --filter @curbside/web dev",
    );
  }
  if (!lawsuits.items.length && !rules.items.length) {
    missing.push("There are no lawsuits or rule changes.\n  Next: pnpm backfill --months 24");
  }

  // The same step the feed takes: scoring is free, so do it if it hasn't run for this profile.
  for (const p of businesses.items) if (matchesStale(db, p)) matchBusiness(db, p.id);
  const all = businesses.items
    .flatMap((profile) => getMatchesFor(db, profile.id).map((item) => ({ profile, item })))
    .sort((a, b) => b.item.score - a.item.score);
  if (!all.length && businesses.items.length && (lawsuits.items.length || rules.items.length)) {
    missing.push(
      "No record matches any business: none is near one, of its type, or about something it has.\n" +
        "  Next: add more records with pnpm backfill --months 24, or fill in more of the profile",
    );
  }

  const held = all.filter((m) => m.item.applicability_status === "dashboard_only").length;
  if (held) print(`${held} held back earlier: rejected twice. They are tried again when the record or profile changes.`);
  const pending = all.filter((m) => m.item.applicability_status === "pending");
  const saved = all.filter((m) => m.item.applicability_status === "ready");
  const chosen = (pending.length ? pending : saved).slice(0, limit);
  const blocked = pending.length > 0 && keys.length > 0;
  if (blocked || !chosen.length) {
    if (missing.length) print(`\nCan't write anything yet:\n\n${missing.join("\n\n")}`);
    else print("\nNothing left to write.");
    return;
  }
  if (!pending.length) print("Every match already has its text. Showing what is saved, no calls made.");

  const firstUsage = (db.prepare("SELECT IFNULL(MAX(id), 0) AS id FROM usage").get() as { id: number }).id;
  const provider = createProvider((_req, problems, output) => {
    print(`\nREJECTED: ${problems.join("\n  ")}`);
    if (output) print(`  It said: ${output.why_it_matters}\n${output.checks.map((c) => `  - ${c.text} [${c.source_index}]`).join("\n")}`);
  });
  for (const [i, { profile, item }] of chosen.entries()) {
    print(`\n${"=".repeat(40)}\n${i + 1} of ${chosen.length}: ${titleOf(item)}`);
    print(`For: ${profile.name ?? "(no name)"}, ${profile.city ?? "(no city)"} | score ${item.score} | ${profile.owner_language}`);
    const [done] = await fillApplicability(ctx, profile, [item], provider); // one at a time, so the output stays readable
    const note = done!.applicability;
    if (!note) {
      print(
        done!.applicability_status === "dashboard_only"
          ? "\nHELD BACK: no accepted text, so it never goes in an email."
          : "\nFAILED: the reason is in the [matching] line above. Run this again to retry.",
      );
      continue;
    }
    print(`\nWHY IT MATTERS\n${note.why_it_matters}\n\nCHECKS`);
    const sources = sourcesFor(db, profile.id, item.kind, item.record);
    note.checks.forEach((c, n) => {
      const source = sources[c.source_index];
      print(`${n + 1}. ${c.text}${c.rule_ref ? ` (${c.rule_ref})` : ""}`);
      print(source ? `   ${source.title}\n   ${source.url}` : "   NO SOURCE: this is a bug");
    });
  }

  const used = db
    .prepare(
      `SELECT IFNULL(SUM(input_tokens), 0) AS i, IFNULL(SUM(output_tokens), 0) AS o, IFNULL(SUM(credits), 0) AS credits,
         COUNT(CASE WHEN provider = 'claude' AND source = 'live' THEN 1 END) AS claude,
         COUNT(CASE WHEN provider = 'tavily' AND source = 'live' THEN 1 END) AS tavily
       FROM usage WHERE id > ?`,
    )
    .get(firstUsage) as { i: number; o: number; credits: number; claude: number; tavily: number };
  print(`\n${"=".repeat(40)}\nClaude tokens: ${used.i} in, ${used.o} out (${used.claude} notes asked for)`);
  print(`Tavily: ${used.tavily} pages read, ${used.credits} credits`);
}

const titleOf = (m: MatchItem) =>
  m.kind === "rule" ? `Rule: ${m.record.title} (${m.record.status})` : `Lawsuit: ${m.record.business_name}, ${m.record.city}`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const limit = Number(args.find((a) => !a.startsWith("--"))?.trim() ?? args.find((a) => a.startsWith("--limit="))?.slice(8) ?? 3);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    console.error("Give a number of matches from 1 to 50, for example: run.ts 5");
    process.exit(1);
  }
  const ctx = createContext(loadEnv());
  try {
    await preview(ctx, limit, console.log);
  } finally {
    ctx.db.close();
  }
}
