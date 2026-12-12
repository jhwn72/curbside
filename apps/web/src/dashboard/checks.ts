// Where an applicability check's citation leads (brief 5.2).
//
// `check.source_index` counts into the source list the applicability text was written against,
// which the API returns as `check_sources` (Jerry's sourcesFor() in src/applicability). That list can
// hold official rule pages that record.sources lacks, so record.sources is never used here: with
// no `check_sources`, the check is shown without a link rather than with a wrong one.
import type { NearMe } from "./feed";

type Item = NearMe["items"][number];
type Check = NonNullable<Item["applicability"]>["checks"][number];

export function checkSource(item: Item, check: Check) {
  return item.check_sources?.[check.source_index];
}
