// The owner's checklist (brief 3.2 side pane): profile features that suits against similar
// OC businesses cite most over 12 months. Each item: what suits cite (quoted from records),
// what the rule says with an official link, how to check, a sourced fix cost range (or none),
// and the owner's "I checked this" state.
import {
  ISSUE_CATEGORIES,
  ISSUE_FEATURE_MAP,
  ISSUE_LABELS,
  RELATED_BUSINESS_TYPES,
  profileFeatureIssues,
  type BusinessProfile,
  type BusinessType,
  type IssueCategory,
  type LawsuitRecord,
} from "@curbside/shared";
import type { AppContext } from "../context.js";
import type { DB } from "../db/index.js";
import { FixtureMissingError, MissingKeyError } from "../lib/provider.js";
import type { Citation } from "../lib/sources.js";
import { loadLawsuits } from "./records.js";
import { lookupReference, type ChecklistReference } from "./references.js";
import { STATS_WINDOW_DAYS, isoDateDaysBefore } from "./stats.js";

export const MAX_QUOTES_PER_ITEM = 3;

/**
 * Words that tie a quoted complaint line to an issue when a suit cites several issues.
 * Used only to pick which of a record's own quotes to show; never shown as a claim.
 */
const ISSUE_KEYWORDS: Record<IssueCategory, string[]> = {
  parking: ["parking", "access aisle", "van accessible", "stall", "space"],
  path_of_travel: ["path of travel", "walkway", "route", "sidewalk", "slope", "cross slope", "surface"],
  entrance_ramp: ["ramp", "step", "entrance", "curb"],
  door_hardware: ["door hardware", "knob", "handle", "lever", "pull", "opening force"],
  door_width_threshold: ["threshold", "door width", "clear width", "doorway", "maneuvering"],
  restroom: ["restroom", "toilet", "lavatory", "grab bar", "sink", "urinal", "mirror"],
  counter_height: ["counter", "transaction", "checkout", "service desk"],
  dining_surfaces: ["table", "dining", "seating", "booth", "bar"],
  signage: ["sign", "signage", "braille", "tactile", "symbol"],
  fitting_room: ["fitting room", "dressing room", "changing room", "bench"],
  pool_spa: ["pool", "spa", "lift", "jacuzzi"],
  lodging_room: ["guest room", "room", "lodging", "shower", "bed"],
  website: ["website", "web site", "online", "screen reader", "wcag", "alt text"],
  service_animal: ["service animal", "service dog", "dog"],
  other: [],
};

export type SuitQuote = {
  quote: string;
  lawsuit_id: string;
  business_name: string;
  city: string;
  filed_date?: string;
  source: Citation;
};

export type ReferenceStatus = "ok" | "none_found" | "not_configured" | "failed";

export type ChecklistItem = {
  item_key: string;
  issue: IssueCategory;
  label: string;
  /** The profile fact that put this item on the list, e.g. "a customer parking lot". */
  feature: string;
  rank: number;
  /** Suits against similar OC businesses in the window that cited this issue. */
  suits_count: number;
  suits_cite: SuitQuote[];
  reference?: ChecklistReference;
  reference_status: ReferenceStatus;
  checked: boolean;
  checked_at?: string;
};

export type Checklist = {
  business_id: string;
  window: { since: string; days: number };
  similar_types: BusinessType[];
  /** Suits against similar businesses in the window (the denominator for suits_count). */
  similar_suits: number;
  items: ChecklistItem[];
};

export const itemKey = (issue: IssueCategory) => `issue:${issue}`;

export function issueFromKey(key: string): IssueCategory | undefined {
  const m = /^issue:(.+)$/.exec(key);
  return m && (ISSUE_CATEGORIES as readonly string[]).includes(m[1]!) ? (m[1] as IssueCategory) : undefined;
}

function quotesFor(issue: IssueCategory, suit: LawsuitRecord): string[] {
  if (suit.issues_quoted.length === 0) return [];
  const distinct = new Set(suit.issues);
  if (distinct.size === 1) return suit.issues_quoted;
  const words = ISSUE_KEYWORDS[issue];
  return suit.issues_quoted.filter((q) => {
    const l = q.toLowerCase();
    return words.some((w) => l.includes(w));
  });
}

/** Ranking and quotes only; no provider calls. */
export function rankChecklist(db: DB, profile: BusinessProfile, now = new Date()): Checklist {
  const since = isoDateDaysBefore(now, STATS_WINDOW_DAYS);
  const until = now.toISOString().slice(0, 10);
  const similarTypes: BusinessType[] = [profile.business_type, ...RELATED_BUSINESS_TYPES[profile.business_type]];
  const suits = loadLawsuits(db)
    .items.filter(
      (r) =>
        similarTypes.includes(r.business_type) &&
        r.filed_date !== undefined &&
        r.filed_date >= since &&
        r.filed_date.slice(0, 10) <= until,
    )
    .sort((a, b) => (b.filed_date ?? "").localeCompare(a.filed_date ?? "") || a.id.localeCompare(b.id));

  const features = [...profileFeatureIssues(profile)];
  const state = new Map(
    (
      db.prepare("SELECT item_key, checked, checked_at FROM checklist_state WHERE business_id = ?").all(profile.id) as {
        item_key: string;
        checked: number;
        checked_at: string | null;
      }[]
    ).map((r) => [r.item_key, r]),
  );

  const items = features.map((issue): Omit<ChecklistItem, "rank"> => {
    const citing = suits.filter((s) => s.issues.includes(issue));
    const quotes: SuitQuote[] = [];
    for (const s of citing) {
      for (const q of quotesFor(issue, s)) {
        if (quotes.length >= MAX_QUOTES_PER_ITEM) break;
        quotes.push({
          quote: q,
          lawsuit_id: s.id,
          business_name: s.business_name,
          city: s.city,
          ...(s.filed_date ? { filed_date: s.filed_date } : {}),
          source: s.sources[0]!,
        });
      }
      if (quotes.length >= MAX_QUOTES_PER_ITEM) break;
    }
    const st = state.get(itemKey(issue));
    return {
      item_key: itemKey(issue),
      issue,
      label: ISSUE_LABELS[issue],
      feature: ISSUE_FEATURE_MAP[issue]?.feature ?? ISSUE_LABELS[issue],
      suits_count: citing.length,
      suits_cite: quotes,
      reference_status: "none_found",
      checked: st?.checked === 1,
      ...(st?.checked === 1 && st.checked_at ? { checked_at: st.checked_at } : {}),
    };
  });
  const order = (i: IssueCategory) => ISSUE_CATEGORIES.indexOf(i);
  items.sort((a, b) => b.suits_count - a.suits_count || order(a.issue) - order(b.issue));

  return {
    business_id: profile.id,
    window: { since, days: STATS_WINDOW_DAYS },
    similar_types: similarTypes,
    similar_suits: suits.length,
    items: items.map((it, i) => ({ ...it, rank: i + 1 })),
  };
}

/** Full checklist: ranking plus sourced references (looked up in parallel, cached). */
export async function buildChecklist(ctx: AppContext, profile: BusinessProfile, now = new Date()): Promise<Checklist> {
  const base = rankChecklist(ctx.db, profile, now);
  const items = await Promise.all(
    base.items.map(async (item): Promise<ChecklistItem> => {
      try {
        const ref = await lookupReference(ctx, item.issue, profile.owner_language);
        return ref ? { ...item, reference: ref, reference_status: "ok" } : { ...item, reference_status: "none_found" };
      } catch (e) {
        if (e instanceof MissingKeyError || e instanceof FixtureMissingError) {
          return { ...item, reference_status: "not_configured" };
        }
        console.error(`[checklist] reference lookup failed for ${item.issue}: ${e instanceof Error ? e.message : e}`);
        return { ...item, reference_status: "failed" };
      }
    }),
  );
  return { ...base, items };
}

export function setChecked(db: DB, businessId: string, key: string, checked: boolean, now = new Date()) {
  const at = checked ? now.toISOString() : null;
  db.prepare(
    `INSERT INTO checklist_state (business_id, item_key, checked, checked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (business_id, item_key) DO UPDATE SET checked = excluded.checked, checked_at = excluded.checked_at`,
  ).run(businessId, key, checked ? 1 : 0, at);
  return { item_key: key, checked, ...(at ? { checked_at: at } : {}) };
}
