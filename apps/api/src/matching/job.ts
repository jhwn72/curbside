// The matching job (brief 5.1): score every business against every lawsuit and rule change
// with the pure functions in packages/shared, and keep `matches` in sync.
//
// Idempotent: a second run with the same data changes nothing but `scored_at`.
// Pairs that score 0 (or whose record disappeared) are removed. Cached Applicability is cleared
// when it may be out of date: the owner's profile changed (profile_hash), or the record's
// substance changed (record_hash; first_seen, last_seen, confidence and sources don't count,
// so routine radar runs don't trigger paid rewrites).
import {
  alertTier,
  countFirmSuitsInCity,
  ruleAlertTier,
  scoreLawsuit,
  scoreRuleChange,
  type AlertTier,
  type Applicability,
  type BusinessProfile,
  type IssueCategory,
  type LawsuitRecord,
  type RuleChange,
} from "@curbside/shared";
import type { AppContext } from "../context.js";
import { parseJson, type DB } from "../db/index.js";
import {
  checkApplicability,
  getApplicabilityProvider,
  type ApplicabilityProvider,
  type ApplicabilityStatus,
  type MatchedRecord,
} from "./applicability.js";
import { loadBusiness, loadBusinesses, loadLawsuits, loadRuleChanges, profileHash, recordHash } from "./records.js";

export type RecordKind = "lawsuit" | "rule";

type Scored = { kind: RecordKind; record_id: string; score: number; hash: string };

export type MatchReport = {
  businesses: number;
  lawsuits: number;
  rules: number;
  /** Match rows inserted or whose score changed. */
  changed: number;
  /** Match rows deleted (score fell to 0 or the record is gone). */
  removed: number;
  /** Businesses whose cached applicability was cleared because the profile changed. */
  profiles_changed: number;
  /** Match rows whose cached applicability was cleared because the record's content changed. */
  records_changed: number;
  skipped_invalid: { businesses: string[]; lawsuits: string[]; rules: string[] };
};

function scoreAll(
  profile: BusinessProfile,
  lawsuits: LawsuitRecord[],
  rules: RuleChange[],
  now: Date,
  firmCountsByCity: Map<string, Record<string, number>>,
  hashes: Map<LawsuitRecord | RuleChange, string>,
): Scored[] {
  const cityKey = (profile.city ?? "").trim().toLowerCase();
  let firms = firmCountsByCity.get(cityKey);
  if (!firms) {
    firms = profile.city ? countFirmSuitsInCity(lawsuits, profile.city, now) : {};
    firmCountsByCity.set(cityKey, firms);
  }
  const out: Scored[] = [];
  for (const r of lawsuits) {
    const s = scoreLawsuit(profile, r, { now, firmSuitsInOwnerCity: firms });
    if (s.score > 0) out.push({ kind: "lawsuit", record_id: r.id, score: s.score, hash: hashes.get(r)! });
  }
  for (const r of rules) {
    const s = scoreRuleChange(profile, r);
    if (s.applies && s.score > 0) out.push({ kind: "rule", record_id: r.id, score: s.score, hash: hashes.get(r)! });
  }
  return out;
}

type ExistingRow = {
  record_kind: RecordKind;
  record_id: string;
  score: number;
  profile_hash: string | null;
  record_hash: string | null;
  applicability: string | null;
  dashboard_only: number;
};

/**
 * Score businesses (all, or `businessIds`) and upsert `matches`.
 * Run after each lawsuit or rule radar run and after a profile is created or updated.
 */
export function runMatching(db: DB, opts: { now?: Date; businessIds?: string[] } = {}): MatchReport {
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const businesses = loadBusinesses(db, opts.businessIds);
  const lawsuits = loadLawsuits(db);
  const rules = loadRuleChanges(db);
  const firmCounts = new Map<string, Record<string, number>>();
  const hashes = new Map<LawsuitRecord | RuleChange, string>(
    [...lawsuits.items, ...rules.items].map((r) => [r, recordHash(r)]),
  );

  const existing = db.prepare(
    "SELECT record_kind, record_id, score, profile_hash, record_hash, applicability, dashboard_only FROM matches WHERE business_id = ?",
  );
  // A row from before record_hash existed (NULL) adopts the current hash without clearing.
  const upsert = db.prepare(
    `INSERT INTO matches (business_id, record_kind, record_id, score, profile_hash, record_hash, scored_at)
     VALUES (@business_id, @kind, @record_id, @score, @hash, @record_hash, @now)
     ON CONFLICT (business_id, record_kind, record_id)
     DO UPDATE SET score = excluded.score, profile_hash = excluded.profile_hash, scored_at = excluded.scored_at,
       applicability = CASE WHEN matches.record_hash IS NOT NULL AND matches.record_hash != excluded.record_hash
                            THEN NULL ELSE matches.applicability END,
       dashboard_only = CASE WHEN matches.record_hash IS NOT NULL AND matches.record_hash != excluded.record_hash
                             THEN 0 ELSE matches.dashboard_only END,
       record_hash = excluded.record_hash`,
  );
  const clearText = db.prepare(
    "UPDATE matches SET applicability = NULL, dashboard_only = 0 WHERE business_id = ? AND (profile_hash IS NULL OR profile_hash != ?)",
  );
  const remove = db.prepare("DELETE FROM matches WHERE business_id = ? AND record_kind = ? AND record_id = ?");

  const report: MatchReport = {
    businesses: businesses.items.length,
    lawsuits: lawsuits.items.length,
    rules: rules.items.length,
    changed: 0,
    removed: 0,
    profiles_changed: 0,
    records_changed: 0,
    skipped_invalid: { businesses: businesses.invalid, lawsuits: lawsuits.invalid, rules: rules.invalid },
  };

  const tx = db.transaction((profile: BusinessProfile) => {
    const hash = profileHash(profile);
    const before = new Map(
      (existing.all(profile.id) as ExistingRow[]).map(
        (r) => [`${r.record_kind}:${r.record_id}`, r],
      ),
    );
    if ([...before.values()].some((r) => r.profile_hash !== hash)) {
      if (clearText.run(profile.id, hash).changes > 0) report.profiles_changed++;
    }
    const scored = scoreAll(profile, lawsuits.items, rules.items, now, firmCounts, hashes);
    const keep = new Set<string>();
    for (const s of scored) {
      const key = `${s.kind}:${s.record_id}`;
      keep.add(key);
      const prev = before.get(key);
      if (!prev || prev.score !== s.score) report.changed++;
      if (prev?.record_hash && prev.record_hash !== s.hash && (prev.applicability !== null || prev.dashboard_only)) {
        report.records_changed++;
      }
      upsert.run({
        business_id: profile.id, kind: s.kind, record_id: s.record_id, score: s.score,
        hash, record_hash: s.hash, now: nowIso,
      });
    }
    for (const [key, r] of before) {
      if (!keep.has(key)) {
        remove.run(profile.id, r.record_kind, r.record_id);
        report.removed++;
      }
    }
  });
  for (const p of businesses.items) tx(p);
  return report;
}

/** Match one business now (onboarding calls this after a profile is created or updated). */
export function matchBusiness(db: DB, businessId: string, now?: Date): MatchReport {
  return runMatching(db, { businessIds: [businessId], now });
}

/** True when the business has never been matched or its profile changed since the last run. */
export function matchesStale(db: DB, profile: BusinessProfile): boolean {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS n, SUM(CASE WHEN profile_hash IS NOT ? THEN 1 ELSE 0 END) AS stale FROM matches WHERE business_id = ?",
    )
    .get(profileHash(profile), profile.id) as { n: number; stale: number | null };
  return row.n === 0 || (row.stale ?? 0) > 0;
}

export type MatchItem = MatchedRecord & {
  score: number;
  /** instant / weekly / none from the shared thresholds (proposed rules never instant). */
  tier: AlertTier;
  matched_issues: IssueCategory[];
  distance_miles?: number;
  applicability?: Applicability;
  applicability_status: ApplicabilityStatus;
  alerted_at?: string;
};

export type MatchQuery = {
  /** Minimum score (inclusive). Default 0: everything matched. */
  threshold?: number;
  limit?: number;
  kind?: RecordKind;
  /** Only rows never alerted. */
  unalertedOnly?: boolean;
  now?: Date;
};

type MatchRow = {
  record_kind: RecordKind;
  record_id: string;
  score: number;
  applicability: string | null;
  dashboard_only: number;
  alerted_at: string | null;
};

/**
 * Stored matches for a business, best first, with full records and score details.
 * Applicability is attached when cached; call fillApplicability() to generate missing text.
 */
export function getMatchesFor(db: DB, businessId: string, q: MatchQuery = {}): MatchItem[] {
  const profile = loadBusiness(db, businessId);
  if (!profile) return [];
  const where = ["business_id = ?", "score >= ?"];
  const args: (string | number)[] = [businessId, q.threshold ?? 0];
  if (q.kind) {
    where.push("record_kind = ?");
    args.push(q.kind);
  }
  if (q.unalertedOnly) where.push("alerted_at IS NULL");
  const rows = db
    .prepare(
      `SELECT record_kind, record_id, score, applicability, dashboard_only, alerted_at FROM matches
       WHERE ${where.join(" AND ")} ORDER BY score DESC, created_at DESC, record_id`,
    )
    .all(...args) as MatchRow[];

  // Load records for the rows; rows whose record no longer validates are skipped.
  const lawsuitIds = rows.filter((r) => r.record_kind === "lawsuit").map((r) => r.record_id);
  const ruleIds = rows.filter((r) => r.record_kind === "rule").map((r) => r.record_id);
  const lawsuits = new Map(loadLawsuits(db, lawsuitIds).items.map((r) => [r.id, r]));
  const rules = new Map(loadRuleChanges(db, ruleIds).items.map((r) => [r.id, r]));
  const now = q.now ?? new Date();
  const firms = profile.city
    ? countFirmSuitsInCity(loadLawsuits(db).items, profile.city, now)
    : {};

  const out: MatchItem[] = [];
  for (const row of rows) {
    const cached = row.applicability ? checkApplicability(parseJson(row.applicability, null), row.record_id) : undefined;
    const status: ApplicabilityStatus = cached ? "ready" : row.dashboard_only ? "dashboard_only" : "pending";
    const common = {
      score: row.score,
      ...(cached ? { applicability: cached } : {}),
      applicability_status: status,
      ...(row.alerted_at ? { alerted_at: row.alerted_at } : {}),
    };
    if (row.record_kind === "lawsuit") {
      const record = lawsuits.get(row.record_id);
      if (!record) continue;
      const s = scoreLawsuit(profile, record, { now, firmSuitsInOwnerCity: firms });
      out.push({
        kind: "lawsuit",
        record,
        ...common,
        tier: alertTier(row.score),
        matched_issues: s.matched_issues,
        ...(s.distance_miles !== undefined ? { distance_miles: s.distance_miles } : {}),
      });
    } else {
      const record = rules.get(row.record_id);
      if (!record) continue;
      const s = scoreRuleChange(profile, record);
      out.push({ kind: "rule", record, ...common, tier: ruleAlertTier(record, row.score), matched_issues: s.matched_issues });
    }
    if (q.limit && out.length >= q.limit) break;
  }
  return out;
}

/**
 * Generate missing Applicability for `items` through the installed provider and cache it in
 * `matches`. Items come back updated; with no provider they are marked "not_available".
 */
export async function fillApplicability(
  ctx: AppContext,
  profile: BusinessProfile,
  items: MatchItem[],
  provider?: ApplicabilityProvider | null,
): Promise<MatchItem[]> {
  const p = provider === undefined ? await getApplicabilityProvider() : provider;
  const save = ctx.db.prepare(
    "UPDATE matches SET applicability = ?, dashboard_only = ? WHERE business_id = ? AND record_kind = ? AND record_id = ?",
  );
  return Promise.all(
    items.map(async (item): Promise<MatchItem> => {
      if (item.applicability_status !== "pending" && item.applicability_status !== "failed") return item;
      if (!p) return { ...item, applicability_status: "not_available" };
      try {
        const value = await p.applicabilityFor(
          {
            ...(item.kind === "lawsuit" ? { kind: "lawsuit", record: item.record } : { kind: "rule", record: item.record }),
            profile,
            score: item.score,
            matched_issues: item.matched_issues,
            ...(item.distance_miles !== undefined ? { distance_miles: item.distance_miles } : {}),
          },
          ctx,
        );
        if (value === null) {
          save.run(null, 1, profile.id, item.kind, item.record.id);
          return { ...item, applicability_status: "dashboard_only" };
        }
        const ok = checkApplicability(value, item.record.id);
        if (!ok) return { ...item, applicability_status: "failed" };
        save.run(JSON.stringify(ok), 0, profile.id, item.kind, item.record.id);
        return { ...item, applicability: ok, applicability_status: "ready" };
      } catch (e) {
        console.error(`[matching] applicability failed for ${item.record.id}: ${e instanceof Error ? e.message : e}`);
        return { ...item, applicability_status: "failed" };
      }
    }),
  );
}
