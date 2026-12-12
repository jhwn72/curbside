// Loads businesses, lawsuits and rule changes from SQLite as validated shared types.
// Rows that fail the shared Zod schema are skipped and counted, never patched up.
import { createHash } from "node:crypto";
import {
  BusinessProfileSchema,
  LawsuitRecordSchema,
  MIN_RECORD_CONFIDENCE,
  RuleChangeSchema,
  type BusinessProfile,
  type LawsuitRecord,
  type RuleChange,
} from "@curbside/shared";
import { parseJson, type DB } from "../db/index.js";

type LawsuitRow = {
  id: string; business_name: string; business_type: string; address: string | null; city: string;
  zip: string | null; lat: number | null; lng: number | null; location_precision: string;
  filed_date: string | null; court: string | null; case_number: string | null; plaintiff: string | null;
  plaintiff_firm: string | null; issues: string; issues_quoted: string; laws_cited: string;
  outcome: string | null; confidence: number; first_seen: string; last_seen: string;
};

type SourceRow = { lawsuit_id: string; url: string; title: string; publisher: string; published_at: string | null; link_status: string };

const undef = <T>(v: T | null): T | undefined => (v === null ? undefined : v);

export type Loaded<T> = { items: T[]; invalid: string[] };

/**
 * Every lawsuit with at least one source not known to be dead, as a LawsuitRecord.
 * Records under MIN_RECORD_CONFIDENCE or failing the schema are left out (ids in `invalid`).
 */
export function loadLawsuits(db: DB, ids?: string[]): Loaded<LawsuitRecord> {
  if (ids && ids.length === 0) return { items: [], invalid: [] };
  const where = ids ? `WHERE id IN (${ids.map(() => "?").join(",")})` : "";
  const rows = db.prepare(`SELECT * FROM lawsuits ${where}`).all(...(ids ?? [])) as LawsuitRow[];
  const sources = new Map<string, SourceRow[]>();
  const srcRows = db
    .prepare(
      // Same order as the radar (radar/store.ts), which numbers outcome.source_index over every source, dead or not.
      `SELECT lawsuit_id, url, title, publisher, published_at, link_status FROM lawsuit_sources ORDER BY added_at, rowid`,
    )
    .all() as SourceRow[];
  for (const s of srcRows) {
    const list = sources.get(s.lawsuit_id) ?? [];
    list.push(s);
    sources.set(s.lawsuit_id, list);
  }
  const items: LawsuitRecord[] = [];
  const invalid: string[] = [];
  for (const r of rows) {
    // Dead sources are dropped, so renumber the outcome's citation; an outcome whose source is dead is left out.
    const all = sources.get(r.id) ?? [];
    const live = all.filter((s) => s.link_status !== "dead");
    const rawOutcome = parseJson<{ source_index: number } | undefined>(r.outcome, undefined);
    const cited = rawOutcome ? all[rawOutcome.source_index] : undefined;
    const outcome = rawOutcome && cited && cited.link_status !== "dead" ? { ...rawOutcome, source_index: live.indexOf(cited) } : undefined;
    const candidate = {
      id: r.id,
      business_name: r.business_name,
      business_type: r.business_type,
      address: undef(r.address),
      city: r.city,
      zip: undef(r.zip),
      lat: undef(r.lat),
      lng: undef(r.lng),
      location_precision: r.location_precision,
      filed_date: undef(r.filed_date),
      court: undef(r.court),
      case_number: undef(r.case_number),
      plaintiff: undef(r.plaintiff),
      plaintiff_firm: undef(r.plaintiff_firm),
      issues: parseJson(r.issues, []),
      issues_quoted: parseJson(r.issues_quoted, []),
      laws_cited: parseJson(r.laws_cited, []),
      outcome,
      sources: live.map((s) => ({
        title: s.title,
        url: s.url,
        publisher: s.publisher,
        published_at: undef(s.published_at),
      })),
      confidence: r.confidence,
      first_seen: r.first_seen,
      last_seen: r.last_seen,
    };
    const parsed = LawsuitRecordSchema.safeParse(candidate);
    if (parsed.success && parsed.data.confidence >= MIN_RECORD_CONFIDENCE) items.push(parsed.data);
    else invalid.push(r.id);
  }
  return { items, invalid };
}

/** Rule changes from `rule_changes.record` (full RuleChange JSON written by the rule radar). */
export function loadRuleChanges(db: DB, ids?: string[]): Loaded<RuleChange> {
  if (ids && ids.length === 0) return { items: [], invalid: [] };
  const where = ids ? `WHERE id IN (${ids.map(() => "?").join(",")})` : "";
  const rows = db.prepare(`SELECT id, record FROM rule_changes ${where}`).all(...(ids ?? [])) as {
    id: string;
    record: string;
  }[];
  const items: RuleChange[] = [];
  const invalid: string[] = [];
  for (const r of rows) {
    const parsed = RuleChangeSchema.safeParse({ ...parseJson<object>(r.record, {}), id: r.id });
    if (parsed.success && parsed.data.confidence >= MIN_RECORD_CONFIDENCE) items.push(parsed.data);
    else invalid.push(r.id);
  }
  return { items, invalid };
}

/** Owner profiles from `businesses.profile`. The row id wins over any id inside the JSON. */
export function loadBusinesses(db: DB, ids?: string[]): Loaded<BusinessProfile> {
  if (ids && ids.length === 0) return { items: [], invalid: [] };
  const where = ids ? `WHERE id IN (${ids.map(() => "?").join(",")})` : "";
  const rows = db.prepare(`SELECT id, profile FROM businesses ${where}`).all(...(ids ?? [])) as {
    id: string;
    profile: string;
  }[];
  const items: BusinessProfile[] = [];
  const invalid: string[] = [];
  for (const r of rows) {
    const parsed = BusinessProfileSchema.safeParse({ ...parseJson<object>(r.profile, {}), id: r.id });
    if (parsed.success) items.push(parsed.data);
    else invalid.push(r.id);
  }
  return { items, invalid };
}

export function loadBusiness(db: DB, id: string): BusinessProfile | undefined {
  return loadBusinesses(db, [id]).items[0];
}

/** Stable hash of a profile, so match rows know which profile version they were scored for. */
export function profileHash(p: BusinessProfile): string {
  return createHash("sha256").update(stableJson(p)).digest("hex").slice(0, 16);
}

/** Fields that change on routine radar runs without changing what a record says. */
const VOLATILE_RECORD_FIELDS = ["first_seen", "last_seen", "confidence", "sources"] as const;

/**
 * Stable hash of what a lawsuit or rule change says, ignoring first_seen, last_seen, confidence
 * and sources. A change means cached Applicability text may be out of date (brief 5.2).
 */
export function recordHash(record: LawsuitRecord | RuleChange): string {
  const rest: Record<string, unknown> = { ...record };
  for (const k of VOLATILE_RECORD_FIELDS) delete rest[k];
  return createHash("sha256").update(stableJson(rest)).digest("hex").slice(0, 16);
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}
