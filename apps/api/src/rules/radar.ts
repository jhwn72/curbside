import type { RuleChange } from "@curbside/shared";
import { MissingKeyError } from "../lib/provider.js";
import { billIdOf, billStatuses, isProposedBill } from "./bills.js";
import { collectPages, pageKey, type Log, type Page, type Tavily } from "./collect.js";
import { extractChanges, type Claude } from "./extract.js";
import { searches } from "./sources.js";
import { mergeChanges, toRuleChange } from "./verify.js";

export type RadarDeps = {
  tavily: Tavily;
  claude: Claude;
  /** Rules already stored, so a rule found again under another name keeps its id. */
  known?: RuleChange[];
  fetch?: typeof fetch;
  now?: Date;
  monthsBack?: number;
  log?: Log;
};
export type RadarResult = {
  records: RuleChange[];
  /** Ids of stored bills that are no longer confirmed as alive. */
  gone: string[];
  dropped: { title: string; reason: string }[];
  topics: { topic: string; pages: number; found: number; error?: string }[];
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
  const { tavily, claude, known: stored = [], fetch: get = fetch, now = new Date(), monthsBack = 24, log = () => {} } = deps;
  const dropped: RadarResult["dropped"] = [];
  const plan = searches(now);

  const collected = await Promise.allSettled(plan.map((search) => collectPages(tavily, search, log)));

  // A page found by two topics is read once.
  const seen = new Set<string>();
  const isNew = (page: Page) => !seen.has(pageKey(page.url)) && seen.add(pageKey(page.url));

  // One topic at a time, so each can recognize the rules found by those before it.
  const known = [...stored];
  const results: (RadarResult["topics"][number] & { records: RuleChange[] })[] = [];
  for (const [i, { topic }] of plan.entries()) {
    const result = { topic, pages: 0, found: 0, records: [] as RuleChange[] };
    const search = collected[i]!;
    if (search.status === "rejected") {
      if (search.reason instanceof MissingKeyError) throw search.reason; // setup problem: the route answers 503
      results.push({ ...result, error: `search failed: ${String(search.reason)}` });
      continue;
    }
    const pages = search.value.filter(isNew);
    result.pages = pages.length;
    try {
      const found = pages.length ? await extractChanges(claude, pages, known, now) : [];
      log(`[${topic}] read ${pages.length} pages, found ${found.length}`);
      result.found = found.length;
      for (const change of found) {
        const record = toRuleChange(change, pages, now, monthsBack, known);
        if ("dropped" in record) {
          dropped.push({ title: change.title, reason: record.dropped });
          continue;
        }
        result.records.push(record);
        if (!known.some((k) => k.id === record.id)) known.push(record);
      }
      results.push(result);
    } catch (error) {
      if (error instanceof MissingKeyError) throw error;
      results.push({ ...result, error: `reading failed: ${String(error)}` });
    }
  }
  if (results.every((r) => "error" in r)) throw new Error(`Every topic failed. First: ${results[0]!.error}`);

  const merged = mergeChanges(results.flatMap((r) => r.records));
  const bills = [...merged, ...stored].filter(isProposedBill);
  const status = await billStatuses(tavily, bills.flatMap((b) => billIdOf(b) ?? []), log);
  const statusOf = (rule: RuleChange) => status.get(billIdOf(rule) ?? "");

  const records: RuleChange[] = [];
  for (const record of merged) {
    if (isProposedBill(record) && statusOf(record) !== "active") {
      dropped.push({ title: record.title, reason: statusOf(record) ? "bill is no longer active" : "bill status could not be confirmed" });
      continue;
    }
    const dead = await Promise.all(record.sources.map((s) => isDead(s.url, get)));
    const sources = record.sources.filter((_, i) => !dead[i]);
    if (sources.length) records.push({ ...record, sources });
    else dropped.push({ title: record.title, reason: "every source link is dead" });
  }
  records.sort((a, b) => (b.effective_date ?? "").localeCompare(a.effective_date ?? ""));
  const gone = stored.filter((s) => isProposedBill(s) && statusOf(s) !== "active" && !records.some((r) => r.id === s.id)).map((s) => s.id);
  return { records, gone, dropped, topics: results.map(({ records: _, ...topic }) => topic) };
}
