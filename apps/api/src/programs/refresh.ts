// Re-reads the official pages and updates the help_programs table.
import { OC_CITIES } from "../rules/sources.js";
import { parseJson, type DB } from "../db/index.js";
import { MissingKeyError } from "../lib/provider.js";
import type { AppContext } from "../modules.js";
import { extractPrograms } from "./extract.js";
import { officialPublisher, TARGETS, type Target } from "./targets.js";
import { HelpProgramSchema, type HelpProgram, type Page } from "./types.js";
import { localDay, toProgram } from "./verify.js";

const MAX_CHARS = 20_000;
const AT_ONCE = 4;

export type RefreshReport = {
  saved: number;
  removed: string[];
  dropped: { topic: string; name: string; reason: string }[];
  /** Topics a provider failed on. Their programs are left as they were. */
  failed: { topic: string; error: string }[];
};

type Checked = { topic: string; pagesRead: number; programs: HelpProgram[] };

/** Programs to show today, optionally only those open to one city. City programs come first. */
export function listPrograms(db: DB, city?: string, now = new Date()): HelpProgram[] {
  const rows = db.prepare("SELECT record FROM help_programs ORDER BY id").all() as { record: string }[];
  const order = ["city", "california", "federal"];
  return rows
    .flatMap((r) => HelpProgramSchema.safeParse(parseJson(r.record, null)).data ?? [])
    .filter((p) => (!city || !p.city || p.city === city) && (!p.deadline || p.deadline >= localDay(now)))
    .sort((a, b) => order.indexOf(a.jurisdiction) - order.indexOf(b.jurisdiction));
}

// The same page with a #fragment or trailing slash is still the same page.
const pageKey = (url: string) => url.replace(/#.*$/, "").replace(/\/$/, "");

/** Finds official pages by search, then reads them along with the known ones and any we already cite. */
async function readPages(ctx: AppContext, { topic, urls = [], query, domains }: Target): Promise<Page[]> {
  const rows = ctx.db.prepare("SELECT record FROM help_programs WHERE topic = ?").all(topic) as { record: string }[];
  const cited = rows.flatMap((r) => parseJson<HelpProgram | null>(r.record, null)?.sources ?? []);
  const { results } = await ctx.tavily.search(query, { searchDepth: "advanced", maxResults: 4, includeDomains: domains });

  const wanted = new Map<string, { url: string; title: string }>();
  for (const page of [...cited, ...urls.map((url) => ({ url, title: "" })), ...results]) {
    if (officialPublisher(page.url, domains) && !wanted.get(pageKey(page.url))?.title) wanted.set(pageKey(page.url), page);
  }
  if (!wanted.size) return [];
  const read = await ctx.tavily.extract([...wanted.values()].slice(0, 20).map((p) => p.url), { extractDepth: "advanced", format: "markdown" });
  return read.results.flatMap(({ url, title, rawContent }) => {
    const publisher = officialPublisher(url, domains);
    const content = rawContent?.trim().slice(0, MAX_CHARS);
    return publisher && content ? [{ title: title || wanted.get(pageKey(url))?.title || publisher, url, publisher, content }] : [];
  });
}

async function check(ctx: AppContext, target: Target, now: Date, report: RefreshReport): Promise<Checked> {
  const pages = await readPages(ctx, target);
  const programs = new Map<string, HelpProgram>();
  for (const found of pages.length ? await extractPrograms(ctx, target, pages, now) : []) {
    const program = toProgram(found, target, pages, now);
    if ("dropped" in program) report.dropped.push({ topic: target.topic, name: found.name, reason: program.dropped });
    else if (!programs.has(program.id)) programs.set(program.id, program);
  }
  return { topic: target.topic, pagesRead: pages.length, programs: [...programs.values()] };
}

/**
 * Checks every target (or only the statewide ones plus one city) and saves the result.
 * A program is removed once its topic was checked and no readable page supports it any more.
 * When a provider fails, or no page at all can be read, that is an outage and nothing is removed.
 */
export async function refreshPrograms(ctx: AppContext, opts: { city?: string; now?: Date } = {}): Promise<RefreshReport> {
  const now = opts.now ?? new Date();
  const report: RefreshReport = { saved: 0, removed: [], dropped: [], failed: [] };
  const checked: Checked[] = [];
  const queue = TARGETS.filter((t) => !opts.city || !t.city || t.city === opts.city);
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let target = queue.shift(); target; target = queue.shift()) {
        try {
          checked.push(await check(ctx, target, now, report));
        } catch (err) {
          if (err instanceof MissingKeyError) throw err;
          report.failed.push({ topic: target.topic, error: err instanceof Error ? err.message : String(err) });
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
    for (const { topic, programs } of checked) {
      for (const p of programs) upsert.run({ id: p.id, topic, record: JSON.stringify(p), checked_at: p.checked_at });
      report.saved += programs.length;
      for (const { id } of idsFor.all(topic) as { id: string }[]) {
        if (programs.some((p) => p.id === id)) continue;
        remove.run(id);
        report.removed.push(id);
      }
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
