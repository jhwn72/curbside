import { RuleChangeSchema, scoreRuleChange, WEEKLY_SUMMARY_THRESHOLD, type BusinessProfile, type RuleChange } from "@curbside/shared";
import { nowIso, parseJson, type DB } from "../db/index.js";
import type { AppContext } from "../modules.js";
import { billIdOf, isProposedBill, sessionIsOver } from "./bills.js";
import type { Log } from "./collect.js";
import { runRuleRadar, type RadarResult } from "./radar.js";
import { compareAge, joinReadings, joinSources, statusOn, type Finding } from "./verify.js";

const CURSOR = "rules";

const onDay = (rule: Finding, day: Date): Finding => ({ ...rule, status: statusOn(rule.status, rule.effective_date, day) });

/** What to store after a new reading of a rule already on file. */
function mergeStored(record: Finding, old: Finding, day: Date): Finding {
  const sources = joinSources(old.sources, record.sources);
  if (compareAge(record, old) < 0) return { ...old, sources };
  const joined = onDay(joinReadings(record, old), day);
  const changed = joined.status !== old.status || joined.effective_date !== old.effective_date || joined.last_action !== old.last_action;
  // Same news in other words: keep ours, because new wording makes matching write every owner's note again.
  return changed ? joined : { ...old, sources, confidence: record.confidence };
}

/** Adds new rules and updates known ones. Rules missing from a run stay: a search not finding one proves nothing. */
export function saveRules(db: DB, records: Finding[], seenAt = nowIso()): { added: number; updated: number } {
  const find = db.prepare("SELECT record, last_action FROM rule_changes WHERE id = ?");
  const write = db.prepare(
    `INSERT INTO rule_changes (id, title, jurisdiction, kind, status, effective_date, last_action, record, confidence, first_seen, last_seen)
     VALUES (@id, @title, @jurisdiction, @kind, @status, @effective_date, @last_action, @record, @confidence, @seenAt, @seenAt)
     ON CONFLICT (id) DO UPDATE SET title = excluded.title, kind = excluded.kind, status = excluded.status, effective_date = excluded.effective_date,
       last_action = excluded.last_action, record = excluded.record, confidence = excluded.confidence, last_seen = excluded.last_seen`,
  );
  const day = new Date(seenAt);
  let added = 0;
  db.transaction(() => {
    for (const record of records) {
      const row = find.get(record.id) as { record: string; last_action: string | null } | undefined;
      if (!row) added++;
      const old = RuleChangeSchema.safeParse(parseJson(row?.record, null)).data;
      const merged = old ? mergeStored(record, onDay({ ...old, ...(row?.last_action && { last_action: row.last_action }) }, day), day) : onDay(record, day);
      const rule = RuleChangeSchema.parse(merged); // leaves out last_action, which has its own column
      write.run({ ...rule, effective_date: rule.effective_date ?? null, last_action: merged.last_action ?? null, record: JSON.stringify(rule), seenAt });
    }
  })();
  return { added, updated: records.length - added };
}

const PROGRAM_DAYS = 30;

function removeRules(db: DB, ids: string[]): number {
  const remove = db.prepare("DELETE FROM rule_changes WHERE id = ?");
  db.transaction(() => ids.forEach((id) => remove.run(id)))();
  return ids.length;
}

/** Removes proposed bills whose session ended, and programs not seen open for a month. No page announces either. */
export function removeOutdated(db: DB, now = new Date()): number {
  const oldest = new Date(now.getTime() - PROGRAM_DAYS * 86_400_000).toISOString();
  const outdated = storedRules(db).filter(({ rule, last_seen }) =>
    isProposedBill(rule) ? sessionIsOver(billIdOf(rule), last_seen, now) : rule.status === "program_open" && last_seen < oldest);
  return removeRules(db, outdated.map(({ rule }) => rule.id));
}

/** Stored rules, latest effective date first. A row that no longer fits the schema is skipped, so it can't break the list. */
function storedRules(db: DB): { rule: RuleChange; last_seen: string }[] {
  const rows = db.prepare("SELECT id, record, last_seen FROM rule_changes ORDER BY effective_date DESC, last_seen DESC").all() as { id: string; record: string; last_seen: string }[];
  return rows.flatMap(({ id, record, last_seen }) => {
    const { data } = RuleChangeSchema.safeParse({ ...parseJson<object>(record, {}), id });
    return data ? [{ rule: data, last_seen }] : [];
  });
}

/** Every stored rule with today's status. */
export function listRules(db: DB, now = new Date()): RuleChange[] {
  return storedRules(db).map(({ rule }) => ({ ...rule, status: statusOn(rule.status, rule.effective_date, now) }));
}

/**
 * Saves the status the calendar gives each stored rule today, because matching and emails read the stored one.
 * last_seen stays: nothing was seen. Matching sees the rule as changed, so "how this applies to you" is written again.
 */
export function updateStatuses(db: DB, now = new Date()): number {
  const write = db.prepare("UPDATE rule_changes SET status = ?, record = ? WHERE id = ?");
  const changed = storedRules(db).flatMap(({ rule }) => {
    const status = statusOn(rule.status, rule.effective_date, now);
    return status === rule.status ? [] : [{ ...rule, status }];
  });
  db.transaction(() => changed.forEach((rule) => write.run(rule.status, JSON.stringify(rule), rule.id)))();
  return changed.length;
}

/** Rules worth showing this business, best match first. One that covers every business but no physical feature scores low, yet still applies. */
export function rulesFor(profile: BusinessProfile, rules: RuleChange[]): RuleChange[] {
  return rules
    .map((rule) => ({ rule, ...scoreRuleChange(profile, rule) }))
    .filter(({ rule, score, applies }) => score >= WEEKLY_SUMMARY_THRESHOLD || (applies && rule.affects_business_types === "all" && !rule.affects_features.length))
    .sort((a, b) => b.score - a.score)
    .map(({ rule }) => rule);
}

export type RefreshResult = RadarResult & { added: number; updated: number };

let running: Promise<RefreshResult> | undefined;

/** Runs the radar and stores the result. A second call while one is running shares it. */
export function refreshRules(ctx: AppContext, options: { log?: Log; fetch?: typeof fetch; now?: Date } = {}): Promise<RefreshResult> {
  running ??= (async () => {
    removeOutdated(ctx.db, options.now);
    updateStatuses(ctx.db, options.now);
    const result = await runRuleRadar({ tavily: ctx.tavily, claude: ctx.claude, known: listRules(ctx.db, options.now), ...options });
    removeRules(ctx.db, result.gone);
    const counts = saveRules(ctx.db, result.records, (options.now ?? new Date()).toISOString());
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

/**
 * A run costs money, so only a production server starts one by itself. RADAR_SCHEDULE=1 turns the daily run on anywhere,
 * and 0 turns it off, as for the lawsuit radar.
 */
export const runsDaily = (schedule: string | undefined, nodeEnv: string) => schedule === "1" || (schedule !== "0" && nodeEnv === "production");

/** True when the last finished run was at least a day ago. Stored, so a restart doesn't trigger another run. */
export function refreshIsDue(db: DB, now = new Date()): boolean {
  const row = db.prepare("SELECT last_seen FROM source_cursors WHERE source = ?").get(CURSOR) as { last_seen: string } | undefined;
  return !row || now.getTime() - Date.parse(row.last_seen) >= 24 * 3_600_000;
}
