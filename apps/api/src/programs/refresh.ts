// Re-reads the official pages and updates the help_programs table.
import { OC_CITIES } from "../rules/sources.js";
import { parseJson, type DB } from "../db/index.js";
import { MissingKeyError } from "../lib/provider.js";
import type { AppContext } from "../modules.js";
import { extractPrograms } from "./extract.js";
import { knownUrls, outdated, pageKey, publisherFor, TARGETS, type Target } from "./targets.js";
import { HelpProgramSchema, type HelpProgram, type Page } from "./types.js";
import { localDay, toProgram } from "./verify.js";

const MAX_CHARS = 20_000;
const AT_ONCE = 4;

export type RefreshReport = {
  saved: number;
  /** Every topic checked. No pages read means its sites were blocked, gone or had nothing. */
  topics: Checked[];
  removed: string[];
  dropped: { topic: string; name: string; reason: string }[];
  /** Amounts and conditions missing from programs we did save, and why. */
  left_out: { topic: string; name: string; reason: string }[];
  /** Topics a provider failed on. Their programs are left as they were. */
  failed: { topic: string; error: string }[];
};

type Checked = { topic: string; pagesRead: number; programs: HelpProgram[] };

/** A program no refresh has confirmed for this long is no longer shown. */
const MAX_AGE_DAYS = 30;

/** Programs to show today, optionally only those open to one city. City programs come first. */
export function listPrograms(db: DB, city?: string, now = new Date()): HelpProgram[] {
  const rows = db.prepare("SELECT record FROM help_programs ORDER BY id").all() as { record: string }[];
  const order = ["city", "california", "federal"];
  return rows
    .flatMap((r) => HelpProgramSchema.safeParse(parseJson(r.record, null)).data ?? [])
    .filter((p) => (!city || !p.city || p.city === city) && (!p.deadline || p.deadline >= localDay(now)))
    .filter((p) => now.getTime() - Date.parse(p.checked_at) < MAX_AGE_DAYS * 86_400_000)
    .sort((a, b) => order.indexOf(a.jurisdiction) - order.indexOf(b.jurisdiction));
}

/** Page text can't close its own <source> block in the prompt or open another one. */
const plain = (text: string) => text.replace(/<(?=\s*\/?\s*source)/gi, "");

/** Finds official pages by search, then reads them along with the known ones and any we already cite. */
async function readPages(ctx: AppContext, target: Target, now: Date): Promise<Page[]> {
  const { topic, city, query, domains } = target;
  const rows = ctx.db.prepare("SELECT record FROM help_programs WHERE topic = ?").all(topic) as { record: string }[];
  const cited = rows.flatMap((r) => parseJson<HelpProgram | null>(r.record, null)?.sources ?? []);
  const { results } = await ctx.tavily.search(query, { searchDepth: "advanced", maxResults: 4, includeDomains: domains });

  const wanted = new Map<string, { url: string; title: string }>();
  for (const page of [...cited, ...knownUrls(target, now).map((url) => ({ url, title: "" })), ...results]) {
    if (publisherFor(page.url, target) && !outdated(page.url, now) && !wanted.get(pageKey(page.url))?.title) wanted.set(pageKey(page.url), page);
  }
  if (!wanted.size) return [];
  const read = await ctx.tavily.extract([...wanted.values()].slice(0, 20).map((p) => p.url), { extractDepth: "advanced", format: "markdown" });
  return read.results.flatMap(({ url, title, rawContent }) => {
    const publisher = publisherFor(url, target);
    const content = plain(rawContent ?? "").trim().slice(0, MAX_CHARS);
    // A partner serves many cities, so its page counts only while it names this one.
    if (publisher === target.partner?.publisher && !content.includes(`City of ${city}`)) return [];
    return publisher && content ? [{ title: plain(title || wanted.get(pageKey(url))?.title || publisher), url, publisher, content }] : [];
  });
}

async function check(ctx: AppContext, target: Target, now: Date, report: RefreshReport): Promise<Checked> {
  const pages = await readPages(ctx, target, now);
  const programs = new Map<string, HelpProgram>();
  for (const found of pages.length ? await extractPrograms(ctx, target, pages, now) : []) {
    const leftOut: RefreshReport["left_out"] = [];
    const program = toProgram(found, target, pages, now, (reason) => leftOut.push({ topic: target.topic, name: found.name, reason }));
    if ("dropped" in program) report.dropped.push({ topic: target.topic, name: found.name, reason: program.dropped });
    else if (!programs.has(program.id)) {
      programs.set(program.id, program);
      report.left_out.push(...leftOut);
    }
  }
  return { topic: target.topic, pagesRead: pages.length, programs: [...programs.values()] };
}

/**
 * Checks every target (or only the statewide ones plus one city) and saves the result.
 * A program is removed once its topic's pages were read and none supports it any more.
 * When a provider fails, or none of a topic's pages can be read, its programs stay as they were.
 * A call while a refresh that covers it is running shares that one; any other waits its turn.
 */
export function refreshPrograms(ctx: AppContext, opts: RefreshOptions = {}): Promise<RefreshReport> {
  if (running && (!running.city || running.city === opts.city)) return running.report;
  const before = running?.report.catch(() => {});
  const mine = {
    city: opts.city,
    report: (async () => (await before, refresh(ctx, opts)))().finally(() => {
      if (running === mine) running = undefined;
    }),
  };
  running = mine;
  return mine.report;
}

type RefreshOptions = { city?: string; now?: Date };
let running: { city?: string; report: Promise<RefreshReport> } | undefined;

async function refresh(ctx: AppContext, opts: RefreshOptions): Promise<RefreshReport> {
  const now = opts.now ?? new Date();
  const report: RefreshReport = { saved: 0, topics: [], removed: [], dropped: [], left_out: [], failed: [] };
  const checked = report.topics;
  const queue = TARGETS.filter((t) => !opts.city || !t.city || t.city === opts.city);
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let target = queue.shift(); target; target = queue.shift()) {
        try {
          checked.push(await check(ctx, target, now, report));
        } catch (err) {
          if (err instanceof MissingKeyError) throw err;
          report.failed.push({ topic: target.topic, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
        }
      }
    }),
  );
  if (!checked.some((c) => c.pagesRead > 0)) return report;

  const upsert = ctx.db.prepare(
    `INSERT INTO help_programs (id, topic, record, checked_at) VALUES (@id, @topic, @record, @checked_at)
     ON CONFLICT(id) DO UPDATE SET topic = excluded.topic, record = excluded.record, checked_at = excluded.checked_at`,
  );
  const idsFor = ctx.db.prepare("SELECT id FROM help_programs WHERE topic = ?");
  const remove = ctx.db.prepare("DELETE FROM help_programs WHERE id = ?");
  ctx.db.transaction(() => {
    for (const { topic, programs, pagesRead } of checked) {
      if (!pagesRead) continue;
      for (const p of programs) upsert.run({ id: p.id, topic, record: JSON.stringify(p), checked_at: p.checked_at });
      report.saved += programs.length;
      for (const { id } of idsFor.all(topic) as { id: string }[]) {
        if (programs.some((p) => p.id === id)) continue;
        remove.run(id);
        report.removed.push(id);
      }
    }
    // Programs from a topic we no longer have would otherwise stay forever.
    const topics = new Set(TARGETS.map((t) => t.topic));
    for (const { id, topic } of ctx.db.prepare("SELECT id, topic FROM help_programs").all() as { id: string; topic: string }[]) {
      if (topics.has(topic)) continue;
      remove.run(id);
      report.removed.push(id);
    }
    if (!opts.city) {
      ctx.db
        .prepare(
          `INSERT INTO source_cursors (source, last_seen) VALUES ('programs', @at)
           ON CONFLICT(source) DO UPDATE SET last_seen = @at, updated_at = @at`,
        )
        .run({ at: now.toISOString() });
    }
  })();
  return report;
}

/** True a week after the last full refresh. The first one is started by hand, so a new setup never spends credits by surprise. */
export function refreshDue(db: DB, now = new Date()): boolean {
  const row = db.prepare("SELECT last_seen FROM source_cursors WHERE source = 'programs'").get() as { last_seen: string } | undefined;
  return row !== undefined && now.getTime() - Date.parse(row.last_seen) >= 7 * 86_400_000;
}

/** The official spelling of an Orange County city, or undefined. */
export const ocCity = (name: string) =>
  Object.keys(OC_CITIES).find((c) => c.toLowerCase() === name.replace(/,.*$/, "").trim().toLowerCase());
