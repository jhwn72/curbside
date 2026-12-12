import type { RuleChange } from "@curbside/shared";
import { collectPages, pageKey, type Log, type Page, type Tavily } from "./collect";
import { extractChanges, type Claude, type Usage } from "./extract";
import { searches } from "./sources";
import { mergeChanges, toRuleChange } from "./verify";

export type RadarDeps = { tavily: Tavily; claude: Claude; fetch?: typeof fetch; now?: Date; monthsBack?: number; log?: Log };
export type RadarResult = {
  records: RuleChange[];
  dropped: { title: string; reason: string }[];
  topics: { topic: string; pages: number; found: number; error?: string }[];
  usage: Usage;
};

/** True only when the site says the page is gone. Government sites often block scripts, which is not the same. */
async function isDead(url: string, get: typeof fetch): Promise<boolean> {
  try {
    const { status, body } = await get(url, { signal: AbortSignal.timeout(15_000) });
    await body?.cancel();
    return status === 404 || status === 410;
  } catch {
    return false;
  }
}

/** Finds recent and upcoming accessibility rule changes. Throws only if every topic failed. */
export async function runRuleRadar(deps: RadarDeps): Promise<RadarResult> {
  const { tavily, claude, fetch: get = fetch, now = new Date(), monthsBack = 24, log = () => {} } = deps;
  const usage: Usage = { input: 0, output: 0 };
  const dropped: RadarResult["dropped"] = [];
  const plan = searches(now);

  const collected = await Promise.allSettled(plan.map((search) => collectPages(tavily, search, log)));

  // A page found by two topics is read once.
  const seen = new Set<string>();
  const isNew = (page: Page) => !seen.has(pageKey(page.url)) && seen.add(pageKey(page.url));

  const results = await Promise.all(
    plan.map(async ({ topic }, i) => {
      const search = collected[i];
      if (search.status === "rejected") return { topic, pages: 0, found: 0, records: [], error: `search failed: ${String(search.reason)}` };
      const pages = search.value.filter(isNew);
      if (!pages.length) return { topic, pages: 0, found: 0, records: [] };
      try {
        const found = await extractChanges(claude, pages, now, usage);
        log(`[${topic}] read ${pages.length} pages, found ${found.length}`);
        const records = found.flatMap((change) => {
          const result = toRuleChange(change, pages, now, monthsBack);
          if (!("dropped" in result)) return [result];
          dropped.push({ title: change.title, reason: result.dropped });
          return [];
        });
        return { topic, pages: pages.length, found: found.length, records };
      } catch (error) {
        return { topic, pages: pages.length, found: 0, records: [], error: `reading failed: ${String(error)}` };
      }
    }),
  );
  if (results.every((r) => "error" in r)) throw new Error(`Every topic failed. First: ${results[0].error}`);

  const merged = mergeChanges(results.flatMap((r) => r.records));
  const records: RuleChange[] = [];
  for (const record of merged) {
    const dead = await Promise.all(record.sources.map((s) => isDead(s.url, get)));
    const sources = record.sources.filter((_, i) => !dead[i]);
    if (sources.length) records.push({ ...record, sources });
    else dropped.push({ title: record.title, reason: "every source link is dead" });
  }
  records.sort((a, b) => (b.effective_date ?? "").localeCompare(a.effective_date ?? ""));
  return { records, dropped, topics: results.map(({ records: _, ...topic }) => topic), usage };
}
