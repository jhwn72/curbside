// Decides what goes into each alert. Matching (src/matching) has the scores and the text; this
// picks which matches to use, so text is only written for the few that can go in the email.
import { WEEKLY_SUMMARY_THRESHOLD, type AlertEmailInput, type AlertItem, type BusinessProfile } from "@curbside/shared";
import type { AppContext } from "../context.js";
import { alertItemsFor } from "../matching/alerts.js";
import { fillApplicability, getMatchesFor, matchBusiness, matchesStale, type MatchItem } from "../matching/job.js";
import { loadBusiness } from "../matching/records.js";
import { findProblems } from "./emails.js";
import { logError } from "./log.js";
import { emailedRecords, recordKey } from "./outbox.js";
import { ownerLinks, type Owner } from "./owners.js";
import { clock, type AlertDeps } from "./send.js";
import { sourcesFor } from "./sources.js";
import { hoursBefore, type AlertKind } from "./time.js";

const MAX_ITEMS: Record<AlertKind, number> = { first: 3, instant: 5, weekly: 8 };
/** Extra explanations to try when some come back empty. */
const SPARE_TRIES = 3;
const RADII = [1, 3, 5, 10];

/** `withheld`: matches that had to be left out. With no items, the email must not claim that nothing matched. */
export type BuiltAlert = { input: AlertEmailInput; withheld: number };

export async function buildAlert(ctx: AppContext, owner: Owner, kind: AlertKind, deps: AlertDeps = {}): Promise<BuiltAlert> {
  const { db } = ctx;
  const now = clock(deps);
  const profile = loadBusiness(db, owner.id);
  if (!profile) throw new Error("the stored profile can't be read");
  if (matchesStale(db, profile)) matchBusiness(db, owner.id, now);
  const matches = getMatchesFor(db, owner.id, { threshold: WEEKLY_SUMMARY_THRESHOLD, now });

  const input: AlertEmailInput = { kind, profile, items: [], ...ownerLinks(ctx, owner.id) };
  const picker = itemPicker(ctx, input, deps);
  if (kind === "first") {
    const suits = matches.filter((m) => m.kind === "lawsuit");
    // Widen step by step, and stop at the first distance that has something to show.
    let inner = -1;
    for (const radius of [...RADII, Infinity]) {
      await picker.add(suits.filter((m) => { const miles = knownMiles(m) ?? Infinity; return miles > inner && miles <= radius; }));
      if (input.items.length) break;
      inner = radius;
    }
    await picker.add(matches.filter((m) => m.kind === "rule"));
    input.radius_note = radiusNote(suits, profile);
  } else {
    await picker.add(news(ctx, owner, kind, matches, now));
  }
  return { input, withheld: picker.withheld() };
}

/** Miles to a suit, only when its source gives a street. City-level pins have no real distance. */
const knownMiles = (m: MatchItem) => (m.kind === "lawsuit" && m.record.location_precision !== "city" ? m.distance_miles : undefined);

/** Matches that are new to this owner and close enough for this kind of email. */
function news({ db }: AppContext, owner: Owner, kind: "instant" | "weekly", matches: MatchItem[], now: Date): MatchItem[] {
  const everEmailed = emailedRecords(db, owner.id);
  // A weekly summary may repeat this week's instant alerts; it would be wrong to say nothing happened.
  const emailed = kind === "weekly" ? emailedRecords(db, owner.id, ["first", "weekly"]) : everEmailed;
  // Instant alerts say "new in our records", so records from before the owner joined don't count.
  const since = kind === "weekly" ? hoursBefore(now, 8 * 24).getTime() : Math.max(Date.parse(owner.created_at), hoursBefore(now, 7 * 24).getTime());
  const ruleSeen = new Map((db.prepare("SELECT id, first_seen FROM rule_changes").all() as { id: string; first_seen: string }[]).map((r) => [r.id, r.first_seen]));
  return matches.filter((m) => {
    if (emailed.has(recordKey(m)) || (kind === "instant" && m.tier !== "instant")) return false;
    const becameLaw = m.kind === "rule" && m.record.status !== "proposed" && everEmailed.has(`${recordKey(m)}:proposed`);
    return becameLaw || Date.parse(m.kind === "lawsuit" ? m.record.first_seen : (ruleSeen.get(m.record.id) ?? "")) >= since;
  });
}

/** Fills input.items up to the limit for this kind, best matches first, writing text only for those it tries. */
function itemPicker(ctx: AppContext, input: AlertEmailInput, deps: AlertDeps) {
  const { kind, profile } = input;
  const limit = MAX_ITEMS[kind];
  let triesLeft = limit + SPARE_TRIES;
  let withheld = 0;

  async function write(batch: MatchItem[]): Promise<AlertItem[]> {
    await fillApplicability(ctx, profile, batch, deps.provider);
    // The text is stored now. `provider: null` makes this a plain read, so it can't write text for other matches.
    const ready = await alertItemsFor(ctx, profile.id, { tier: kind, limit: Infinity, now: clock(deps), unalertedOnly: false, provider: null });
    const wanted = new Set(batch.map(recordKey));
    return (ready?.items ?? []).filter((item) => wanted.has(recordKey(item))).map(withSources).filter(isSendable);
  }

  const withSources = (item: AlertItem) =>
    ({ ...item, record: { ...item.record, sources: sourcesFor(ctx.db, profile.id, item.kind, item.record) } }) as AlertItem;

  /** One item that breaks a product rule is left out, so it can't block the others. */
  function isSendable(item: AlertItem): boolean {
    const problems = findProblems({ ...input, items: [item] });
    if (problems.length) logError(`left out ${item.kind} ${item.record.id}`, new Error(problems.join("; ")));
    return !problems.length;
  }

  return {
    withheld: () => withheld,
    async add(matches: MatchItem[]) {
      const queue = matches.filter((m) => m.applicability_status !== "dashboard_only");
      const before = input.items.length;
      const size = () => Math.min(limit - input.items.length, triesLeft, queue.length);
      while (size() > 0) {
        const batch = queue.splice(0, size());
        triesLeft -= batch.length;
        input.items.push(...(await write(batch)));
      }
      withheld += matches.length - (input.items.length - before);
    },
  };
}

const distance = (miles: number) => `${miles} ${miles === 1 ? "mile" : "miles"}`;

/** Says how far the search went. Counts every matching suit, not only the ones shown. */
export function radiusNote(suits: MatchItem[], profile: Pick<BusinessProfile, "lat" | "lng">): string | undefined {
  if (!suits.length) return "We searched all of our Orange County records and found no suits that match your business.";
  if (profile.lat == null || profile.lng == null) {
    return "We don't have an exact location for your business, so we searched all of our Orange County records instead of starting nearby.";
  }
  const [closest] = suits
    .flatMap((m) => { const miles = knownMiles(m); return miles === undefined ? [] : [{ miles, city: (m.record as { city: string }).city }]; })
    .sort((a, b) => a.miles - b.miles);
  if (!closest) {
    return "We searched all of our Orange County records. The matching suits name a city but not an exact address, so we can't say how far away they were.";
  }
  const empty = RADII.filter((r) => r < closest.miles).pop();
  if (!empty) return undefined;
  const wide = empty === RADII.at(-1) ? " We then searched all of our Orange County records." : "";
  return `We found no matching suits with a known address within ${distance(empty)} of you.${wide} The closest was about ${closest.miles.toFixed(1)} miles away in ${closest.city}.`;
}
