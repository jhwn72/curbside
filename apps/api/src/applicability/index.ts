// Where the citations in an Applicability lead.
//
//   const sources = sourcesFor(ctx.db, businessId, item.kind, item.record);
//   const url = sources[item.applicability.checks[0].source_index].url;
//
// The text itself comes from ./provider.ts and is cached by src/matching. Its
// source_index values count (from 0) into the list kept here, not into
// record.sources: that list lacks the official rule pages and can change later.
import type { LawsuitRecord, RuleChange } from "@curbside/shared";
import { parseJson, type DB } from "../db/index.js";

type Sources = LawsuitRecord["sources"];
type Kind = "lawsuit" | "rule";

/** The list the stored text was written against, or record.sources if there is none. */
export function sourcesFor(db: DB, businessId: string, kind: Kind, record: LawsuitRecord | RuleChange): Sources {
  const row = db
    .prepare("SELECT sources FROM applicability_sources WHERE business_id = ? AND record_kind = ? AND record_id = ?")
    .get(businessId, kind, record.id) as { sources: string } | undefined;
  return parseJson(row?.sources, record.sources);
}

/** Called by the provider right before it returns text. Goes away with the `matches` row. */
export function saveSources(db: DB, businessId: string, kind: Kind, recordId: string, sources: Sources): void {
  db.prepare(
    `INSERT INTO applicability_sources (business_id, record_kind, record_id, sources) VALUES (?, ?, ?, ?)
     ON CONFLICT DO UPDATE SET sources = excluded.sources`,
  ).run(businessId, kind, recordId, JSON.stringify(sources));
}
