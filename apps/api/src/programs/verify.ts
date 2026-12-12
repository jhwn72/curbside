// Checks what Claude found against the pages. Anything a page doesn't back up is dropped here.
import { hasQuote, printsDate } from "../rules/verify.js";
import type { FoundProgram } from "./extract.js";
import type { Target } from "./targets.js";
import type { HelpProgram, Page } from "./types.js";

type Quote = { source: number; quote: string };

const words = (s: string) => s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const slug = (s: string) => words(s).join("-");
const prints = (text: string, phrase: string) =>
  words(phrase).length > 0 && ` ${words(text).join(" ")} `.includes(` ${words(phrase).join(" ")} `);

/** "$5,000" -> "$5000", so a dollar figure only matches a dollar figure. */
const numbers = (s: string) => (s.match(/\$?\s?\d[\d,]*(\.\d+)?/g) ?? []).map((n) => n.replace(/[\s,]/g, ""));
const numbersBacked = (text: string, proof: string) => {
  const printed = new Set(numbers(proof).flatMap((n) => [n, n.replace("$", "")]));
  return numbers(text).every((n) => printed.has(n));
};

// Promises and verdicts we never show, whatever the page says.
const VERDICT =
  /\b(you|your business)\b (already |now )?((are|is) )?(qualify|qualifies|eligible|entitled|guaranteed|in violation|violating|(will|can expect to) (get|receive|be sued))\b/i;
const LOADED = /\b(shakedown|scam|extortion|serial plaintiff)/i;
const calm = (s: string) => s.trim() !== "" && !LOADED.test(s) && (!VERDICT.test(s) || /\b(if|whether)\b/i.test(s));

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

/** One finding as a record, or the reason it was dropped. */
export function toProgram(found: FoundProgram, target: Target, pages: Page[], now: Date): HelpProgram | { dropped: string } {
  const pageOf = ({ source, quote }: Quote) => {
    const page = pages[source - 1];
    return page && hasQuote(page.content, quote) ? page : undefined;
  };
  const backed = <T extends Quote>(q: T | null) => (q && pageOf(q) ? q : undefined);

  if (found.availability !== "available_now") return { dropped: `not shown as available (${found.availability})` };
  const evidence = found.evidence.filter(pageOf);
  if (!evidence.length) return { dropped: "no quote found in its source" };
  const cited = evidence.map((q) => pageOf(q)!);
  const isPrinted = (phrase: string) => cited.some((p) => prints(`${p.title} ${p.content}`, phrase));
  // One-program topics carry our own label; a city program must carry the name its page prints.
  if (target.city && !isPrinted(found.name)) return { dropped: "name not printed in its source" };
  const name = target.city ? found.name.trim() : target.topic;

  const amount = backed(found.amount);
  const deadlineQuote = backed(found.deadline);
  // One full date becomes a deadline. Anything else, like a range, is shown as the page prints it, never guessed.
  const printed = deadlineQuote && (prints(deadlineQuote.quote, deadlineQuote.date_as_printed) ? deadlineQuote.date_as_printed : deadlineQuote.quote).trim();
  const dates = printed ? fullDates(printed) : [];
  const deadline = dates.length === 1 ? dates[0] : undefined;
  const last = [...dates].sort().at(-1);
  if (last && last < localDay(now)) return { dropped: `deadline has passed (${last})` };

  const employees = backed(found.max_employees);
  const building = backed(found.building);
  const checks = found.other_checks.filter((c) => pageOf(c) && numbersBacked(c.check, c.quote) && calm(c.check));

  const proof = [name, ...[...evidence, amount, deadlineQuote, employees, building, ...checks].flatMap((q) => q?.quote ?? [])].join(" \n ");
  const summary = found.summary_sentences.filter((s) => calm(s) && numbersBacked(s, proof));
  if (!summary.length) return { dropped: "no summary its quotes support" };

  // An amount is a figure the quote prints, or "free" when the quote says so.
  const amountOk = amount && calm(amount.text) && numbersBacked(amount.text, amount.quote) &&
    (numbers(amount.text).length > 0 || /\b(free|no cost|no charge)\b/i.test(amount.quote));
  const employeesOk = employees && numbers(employees.quote).includes(String(employees.limit)) &&
    numbersBacked(employees.check, employees.quote) && calm(employees.check);

  const used = [...evidence, ...(amountOk ? [amount] : []), ...(deadlineQuote ? [deadlineQuote] : []), ...(employeesOk ? [employees] : []), ...(building ? [building] : []), ...checks];
  const sources = [...new Set(used.map((q) => pageOf(q)!))].map(({ title, url, publisher }) => ({ title, url, publisher }));
  return {
    id: target.city ? cityId(target.city, name) : slug(target.topic),
    name,
    run_by: isPrinted(found.run_by) ? found.run_by.trim() : cited[0]!.publisher,
    jurisdiction: target.jurisdiction,
    ...(target.city && { city: target.city }),
    summary_plain: summary.map((s) => s.trim()).join(" "),
    ...(amountOk && { amount_text: amount.text.trim() }),
    ...(deadline ? { deadline } : printed && { deadline_text: printed }),
    eligibility: {
      ...(employeesOk && { max_employees: { limit: employees.limit, only_test: employees.only_test, check: employees.check } }),
      ...(building && { owns_building: building.open_to === "owners_only" }),
      other_checks: checks.map((c) => c.check),
    },
    sources,
    checked_at: now.toISOString(),
  };
}
