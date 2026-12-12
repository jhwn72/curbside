// California bills: which bill a rule is about, and whether that bill is still alive.
// A bill's text page never says it died, so a proposed bill is shown only after its official status page says it is active.
import type { RuleChange } from "@curbside/shared";
import { MissingKeyError } from "../lib/provider.js";
import type { Log, Tavily } from "./collect.js";

const LEGINFO = "leginfo.legislature.ca.gov";

/** Today in California, as YYYY-MM-DD. Owners read dates in Pacific time, not UTC. */
export const pacificDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/**
 * The even year in which the two-year session containing this day ends. Sessions end on November 30 of even years
 * (state constitution, article IV, section 3), and bills that haven't passed by then are dead.
 */
export function sessionEnd(day: string): number {
  const year = Number(day.slice(0, 4)) + (day.slice(5, 7) === "12" ? 1 : 0);
  return year + (year % 2);
}

// A leginfo bill_id is the session's two years, a session number, then the bill: 202520260AB1.
const sessionOf = (id: string) => Number(id.slice(4, 8));
const nameOf = (id: string) => id.slice(9);
const statusUrl = (id: string) => `https://${LEGINFO}/faces/billStatusClient.xhtml?bill_id=${id}`;

function billIdIn(url: string): string | undefined {
  if (!URL.canParse(url)) return undefined;
  const { hostname, searchParams } = new URL(url);
  const id = searchParams.get("bill_id")?.toUpperCase() ?? "";
  return hostname === LEGINFO && /^\d{9}[A-Z]+\d+$/.test(id) ? id : undefined;
}

type Linked = Pick<RuleChange, "sources">;

/** The bill a record is about. The status page wins, because other cited pages may be about other bills. */
export function billIdOf({ sources }: Linked): string | undefined {
  const status = sources.find((s) => s.url.includes("/billStatusClient.xhtml") && billIdIn(s.url));
  return status ? billIdIn(status.url) : sources.map((s) => billIdIn(s.url)).find(Boolean);
}

/** "AB1" from an official number such as "AB 1" or "Assembly Bill No. 1". */
export function billName(text: string): string | undefined {
  const match = /\b(?:([as])b|(assembly|senate) bill)\W*(?:no\W*)?(\d+)\b/i.exec(text);
  return match ? `${(match[1] ?? match[2])![0]!.toUpperCase()}B${Number(match[3])}` : undefined;
}

/** True when the text prints this bill's number in either form. */
export function printsBill(text: string, name: string): boolean {
  const [, type, number] = /^(\D+)(\d+)$/.exec(name)!;
  const long = { AB: "|assembly bill", SB: "|senate bill" }[type!] ?? "";
  return new RegExp(`\\b(${type}${long})\\W*(no\\W*)?${number}\\b`, "i").test(text);
}

/** The bill named by an official number such as "AB 1" or "Assembly Bill No. 1", from a cited page or the session it last moved in. */
export function findBillId(identifier: string, { sources }: Linked, lastAction?: string): string | undefined {
  const cited = [...new Set(sources.flatMap((s) => billIdIn(s.url) ?? []))];
  const name = billName(identifier);
  if (!name) return cited.length === 1 ? cited[0] : undefined;
  const end = lastAction && sessionEnd(lastAction);
  return cited.find((id) => nameOf(id) === name) ?? (end ? `${end - 1}${end}0${name}` : undefined);
}

/** True for a bill, including one filed under another kind by mistake. */
export const isBill = (rule: Pick<RuleChange, "kind"> & Linked) => rule.kind === "bill" || rule.sources.some((s) => billIdIn(s.url));
export const isProposedBill = (rule: Pick<RuleChange, "kind" | "status"> & Linked) => rule.status === "proposed" && isBill(rule);

/** True when the bill's session is over. `lastKnown` is the newest date we have, used only when no bill number is known. */
export function sessionIsOver(id: string | undefined, lastKnown: string, now: Date): boolean {
  return (id ? sessionOf(id) : sessionEnd(lastKnown)) < sessionEnd(pacificDay(now));
}

/** The official status page, kept with the record so the bill can be checked again on every run. */
export const statusSource = (id: string) => ({
  title: `${nameOf(id).replace(/\d+/, " $&")} bill status`, url: statusUrl(id), publisher: "California Legislative Information",
});

/**
 * What a status page says about this bill, or undefined when it doesn't clearly say. "Type of Measure" starts with a label
 * such as "Active Bill - In Committee Process", "Inactive Bill - Died" or "Inactive Bill - Chaptered".
 */
export function readStatus(text: string, id: string): "active" | "inactive" | undefined {
  if (!printsBill(text, nameOf(id))) return undefined;
  if (/\binactive bill\b|\bdied\b|joint rule 56|chaptered by|vetoed by/i.test(text)) return "inactive";
  return /\bactive bill\b/i.test(text) ? "active" : undefined;
}

/** Reads the status pages of these bills, normally in one Tavily call. A bill it can't read is left out. */
export async function billStatuses(tavily: Tavily, ids: string[], log: Log): Promise<Map<string, "active" | "inactive">> {
  const unique = [...new Set(ids)];
  const found = new Map<string, "active" | "inactive">();
  const why = new Map<string, string>();
  for (let i = 0; i < unique.length; i += 20) {
    try {
      const { results, failedResults } = await tavily.extract(unique.slice(i, i + 20).map(statusUrl), { extractDepth: "advanced", format: "markdown", ttlHours: 20 });
      for (const r of results) {
        const id = billIdIn(r.url);
        if (!id) continue;
        const text = (r.rawContent ?? "").replace(/\s+/g, " ");
        const status = readStatus(text, id);
        if (status) found.set(id, status);
        else why.set(id, `read ${text.length} characters: ${text.slice(0, 600)}`);
      }
      for (const f of failedResults) why.set(billIdIn(f.url) ?? "", `not readable: ${f.error}`);
    } catch (error) {
      if (error instanceof MissingKeyError) throw error;
      log(`[Bill status] ${String(error)}`);
    }
  }
  for (const id of unique) log(`[Bill status] ${id} ${found.get(id) ?? `could not be confirmed, ${why.get(id) ?? "no answer"}`}`);
  return found;
}
