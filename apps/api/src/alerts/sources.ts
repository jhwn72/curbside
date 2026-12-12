// The numbered sources behind one explanation: check.source_index counts from 0 in this list.
import type { LawsuitRecord, RuleChange } from "@curbside/shared";
import type { DB } from "../db/index.js";

// TEMPORARY. When apps/api/src/applicability lands, replace this whole function with:
//   export { sourcesFor } from "../applicability/index.js";
// The real one adds the official rule pages that come after record.sources. Until then, a check
// that cites one of those shows its text without a link.
export function sourcesFor(_db: DB, _businessId: string, _kind: "lawsuit" | "rule", record: LawsuitRecord | RuleChange): LawsuitRecord["sources"] {
  return record.sources;
}
