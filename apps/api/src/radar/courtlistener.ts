// CourtListener REST v4 client (see SOURCES.md section 1). Token auth, rolling-window throttle
// persisted across runs (default 5/min, 50/hour, 125/day), cursor pagination.
import { MissingKeyError } from "../lib/provider.js";
import type { FetchLike } from "./providers.js";
import type { DocketFacts } from "./schema.js";

/** Wraps a live call; in the app this is ProviderRuntime.call (cache, usage log, fixtures). */
export type CallFn = <T>(operation: string, request: unknown, live: () => Promise<T>, ttlHours?: number | null) => Promise<T>;
const direct: CallFn = (_op, _req, live) => live();

export const CL_BASE = "https://www.courtlistener.com";
export const CL_API = `${CL_BASE}/api/rest/v4`;
export const ADA_NOS = "446 Civil Rights: Americans with Disabilities - Other";

export class BudgetExhausted extends Error {
  constructor(public readonly window: string, public readonly retryAt: Date) {
    super(`CourtListener ${window} request budget used up; resumes after ${retryAt.toISOString()}`);
  }
}

export type Limits = { perMinute: number; perHour: number; perDay: number };

export function limitsFromEnv(env = process.env): Limits {
  const n = (v: string | undefined, d: number) => (v && Number(v) > 0 ? Number(v) : d);
  return {
    perMinute: n(env.COURTLISTENER_PER_MINUTE, 5),
    perHour: n(env.COURTLISTENER_PER_HOUR, 50),
    perDay: n(env.COURTLISTENER_PER_DAY, 125),
  };
}

/**
 * Rolling-window throttle. `log` holds request timestamps (ms) and is persisted by the caller.
 * Requests are spaced evenly (60 s / perMinute plus a margin) instead of bursting: a burst of 5
 * followed by a request right at the edge of the minute window is what drew 429s in the first
 * live backfill, since the server's window and ours never line up to the millisecond.
 */
export class Throttle {
  constructor(
    private log: number[],
    private limits: Limits,
    private opts: { now?: () => number; sleep?: (ms: number) => Promise<void>; maxWaitMs?: number; marginMs?: number } = {},
  ) {}

  get timestamps(): number[] {
    return this.log;
  }

  /** Records a request made outside take() (e.g. counted by the server but not by us). */
  note(at: number): void {
    this.log.push(at);
  }

  /** Wait for a slot. Waits for spacing and the per-minute window; throws BudgetExhausted for hour/day windows. */
  async take(): Promise<void> {
    const now = this.opts.now ?? Date.now;
    const sleep = this.opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    const maxWait = this.opts.maxWaitMs ?? 65_000;
    const margin = this.opts.marginMs ?? 2_000;
    const gap = Math.ceil(60_000 / this.limits.perMinute) + margin;
    for (;;) {
      const t = now();
      this.log = this.log.filter((x) => t - x < 86_400_000);
      const windows: [string, number, number][] = [
        ["daily", 86_400_000, this.limits.perDay],
        ["hourly", 3_600_000, this.limits.perHour],
        ["per-minute", 60_000, this.limits.perMinute],
      ];
      let wait = 0;
      for (const [name, span, max] of windows) {
        const inWindow = this.log.filter((x) => t - x < span).sort((a, b) => a - b);
        if (inWindow.length >= max) {
          const until = inWindow[inWindow.length - max]! + span - t + margin;
          if (until > maxWait) throw new BudgetExhausted(name, new Date(t + until));
          wait = Math.max(wait, until);
        }
      }
      const last = this.log.length ? Math.max(...this.log) : -Infinity;
      wait = Math.max(wait, last + gap - t);
      if (wait <= 0) {
        this.log.push(t);
        return;
      }
      await sleep(wait);
    }
  }
}

/** Seconds from a Retry-After header (delta-seconds or HTTP date), or undefined. */
export function retryAfterMs(header: string | null, nowMs = Date.now()): number | undefined {
  if (!header) return undefined;
  if (/^\d+$/.test(header.trim())) return Number(header.trim()) * 1000;
  const d = Date.parse(header);
  return Number.isNaN(d) ? undefined : Math.max(0, d - nowMs);
}

export type ClUsage = { used: number; remaining: number; resetAt?: string; blocked: boolean; scope?: string };

export type ClSearchHit = {
  docket_id: number;
  case_name: string;
  docket_number: string;
  date_filed?: string;
  suit_nature?: string;
  cause?: string;
  parties: string[];
  attorneys: string[];
  firms: string[];
  url: string;
};

/** Accepts both search-engine (camelCase) and docket API (snake_case) field names. */
export function parseSearchHit(r: Record<string, unknown>): ClSearchHit | null {
  const s = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : undefined);
  const arr = (k: string) => (Array.isArray(r[k]) ? (r[k] as unknown[]).filter((x): x is string => typeof x === "string") : []);
  const id = Number(r.docket_id ?? r.id);
  const caseName = s("caseName") ?? s("case_name");
  const docketNumber = s("docketNumber") ?? s("docket_number");
  if (!Number.isInteger(id) || !caseName || !docketNumber) return null;
  const abs = s("docket_absolute_url") ?? s("absolute_url") ?? `/docket/${id}/`;
  return {
    docket_id: id,
    case_name: caseName,
    docket_number: docketNumber,
    date_filed: (s("dateFiled") ?? s("date_filed"))?.slice(0, 10),
    suit_nature: s("suitNature") ?? s("nature_of_suit"),
    cause: s("cause"),
    parties: arr("party"),
    attorneys: arr("attorney"),
    firms: arr("firm"),
    url: abs.startsWith("http") ? abs : `${CL_BASE}${abs}`,
  };
}

/** "Jane Doe v. Acme Taco, LLC et al" → plaintiff and first-named defendant. */
export function splitCaseName(caseName: string): { plaintiff?: string; defendant?: string } {
  const m = caseName.split(/\s+v\.?\s+|\s+vs\.?\s+/i);
  if (m.length < 2) return {};
  return { plaintiff: m[0]!.trim(), defendant: m.slice(1).join(" v. ").replace(/,?\s+et al\.?$/i, "").trim() };
}

/**
 * ADA dockets in C.D. Cal., Southern Division only (docket numbers "8:", Santa Ana), filtered on
 * the server: unfiltered, about 2 in 3 results were Western/Eastern Division and wasted requests.
 */
export function searchQuery(fromIso: string, toIso: string): string {
  return `court_id:cacd AND suitNature:"${ADA_NOS}" AND dateFiled:[${fromIso} TO ${toIso}] AND docketNumber:8*`;
}

export class CourtListenerClient {
  constructor(
    private token: string | undefined,
    private throttle: Throttle,
    private fetchImpl: FetchLike = fetch,
    private call: CallFn = direct,
    private opts: { now?: () => number; sleep?: (ms: number) => Promise<void>; maxRetryWaitMs?: number } = {},
  ) {}

  private now = () => (this.opts.now ?? Date.now)();
  private sleep = (ms: number) => (this.opts.sleep ?? ((x: number) => new Promise<void>((r) => setTimeout(r, x))))(ms);
  private get maxRetryWaitMs() {
    return this.opts.maxRetryWaitMs ?? 120_000;
  }

  /** GET through the provider runtime. The throttle and the token are only used on live calls. */
  private get(operation: string, url: string, ttlHours: number | null): Promise<any> {
    return this.call(operation, { url: url.replace(CL_API, "") }, async () => {
      if (!this.token) throw new MissingKeyError("COURTLISTENER_TOKEN");
      for (let attempt = 0; ; attempt++) {
        await this.throttle.take();
        const res = await this.fetchImpl(url, { headers: this.headers() });
        if (res.status !== 429) {
          if (!res.ok) throw new Error(`CourtListener ${res.status} for ${url.replace(CL_API, "")}`);
          return res.json();
        }
        // 429: find out which window is full. Retry-After first, then the usage endpoint
        // (it has its own, separate throttle). Short waits are slept off; long ones stop the run.
        const now = this.now();
        let wait = retryAfterMs(res.headers.get("retry-after"), now);
        let window = "server-side";
        if (wait === undefined) {
          const u = await this.usage().catch(() => undefined);
          if (u?.resetAt) wait = Math.max(0, Date.parse(u.resetAt) - now);
          if (u?.scope) window = `server-side ${u.scope}`;
          if (u && !u.blocked && u.remaining > 0) wait = Math.min(wait ?? 65_000, 65_000);
        }
        wait ??= 65_000;
        if (attempt >= 2 || wait > this.maxRetryWaitMs) throw new BudgetExhausted(window, new Date(now + wait));
        await this.sleep(wait + 1_000);
      }
    }, ttlHours);
  }

  private headers() {
    return { Authorization: `Token ${this.token}`, Accept: "application/json", "User-Agent": "curbside-radar/0.1" };
  }

  /**
   * Current server-side usage for the "user" scope (GET /api-usage/). That endpoint has its own
   * throttle (10/min, 120/hour), so checking it costs nothing from the search budget. The server's
   * windows are fixed, anchored at the first request in the window (reset_at), not rolling.
   * Returns the tightest window.
   */
  async usage(): Promise<ClUsage | undefined> {
    if (!this.token) return undefined;
    const res = await this.fetchImpl(`${CL_API}/api-usage/`, { headers: this.headers() });
    if (!res.ok) return undefined;
    const body: any = await res.json();
    const list: any[] = Array.isArray(body?.current_usage) ? body.current_usage : [];
    let best: ClUsage | undefined;
    for (const w of list) {
      if (!w || typeof w !== "object" || w.scope !== "user") continue;
      const u: ClUsage = { used: Number(w.used ?? 0), remaining: Number(w.remaining ?? 0), resetAt: w.reset_at ?? undefined, blocked: Boolean(w.blocked), scope: w.rate };
      if (!best || (u.blocked && !best.blocked) || (u.blocked === best.blocked && u.remaining < best.remaining)) best = u;
    }
    return best;
  }

  /** One page of ADA (NOS 446) dockets in C.D. Cal., newest first. Pass `next` to continue. */
  async searchAdaDockets(args: { from: string; to: string; next?: string }): Promise<{ hits: ClSearchHit[]; next?: string; count?: number }> {
    const url =
      args.next ??
      `${CL_API}/search/?${new URLSearchParams({
        type: "d",
        order_by: "dateFiled desc",
        q: searchQuery(args.from, args.to),
      })}`;
    // Search pages change as new cases are filed: cache 6 hours. Complaint text never changes.
    const body = await this.get("search", url, 6);
    const hits = (body.results ?? []).map(parseSearchHit).filter(Boolean) as ClSearchHit[];
    return { hits, next: body.next ?? undefined, count: body.count };
  }

  /** Complaint text (document 1) if it is in RECAP, else null. */
  async complaintText(docketId: number): Promise<{ text: string; url: string; description?: string } | null> {
    const body = await this.get(
      "complaint",
      `${CL_API}/recap-documents/?${new URLSearchParams({
        docket_entry__docket: String(docketId),
        document_number: "1",
        fields: "plain_text,is_available,description,absolute_url",
      })}`,
      // A complaint may be added to RECAP later; recheck after a week.
      24 * 7,
    );
    const doc = (body.results ?? []).find((d: any) => d?.is_available && typeof d.plain_text === "string" && d.plain_text.trim().length > 200);
    if (!doc) return null;
    return {
      text: doc.plain_text as string,
      url: doc.absolute_url ? `${CL_BASE}${doc.absolute_url}` : "",
      description: doc.description,
    };
  }
}

const DOES = /^(john |jane )?does?\b|^does?\s*\d|^doe\s/i;

/** "The Law Office of X" and "Law Office of X" are one firm. */
export function normFirm(f: string): string {
  return f.replace(/^the\s+/i, "").replace(/[.,]+$/, "").replace(/\s+/g, " ").trim();
}

export function docketFacts(hit: ClSearchHit): DocketFacts {
  const { plaintiff, defendant } = splitCaseName(hit.case_name);
  const clean = (p: string) => p.replace(/[,;]+$/, "").replace(/\s+/g, " ").trim();
  const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
  // Defendants: every party except the plaintiff and fictitious "Does", case-name defendant first.
  const defendants: string[] = [];
  const add = (p: string | undefined) => {
    const c = p && clean(p);
    if (!c || DOES.test(c) || (plaintiff && same(c, plaintiff)) || defendants.some((d) => same(d, c))) return;
    defendants.push(c);
  };
  add(defendant);
  // The search API lists parties without roles; a party whose surname matches the plaintiff's
  // short case name ("Garcia v. ...") is the plaintiff.
  const plaintiffParty = plaintiff && !plaintiff.includes(" ") ? hit.parties.find((p) => clean(p).toLowerCase().endsWith(` ${plaintiff.toLowerCase()}`)) : undefined;
  for (const p of hit.parties) if (p !== plaintiffParty) add(p);
  // Only the plaintiff's firm is known at filing; later, defense firms join the list. Name a firm
  // only when the docket has exactly one.
  const firms = [...new Set(hit.firms.map(normFirm))];
  return {
    docket_id: hit.docket_id,
    court: "C.D. Cal.",
    case_number: hit.docket_number,
    case_name: hit.case_name,
    filed_date: hit.date_filed,
    plaintiff: plaintiffParty ? clean(plaintiffParty) : plaintiff,
    plaintiff_firm: firms.length === 1 ? firms[0] : undefined,
    defendants,
    nature_of_suit: hit.suit_nature,
    cause: hit.cause,
  };
}

/** The docket as a numbered source document. Every fact in it comes from the CourtListener API. */
/** The docket as a numbered source: verified facts only, with the page it came from. */
export function docketDoc(f: DocketFacts, url: string, publisher = "CourtListener") {
  const state = f.court !== "C.D. Cal.";
  return {
    url,
    title: f.case_number && !f.case_name.includes(f.case_number) ? `${f.case_name}, ${f.case_number} (${f.court})` : f.case_name,
    publisher,
    published_at: f.filed_date,
    text: [
      `Case: ${f.case_name}`, f.case_number && `Docket number: ${f.case_number}`, `Court: ${state ? "Superior Court of California, County of Orange" : "U.S. District Court, Central District of California"}`,
      f.filed_date && `Date filed: ${f.filed_date}`, f.nature_of_suit && `Nature of suit: ${f.nature_of_suit}`,
      f.cause && `Cause: ${f.cause}`, f.plaintiff && `Plaintiff: ${f.plaintiff}`,
      f.defendants.length && `Defendants: ${f.defendants.join("; ")}`, f.plaintiff_firm && `Plaintiff's firm: ${f.plaintiff_firm}`,
    ].filter(Boolean).join("\n"),
  };
}
