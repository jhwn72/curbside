import { createHash } from "node:crypto";
import { MIN_RECORD_CONFIDENCE, type RuleChange } from "@curbside/shared";
import { billIdOf, billName, findBillId, isBill, isProposedBill, pacificDay, printsBill, sessionIsOver, statusSource } from "./bills.js";
import { pageKey, type Page } from "./collect.js";
import type { FoundChange, FoundEnd, KnownRule } from "./extract.js";
import { OC_CITIES } from "./sources.js";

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

const ENDED = /\b(closed|no longer|not (currently )?accepting|withdrawn|withdrew|vetoed|rescinded|repealed|discontinued|expired|ended|exhausted|terminated)\b/i;
const NEGATED = /\b(not|never)\b(?! (currently )?accepting)/i;
const DELAYED = /\b(delay|postpon|suspend|stayed|withdr|rescind|cancel|extend|no longer)/i;

/** "$5,000" -> "$5000", so a dollar figure only matches a dollar figure. */
const numbers = (s: string) =>
  (s.match(/\$?\s?(\d{1,3}(,\d{3})+(?!\d)|\d+)(\.\d+)?(\s(thousand|million|billion))?/gi) ?? []).map((n) => n.toLowerCase().replace(/[\s,]/g, "").replace(/^0+(?=\d)/, ""));

/** True when every number in the text is also printed in the source. */
export function numbersBacked(text: string, source: string): boolean {
  const printed = new Set(numbers(source).flatMap((n) => [n, n.replace("$", "")]));
  return numbers(text).every((n) => printed.has(n));
}

type Quote = { source: number; quote: string };
const pageText = (page: Page) => normalize(`${page.title} ${page.text}`);
/** A city's rule must come from that city's own site. */
const speaksFor = (page: Page, jurisdiction: string) => !(jurisdiction in OC_CITIES) || page.publisher === `City of ${jurisdiction}`;

/** A record plus what tells a later reading from an earlier one. Only `last_action` is stored, in its own column. */
export type Finding = RuleChange & { last_action?: string; date_withdrawn?: boolean };

/** Checks one finding against the pages it came from. Returns a record, or the reason it was dropped. */
export function toRuleChange(found: FoundChange, pages: Page[], now: Date, monthsBack: number, known: KnownRule[] = []): Finding | { dropped: string } {
  const identifier = normalize(found.identifier);
  const bill = billName(identifier);
  const isName = /\d|\S \S/.test(identifier); // one plain word names nothing
  const named = pages.filter((p) => isName && (bill ? printsBill(pageText(p), bill) : pageText(p).includes(identifier)));
  if (!named.length) return { dropped: "official name not found in the sources" };

  // Every quote must be on a page that names the rule and may speak for its jurisdiction.
  const pageOf = ({ source, quote }: Quote) => {
    const page = pages[source - 1];
    return page && named.includes(page) && speaksFor(page, found.jurisdiction) && hasQuote(page.text, quote) ? page : undefined;
  };
  const datePage = (date: string | null, proof: Quote | null) => (date && proof && printsDate(normalize(proof.quote), date) ? pageOf(proof) : undefined);

  const evidence = found.evidence.filter((e) => normalize(e.quote).split(" ").length >= 6).flatMap((e) => pageOf(e) ?? []);
  if (!evidence.length) return { dropped: "no quote that checks out on an official page that names it" };
  if (found.confidence < MIN_RECORD_CONFIDENCE) return { dropped: `low confidence (${found.confidence})` };
  const wording = `${found.title} ${found.summary_plain}`;
  if (UNWANTED.test(wording)) return { dropped: "wording that is not calm and neutral" };

  const effectivePage = datePage(found.effective_date, found.effective_date_quote);
  const actionPage = datePage(found.latest_action_date, found.latest_action_quote);
  const effective = effectivePage && found.effective_date!;
  const lastAction = actionPage && found.latest_action_date!;
  const delay = found.date_withdrawn_quote;
  const delayPage = !effective && delay && DELAYED.test(delay.quote) ? pageOf(delay) : undefined;
  const cited = [...new Set([...evidence, effectivePage, actionPage, delayPage].filter((p) => !!p))];
  if (!numbersBacked(wording, cited.map(pageText).join(" "))) return { dropped: "a number in the summary is not in its sources" };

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
    ...(lastAction && lastAction <= pacificDay(now) && { last_action: lastAction }),
    ...(delayPage && { date_withdrawn: true }),
  };
}

/** The first list, then whatever the second adds. */
export const joinSources = (a: RuleChange["sources"], b: RuleChange["sources"]) => [...a, ...b.filter((s) => !a.some((t) => t.url === s.url))];

/**
 * Above 0 when `a` is the later word on a rule, below 0 when `b` is. An adopted rule doesn't go back to proposed,
 * and a page about an earlier step doesn't undo a later one.
 */
export const compareAge = (a: Finding, b: Finding) =>
  Number(b.status === "proposed") - Number(a.status === "proposed") || (a.last_action ?? "").localeCompare(b.last_action ?? "");

/** The later reading, plus sources and a date only the earlier one has. A date that was withdrawn, or only planned for a proposal, isn't kept. */
export function joinReadings(later: Finding, earlier: Finding): Finding {
  const dateEnded = later.date_withdrawn || (earlier.status === "proposed" && later.status !== "proposed");
  const effective_date = later.effective_date ?? (dateEnded ? undefined : earlier.effective_date);
  const last_action = later.last_action ?? earlier.last_action;
  return { ...later, sources: joinSources(later.sources, earlier.sources), ...(effective_date && { effective_date }), ...(last_action && { last_action }) };
}

/** Joins records for the same rule: the later word wins, then the more confident one. */
export function mergeChanges(records: Finding[]): Finding[] {
  const byId = new Map<string, Finding>();
  for (const record of records) {
    const other = byId.get(record.id);
    const better = other && (compareAge(record, other) || record.confidence - other.confidence) > 0;
    byId.set(record.id, !other ? record : better ? joinReadings(record, other) : joinReadings(other, record));
  }
  return [...byId.values()];
}

/** True when a page about this stored rule says, in a quote that checks out, that it is over. */
export function hasEnded({ source, quote }: FoundEnd, rule: KnownRule, pages: Page[]): boolean {
  const page = pages[source - 1];
  if (!page || !speaksFor(page, rule.jurisdiction) || !hasQuote(page.text, quote) || !ENDED.test(quote) || NEGATED.test(quote)) return false;
  const bill = billName(rule.title);
  return rule.sources.some((s) => pageKey(s.url) === pageKey(page.url)) || pageText(page).includes(normalize(rule.title)) || (!!bill && printsBill(pageText(page), bill));
}
