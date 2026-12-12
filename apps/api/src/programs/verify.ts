// Checks what Claude found against the pages. Anything a page doesn't back up is dropped here.
import { hasQuote, printsDate } from "../rules/verify.js";
import type { FoundProgram } from "./extract.js";
import { knownUrls, pageKey, type Target } from "./targets.js";
import type { HelpProgram, Page } from "./types.js";

type Quote = { source: number; quote: string };

const words = (s: string) => s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const slug = (s: string) => words(s).join("-");
const prints = (text: string, phrase: string) =>
  words(phrase).length > 0 && ` ${words(text).join(" ")} `.includes(` ${words(phrase).join(" ")} `);

/** "$5,000" -> "$5000", so a dollar figure only matches a dollar figure. "Half" is 50. */
const numbers = (s: string) => (s.replace(/\bhalf\b/gi, "50").match(/\$?\s?\d[\d,]*(\.\d+)?/g) ?? []).map((n) => n.replace(/[\s,]/g, ""));
const numbersBacked = (text: string, proof: string) => {
  const printed = new Set(numbers(proof).flatMap((n) => [n, n.replace("$", "")]));
  return numbers(text).every((n) => printed.has(n));
};

// Promises and verdicts we never show, whatever the page says.
const VERDICT =
  /\b(you|your business)\b (already |now )?((are|is) )?(qualify|qualifies|eligible|entitled|guaranteed|in violation|violating|(will|can expect to) (get|receive|be sued))\b/i;
const LOADED = /\b(shakedown|scam|extortion|serial plaintiff)/i;
const calm = (s: string) => s.trim() !== "" && !LOADED.test(s) && (!VERDICT.test(s) || /\b(if|whether)\b/i.test(s));

// What a city page says when a program is open, or has closed. "Open to shops" is about who, not when.
const OPEN = /\b(open(?! to\b)|accepting|ongoing|rolling|year[- ]round|until (all |the )?fund\w*|while funds|first[- ]come)\b/i;
const CLOSED = /\b(applications?|program|grant|process|period)\b[^.!?]{0,120}\b(closed|no longer (available|accepting)|not (currently )?accepting|has ended)\b/i;

/** Telling an owner to check what they "know" is a fact for the summary, not a condition. */
const NOT_A_CHECK = /^(check whether )?(you|owners?|the owner) (know|understand|remember|note|are aware)\b/i;
const MAX_CHECKS = 4;

const FULL_DATE = /[a-z]+\.? \d{1,2},? \d{4}\b|\b\d{1,2}[/-]\d{1,2}[/-]\d{4}\b|\b\d{4}-\d{2}-\d{2}\b/gi;

/** Every complete, real date in the text ("January 1, 2031", "1/1/2031") as YYYY-MM-DD. */
function fullDates(text: string): string[] {
  return (text.replace(/(\d)(st|nd|rd|th)\b/gi, "$1").match(FULL_DATE) ?? []).flatMap((printed) => {
    const date = new Date(`${printed} UTC`);
    const iso = Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
    return printsDate(printed, iso) ? [iso] : []; // JavaScript reads "June 31" as July 1
  });
}

/** Today in Orange County, as YYYY-MM-DD. */
export const localDay = (now: Date) => now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

/** Same id when a page says "The X Grant", "X Grant Program" or "City of Y X Grant". */
function cityId(city: string, name: string): string {
  const filler = new Set(["the", "city", "of", "program", ...words(city)]);
  return `${slug(city)}--${words(name).filter((w) => !filler.has(w)).join("-") || slug(name)}`;
}

/** One finding as a record, or the reason it was dropped. `leftOut` hears about each part a kept record is missing. */
export function toProgram(
  found: FoundProgram, target: Target, pages: Page[], now: Date, leftOut: (reason: string) => void = () => {},
): HelpProgram | { dropped: string } {
  const pageOf = ({ source, quote }: Quote) => {
    const page = pages[source - 1];
    return page && hasQuote(page.content, quote) ? page : undefined;
  };
  const backed = <T extends Quote>(q: T | null) => (q && pageOf(q) ? q : undefined);

  // A city program on a page we know may stay when its status isn't stated, as long as we tell the owner that.
  const mayBeOpen = found.availability === "available_now" || (found.availability === "not_clear" && target.city);
  if (!mayBeOpen) return { dropped: `not shown as available (${found.availability})` };
  const evidence = found.evidence.filter(pageOf);
  if (!evidence.length) return { dropped: "no quote found in its source" };
  const cited = evidence.map((q) => pageOf(q)!);
  const isPrinted = (phrase: string) => cited.some((p) => prints(`${p.title} ${p.content}`, phrase));
  // One-program topics carry our own label; a city program must carry the name its page prints.
  if (target.city && !isPrinted(found.name)) return { dropped: "name not printed in its source" };
  const name = target.city ? found.name.trim() : target.topic;

  const amountQuotes = found.amount?.quotes.filter(pageOf) ?? [];
  const deadlineQuote = backed(found.deadline);
  // One full date becomes a deadline. Anything else, like a range, is shown as the page prints it, never guessed.
  const printed = deadlineQuote && (prints(deadlineQuote.quote, deadlineQuote.date_as_printed) ? deadlineQuote.date_as_printed : deadlineQuote.quote).trim();
  const dates = printed ? fullDates(printed) : [];
  const deadline = dates.length === 1 ? dates[0] : undefined;
  const last = [...dates].sort().at(-1);
  if (last && last < localDay(now)) return { dropped: `deadline has passed (${last})` };

  // A city program is called open only when a page says so, or its last day to apply is ahead.
  const openQuote = target.city ? [backed(found.open_now)].find((q) => q && OPEN.test(q.quote) && !CLOSED.test(q.quote)) : undefined;
  const openNotStated = target.city !== undefined && (found.availability === "not_clear" || (!openQuote && !last));
  if (openNotStated) {
    const known = new Set(knownUrls(target, now).map(pageKey));
    if (found.availability === "not_clear" && !cited.some((p) => known.has(pageKey(p.url)))) return { dropped: "not shown as available (not_clear)" };
    if (pages.some((p) => prints(p.content, name) && CLOSED.test(p.content))) return { dropped: "a page that names it says applications are closed" };
  }

  const employees = backed(found.max_employees);
  const building = backed(found.building);
  const stated = found.other_checks.filter((c) => {
    const ok = pageOf(c) && numbersBacked(c.check, c.quote) && calm(c.check) && !NOT_A_CHECK.test(c.check.trim());
    if (!ok) leftOut(`condition its quote doesn't support, or not worded as one: "${c.check}"`);
    return ok;
  });
  // Every condition that rules someone out stays. The rest only fill what room is left.
  const decisive = stated.filter((c) => c.rules_out);
  const checks = [...decisive, ...stated.filter((c) => !c.rules_out).slice(0, Math.max(0, MAX_CHECKS - decisive.length))];

  const proof = [name, ...[...evidence, ...amountQuotes, deadlineQuote, openQuote, employees, building, ...checks].flatMap((q) => q?.quote ?? [])].join(" \n ");
  const summary = found.summary_sentences.filter((s) => calm(s) && numbersBacked(s, proof));
  if (!summary.length) return { dropped: "no summary its quotes support" };

  // An amount is made of figures its quotes print, or "free" when a quote says so.
  const amount = found.amount?.text.trim();
  const amountProof = amountQuotes.map((q) => q.quote).join(" \n ");
  const amountOk = amount && amountQuotes.length > 0 && calm(amount) && numbersBacked(amount, amountProof) &&
    (numbers(amount).length > 0 || /\b(free|no cost|no charge)\b/i.test(amountProof));
  if (!amountOk) leftOut(amount ? `amount its quotes don't support: "${amount}"` : "no amount found on its pages");
  const employeesOk = employees && numbers(employees.quote).includes(String(employees.limit)) &&
    numbersBacked(employees.check, employees.quote) && calm(employees.check);

  const used = [...evidence, ...(amountOk ? amountQuotes : []), ...(openQuote ? [openQuote] : []), ...(deadlineQuote ? [deadlineQuote] : []), ...(employeesOk ? [employees] : []), ...(building ? [building] : []), ...checks];
  const sources = [...new Set(used.map((q) => pageOf(q)!))].map(({ title, url, publisher }) => ({ title, url, publisher }));
  return {
    id: target.city ? cityId(target.city, name) : slug(target.topic),
    name,
    run_by: isPrinted(found.run_by) ? found.run_by.trim() : cited[0]!.publisher,
    jurisdiction: target.jurisdiction,
    ...(target.city && { city: target.city }),
    summary_plain: [...summary.map((s) => s.trim()), ...(openNotStated ? ["Its official pages do not say whether it is still open."] : [])].join(" "),
    ...(amountOk && { amount_text: amount }),
    ...(deadline ? { deadline } : printed && { deadline_text: printed }),
    ...(openNotStated && { open_not_stated: true as const }),
    eligibility: {
      ...(employeesOk && { max_employees: { limit: employees.limit, only_test: employees.only_test, check: employees.check } }),
      ...(building && { owns_building: building.open_to === "owners_only" }),
      other_checks: checks.map((c) => c.check),
    },
    sources,
    checked_at: now.toISOString(),
  };
}
