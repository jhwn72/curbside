// Stable ids, duplicate merging and firm/plaintiff counts (brief 4.1 rules).
import { createHash } from "node:crypto";
import type { IssueCategory, LawsuitRecord } from "@curbside/shared";
import type { Draft } from "./extract.js";
import { canonicalUrl } from "./sources.js";

const norm = (s: string | undefined) =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(llc|inc|corp|corporation|co|ltd|lp|llp|dba|the)\b\.?/g, "")
    .replace(/[^a-z0-9가-힯]+/g, " ")
    .trim();

/** "8:25-cv-01287-FWS-JDE" and "8:25cv1287" both become "8:25-cv-01287". */
export function normCaseNumber(n: string | undefined): string {
  if (!n) return "";
  const m = n.toLowerCase().match(/(\d):?\s*(\d{2})\s*-?\s*([a-z]{2})\s*-?\s*0*(\d{1,5})/);
  return m ? `${m[1]}:${m[2]}-${m[3]}-${m[4]!.padStart(5, "0")}` : n.toLowerCase().replace(/\s+/g, "");
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 20);

/** Stable hash of court+case_number, else business+month+firm (brief 4.1). */
export function stableId(r: Pick<Draft, "court" | "case_number" | "business_name" | "filed_date" | "plaintiff_firm" | "city" | "sources">): string {
  if (r.case_number) return `ls_${hash(`${norm(r.court) || "court"}|${normCaseNumber(r.case_number)}`)}`;
  const month = (r.filed_date ?? r.sources[0]?.published_at ?? "").slice(0, 7);
  return `ls_${hash(`${norm(r.business_name)}|${norm(r.city)}|${month}|${norm(r.plaintiff_firm)}`)}`;
}

const month = (r: { filed_date?: string; sources: { published_at?: string }[] }) =>
  (r.filed_date ?? r.sources[0]?.published_at ?? "").slice(0, 7);

/** Same case number, or same business + same month + same firm. */
export function isSameSuit(a: LawsuitRecord, b: Draft | LawsuitRecord): boolean {
  if (a.case_number && b.case_number) return normCaseNumber(a.case_number) === normCaseNumber(b.case_number);
  if (norm(a.business_name) !== norm(b.business_name) || norm(a.city) !== norm(b.city)) return false;
  const ma = month(a), mb = month(b);
  if (!ma || !mb || ma !== mb) return false;
  return norm(a.plaintiff_firm) === norm(b.plaintiff_firm) || !a.plaintiff_firm || !b.plaintiff_firm;
}

const PRECISION = { address: 3, street: 2, city: 1 } as const;

function unionBy<T>(a: T[], b: T[], key: (x: T) => string): T[] {
  const seen = new Set(a.map(key));
  return [...a, ...b.filter((x) => !seen.has(key(x)) && seen.add(key(x)))];
}

export function mergeInto(existing: LawsuitRecord, d: Draft & { issues: IssueCategory[] }, nowIso: string): LawsuitRecord {
  const sources = unionBy(existing.sources, d.sources, (s) => canonicalUrl(s.url));
  const better = PRECISION[d.location_precision] > PRECISION[existing.location_precision];
  // Outcome source_index points into the record's sources array: remap draft outcome to merged order.
  let outcome = existing.outcome;
  if (d.outcome) {
    const url = d.sources[d.outcome.source_index]?.url;
    const idx = url ? sources.findIndex((s) => canonicalUrl(s.url) === canonicalUrl(url)) : -1;
    if (idx >= 0 && (!outcome || outcome.status === "pending")) outcome = { ...d.outcome, source_index: idx };
  }
  return {
    ...existing,
    address: better ? d.address : existing.address,
    zip: better ? d.zip ?? existing.zip : existing.zip ?? d.zip,
    location_precision: better ? d.location_precision : existing.location_precision,
    ...(better ? { lat: undefined, lng: undefined } : {}),
    filed_date: existing.filed_date ?? d.filed_date,
    court: existing.court ?? d.court,
    case_number: existing.case_number ?? d.case_number,
    plaintiff: existing.plaintiff ?? d.plaintiff,
    plaintiff_firm: existing.plaintiff_firm ?? d.plaintiff_firm,
    issues: [...new Set<IssueCategory>([...existing.issues, ...d.issues])],
    issues_quoted: [...new Set([...existing.issues_quoted, ...d.issues_quoted])],
    laws_cited: [...new Set([...existing.laws_cited, ...d.laws_cited])],
    outcome,
    sources,
    confidence: Math.max(existing.confidence, d.confidence),
    last_seen: nowIso,
  };
}

export function draftToRecord(d: Draft & { issues: IssueCategory[] }, nowIso: string): LawsuitRecord {
  const rec: LawsuitRecord = {
    id: stableId(d),
    business_name: d.business_name,
    business_type: d.business_type,
    city: d.city,
    location_precision: d.location_precision,
    issues: d.issues,
    issues_quoted: d.issues_quoted,
    laws_cited: d.laws_cited,
    sources: d.sources,
    confidence: d.confidence,
    first_seen: nowIso,
    last_seen: nowIso,
  };
  for (const k of ["address", "zip", "filed_date", "court", "case_number", "plaintiff", "plaintiff_firm", "outcome"] as const) {
    if (d[k] !== undefined) (rec as any)[k] = d[k];
  }
  return rec;
}

/**
 * Adds a draft to the record map. Returns whether it created a new record or merged.
 * Duplicates (by id, case number, or business+month+firm) are merged, never duplicated.
 */
export function upsert(records: Record<string, LawsuitRecord>, d: Draft & { issues: IssueCategory[] }, nowIso: string): { id: string; created: boolean } {
  const id = stableId(d);
  const match = records[id] ?? Object.values(records).find((r) => isSameSuit(r, d));
  if (match) {
    records[match.id] = mergeInto(match, d, nowIso);
    return { id: match.id, created: false };
  }
  records[id] = draftToRecord(d, nowIso);
  return { id, created: true };
}

// ---------------- firm and plaintiff counts (from records only) ----------------

export type PartyCount = {
  name: string;
  total: number;
  by_month: Record<string, number>;
  by_city: Record<string, number>;
  record_ids: string[];
};

/** Counts computed from stored records only. No labels or characterizations are attached. */
export function partyCounts(records: LawsuitRecord[], field: "plaintiff_firm" | "plaintiff"): PartyCount[] {
  const byKey = new Map<string, PartyCount>();
  for (const r of records) {
    const name = r[field];
    if (!name) continue;
    const key = norm(name);
    const pc = byKey.get(key) ?? { name, total: 0, by_month: {}, by_city: {}, record_ids: [] };
    pc.total++;
    const m = month(r) || "unknown";
    pc.by_month[m] = (pc.by_month[m] ?? 0) + 1;
    pc.by_city[r.city] = (pc.by_city[r.city] ?? 0) + 1;
    pc.record_ids.push(r.id);
    byKey.set(key, pc);
  }
  return [...byKey.values()].sort((a, b) => b.total - a.total);
}
