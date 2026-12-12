import { RuleChangeSchema, scoreRuleChange, WEEKLY_SUMMARY_THRESHOLD, type BusinessProfile, type RuleChange } from "@curbside/shared";
import { nowIso, parseJson, type DB } from "../db/index.js";
import type { AppContext } from "../modules.js";
import type { Log } from "./collect.js";
import { runRuleRadar, type RadarResult } from "./radar.js";
import { isDeadBill, mergeChanges, statusOn } from "./verify.js";

const CURSOR = "rules";

/** Adds new rules and updates known ones. Rules missing from a run stay: a search not finding one proves nothing. */
export function saveRules(db: DB, records: RuleChange[], seenAt = nowIso()): { added: number; updated: number } {
  const find = db.prepare("SELECT record FROM rule_changes WHERE id = ?");
  const write = db.prepare(
    `INSERT INTO rule_changes (id, title, jurisdiction, kind, status, effective_date, record, confidence, first_seen, last_seen)
     VALUES (@id, @title, @jurisdiction, @kind, @status, @effective_date, @record, @confidence, @seenAt, @seenAt)
     ON CONFLICT (id) DO UPDATE SET title = excluded.title, kind = excluded.kind, status = excluded.status,
       effective_date = excluded.effective_date, record = excluded.record, confidence = excluded.confidence, last_seen = excluded.last_seen`,
  );
  let added = 0;
  db.transaction(() => {
    for (const record of records) {
      const old = parseJson<RuleChange | null>((find.get(record.id) as { record: string } | undefined)?.record, null);
      if (!old) added++;
      // The newest reading wins, keeping sources and a date found earlier.
      const sources = old ? mergeChanges([{ ...record, confidence: 1 }, { ...old, confidence: 0 }])[0]!.sources : record.sources;
      const effective_date = record.effective_date ?? old?.effective_date;
      const merged: RuleChange = { ...record, sources, ...(effective_date && { effective_date }) };
      write.run({ ...merged, effective_date: effective_date ?? null, record: JSON.stringify(merged), seenAt });
    }
  })();
  return { added, updated: records.length - added };
}

/** Bills die when their session ends, and no page announces it. One the radar hasn't confirmed since then is removed. */
export function removeDeadBills(db: DB, now = new Date()): number {
  const rows = db.prepare("SELECT id, record, last_seen FROM rule_changes WHERE kind = 'bill'").all() as { id: string; record: string; last_seen: string }[];
  const dead = rows.filter((row) => isDeadBill(RuleChangeSchema.parse(JSON.parse(row.record)), row.last_seen, now));
  const remove = db.prepare("DELETE FROM rule_changes WHERE id = ?");
  db.transaction(() => dead.forEach(({ id }) => remove.run(id)))();
  return dead.length;
}

/** Every stored rule with today's status, soonest or most recent first. */
export function listRules(db: DB, now = new Date()): RuleChange[] {
  const rows = db.prepare("SELECT record FROM rule_changes ORDER BY effective_date DESC, last_seen DESC").all() as { record: string }[];
  return rows.map((row) => {
    const rule = RuleChangeSchema.parse(JSON.parse(row.record));
    return { ...rule, status: statusOn(rule.status, rule.effective_date, now) };
  });
}

/** Rules worth showing this business, best match first. */
export function rulesFor(profile: BusinessProfile, rules: RuleChange[]): RuleChange[] {
  return rules
    .map((rule) => ({ rule, score: scoreRuleChange(profile, rule).score }))
    .filter(({ score }) => score >= WEEKLY_SUMMARY_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .map(({ rule }) => rule);
}

export type RefreshResult = RadarResult & { added: number; updated: number };

let running: Promise<RefreshResult> | undefined;

/** Runs the radar and stores the result. A second call while one is running shares it. */
export function refreshRules(ctx: AppContext, options: { log?: Log; fetch?: typeof fetch; now?: Date } = {}): Promise<RefreshResult> {
  running ??= (async () => {
    removeDeadBills(ctx.db, options.now);
    const result = await runRuleRadar({ tavily: ctx.tavily, claude: ctx.claude, known: listRules(ctx.db), ...options });
    const counts = saveRules(ctx.db, result.records);
    const at = nowIso();
    ctx.db
      .prepare(
        `INSERT INTO source_cursors (source, last_seen, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (source) DO UPDATE SET last_seen = excluded.last_seen, updated_at = excluded.updated_at`,
      )
      .run(CURSOR, at, at);
    return { ...result, ...counts };
  })().finally(() => (running = undefined));
  return running;
}

/** True when the last finished run was at least a day ago. Stored, so a restart doesn't trigger another run. */
export function refreshIsDue(db: DB, now = new Date()): boolean {
  const row = db.prepare("SELECT last_seen FROM source_cursors WHERE source = ?").get(CURSOR) as { last_seen: string } | undefined;
  return !row || now.getTime() - Date.parse(row.last_seen) >= 24 * 3_600_000;
}
