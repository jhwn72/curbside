// AlertItem builder for Jerry's alerts module (src/alerts). Matching decides WHICH records
// cross the thresholds; Jerry's code decides when and how to send.
//
//   const { items, held } = await alertItemsFor(ctx, businessId, { tier: "instant" });
//   // build AlertEmailInput { kind, profile, items, unsubscribe_url, delete_url }, send, then:
//   markAlerted(ctx.db, businessId, items);
//
// AlertItem requires applicability, so a match without it is never emailed: it comes back
// in `held` with the reason, and stays on the dashboard.
import { AlertItemSchema, type AlertItem, type BusinessProfile } from "@curbside/shared";
import type { AppContext } from "../context.js";
import type { DB } from "../db/index.js";
import type { ApplicabilityProvider, ApplicabilityStatus } from "./applicability.js";
import { fillApplicability, getMatchesFor, type MatchItem } from "./job.js";
import { loadBusiness } from "./records.js";

export type AlertItemsQuery = {
  /** instant: only items whose tier is instant. weekly: instant or weekly tier. first: same as weekly. */
  tier: "instant" | "weekly" | "first";
  /** Leave out items already alerted (default true). */
  unalertedOnly?: boolean;
  limit?: number;
  now?: Date;
  /** Override the installed provider (tests). */
  provider?: ApplicabilityProvider | null;
};

export type HeldItem = { kind: MatchItem["kind"]; record_id: string; score: number; reason: Exclude<ApplicabilityStatus, "ready"> };

export type AlertItemsResult = {
  profile: BusinessProfile;
  items: AlertItem[];
  /** Matches over the threshold that were left out because they have no applicability. */
  held: HeldItem[];
};

export async function alertItemsFor(
  ctx: AppContext,
  businessId: string,
  q: AlertItemsQuery,
): Promise<AlertItemsResult | undefined> {
  const profile = loadBusiness(ctx.db, businessId);
  if (!profile) return undefined;
  const wanted = (m: MatchItem) => (q.tier === "instant" ? m.tier === "instant" : m.tier !== "none");
  const candidates = getMatchesFor(ctx.db, businessId, { unalertedOnly: q.unalertedOnly ?? true, now: q.now })
    .filter(wanted)
    .slice(0, q.limit ?? Infinity);
  const filled = await fillApplicability(ctx, profile, candidates, q.provider);
  const items: AlertItem[] = [];
  const held: HeldItem[] = [];
  for (const m of filled) {
    if (m.applicability_status !== "ready" || !m.applicability) {
      held.push({
        kind: m.kind,
        record_id: m.record.id,
        score: m.score,
        reason: m.applicability_status as HeldItem["reason"],
      });
      continue;
    }
    items.push(
      AlertItemSchema.parse(
        m.kind === "lawsuit"
          ? { kind: "lawsuit", record: m.record, score: m.score, applicability: m.applicability }
          : { kind: "rule", record: m.record, score: m.score, applicability: m.applicability },
      ),
    );
  }
  return { profile, items, held };
}

/** Record that these items went out, so they aren't alerted again. */
export function markAlerted(db: DB, businessId: string, items: Pick<AlertItem, "kind" | "record">[], at = new Date()): void {
  const stmt = db.prepare(
    "UPDATE matches SET alerted_at = ? WHERE business_id = ? AND record_kind = ? AND record_id = ?",
  );
  db.transaction(() => {
    for (const i of items) stmt.run(at.toISOString(), businessId, i.kind, i.record.id);
  })();
}
