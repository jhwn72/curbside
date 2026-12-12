import { createHash } from "node:crypto";
import { MIN_RECORD_CONFIDENCE, type RuleChange } from "@curbside/shared";
import { billIdOf, findBillId, isBill, isProposedBill, pacificDay, sessionIsOver, statusSource } from "./bills.js";
import type { Page } from "./collect.js";
import type { FoundChange, KnownRule } from "./extract.js";

// Markdown marks, curly quotes and spacing differ between a page and a faithful quote of it.
const normalize = (s: string) =>
  s.normalize("NFKC").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-")
    .replace(/[*_#|>\\`]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

/** True when the page really contains the quote. Very short quotes prove nothing, so they don't count. */
export function hasQuote(pageText: string, quote: string): boolean {
  const text = normalize(quote);
  return text.length >= 12 && normalize(pageText).includes(text);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** True when the text prints this exact day, as "January 1, 2026", "1 Jan 2026", "1/1/2026", "01-01-26" or ISO. */
export function printsDate(text: string, iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match || Number.isNaN(Date.parse(iso))) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const name = `${MONTHS[month - 1]}[a-z]*\\.?`;
  return new RegExp(
    `\\b(${name} 0?${day}(st|nd|rd|th)?,? ${year}|0?${day}(st|nd|rd|th)? ${name},? ${year}|0?${month}[/-]0?${day}[/-](${year}|${String(year).slice(2)})|${iso})\\b`,
    "i",
  ).test(text);
}

/** The calendar decides between "passed" and "effective", not the model, so a stored rule moves on by itself. */
export function statusOn(status: RuleChange["status"], effectiveDate: string | undefined, now: Date): RuleChange["status"] {
  if (!effectiveDate || (status !== "passed" && status !== "effective")) return status;
  return effectiveDate > pacificDay(now) ? "passed" : "effective";
}

// Wording an owner must never see (brief 2), and links, which only ever come from sources.
const UNWANTED = /https?:|www\.|\b(you|your business) (are|is) (in violation|breaking|violating)|\bwill be sued|\b(shakedown|scam|extortion|serial plaintiff)s?\b/i;

/** Checks one finding against the pages it came from. Returns a record, or the reason it was dropped. */
export function toRuleChange(found: FoundChange, pages: Page[], now: Date, monthsBack: number, known: KnownRule[] = []): RuleChange | { dropped: string } {
  const quoted = ({ source, quote }: { source: number; quote: string }) => {
    const page = pages[source - 1];
    return page && hasQuote(page.text, quote) ? page : undefined;
  };
  const datePrinted = (date: string | null, proof: FoundChange["effective_date_quote"]) =>
    date && proof && quoted(proof) && printsDate(normalize(proof.quote), date) ? date : undefined;

  const cited = [...new Set(found.evidence.flatMap((e) => quoted(e) ?? []))];
  if (!cited.length) return { dropped: "no quote found in its source" };
  if (found.confidence < MIN_RECORD_CONFIDENCE) return { dropped: `low confidence (${found.confidence})` };
  if (UNWANTED.test(`${found.title} ${found.summary_plain}`)) return { dropped: "wording that is not calm and neutral" };
  const identifier = normalize(found.identifier);
  if (!identifier || !pages.some((p) => normalize(p.text).includes(identifier))) return { dropped: "official name not found in the sources" };

  const effective = datePrinted(found.effective_date, found.effective_date_quote);
  const lastAction = datePrinted(found.latest_action_date, found.latest_action_quote);
  const start = new Date(now);
  start.setUTCMonth(start.getUTCMonth() - monthsBack);
  const newest = [effective, lastAction].filter((d) => d !== undefined).sort().at(-1);
  if (found.status !== "program_open") {
    if (!newest) return { dropped: "no date printed in the sources, so it can't be shown as recent" };
    if (newest < pacificDay(start)) return { dropped: `too old (${newest})` };
  }

  let sources: RuleChange["sources"] = cited.map(({ title, url, publisher, published_at }) => ({ title, url, publisher, ...(published_at && { published_at }) }));
  const billId = isBill({ ...found, sources }) ? findBillId(identifier, { sources }, found.jurisdiction === "california" ? lastAction : undefined) : undefined;
  if (isProposedBill({ ...found, sources })) {
    if (!billId) return { dropped: "proposed bill with no known number and session, so its status can't be checked" };
    if (sessionIsOver(billId, billId, now)) return { dropped: "bill from a session that has ended" };
    sources = joinSources(sources, [statusSource(billId)]);
  }

  // The same bill is the same rule, however a page or the model names it.
  const onFile = known.find((k) => {
    const knownBill = billId && billIdOf(k);
    return k.jurisdiction === found.jurisdiction && (knownBill ? knownBill === billId : k.id === found.known_id);
  });
  const name = billId ?? identifier.replace(/[^a-z0-9]/g, "");
  return {
    id: onFile?.id ?? createHash("sha256").update(`${found.jurisdiction}|${name}`).digest("hex").slice(0, 16),
    title: found.title,
    jurisdiction: found.jurisdiction,
    kind: found.kind,
    status: statusOn(found.status, effective, now),
    ...(effective && { effective_date: effective }),
    summary_plain: found.summary_plain,
    affects_business_types: found.affects_all_business_types || !found.affects_business_types.length ? "all" : [...new Set(found.affects_business_types)],
    affects_features: [...new Set(found.affects_features)],
    sources,
    confidence: found.confidence,
  };
}

/** The first list, then whatever the second adds. */
export const joinSources = (a: RuleChange["sources"], b: RuleChange["sources"]) => [...a, ...b.filter((s) => !a.some((t) => t.url === s.url))];

/** Once adopted, a rule doesn't go back to proposed: an old proposal page must not undo it. */
export const undoesAdoption = (next: RuleChange, earlier: RuleChange) => next.status === "proposed" && earlier.status !== "proposed";

/** Joins records for the same rule: an adopted one wins, then the more confident one, and sources are combined. */
export function mergeChanges(records: RuleChange[]): RuleChange[] {
  const byId = new Map<string, RuleChange>();
  for (const record of records) {
    const other = byId.get(record.id);
    if (!other) {
      byId.set(record.id, record);
      continue;
    }
    const better = undoesAdoption(other, record) || (!undoesAdoption(record, other) && record.confidence > other.confidence);
    const [best, rest] = better ? [record, other] : [other, record];
    byId.set(record.id, { ...best, sources: joinSources(best.sources, rest.sources) });
  }
  return [...byId.values()];
}
