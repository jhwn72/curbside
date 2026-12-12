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

/** Rolling-window throttle. `log` holds request timestamps (ms) and is persisted by the caller. */
export class Throttle {
  constructor(
    private log: number[],
    private limits: Limits,
    private opts: { now?: () => number; sleep?: (ms: number) => Promise<void>; maxWaitMs?: number } = {},
  ) {}

  get timestamps(): number[] {
    return this.log;
  }

  /** Wait for a slot. Waits for the per-minute window; throws BudgetExhausted for hour/day windows. */
  async take(): Promise<void> {
    const now = this.opts.now ?? Date.now;
    const sleep = this.opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    const maxWait = this.opts.maxWaitMs ?? 65_000;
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
          const until = inWindow[inWindow.length - max]! + span - t + 50;
          if (until > maxWait) throw new BudgetExhausted(name, new Date(t + until));
          wait = Math.max(wait, until);
        }
      }
      if (wait <= 0) {
        this.log.push(t);
        return;
      }
      await sleep(wait);
    }
  }
}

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

export function searchQuery(fromIso: string, toIso: string): string {
  return `court_id:cacd AND suitNature:"${ADA_NOS}" AND dateFiled:[${fromIso} TO ${toIso}]`;
}

export class CourtListenerClient {
  constructor(
    private token: string | undefined,
    private throttle: Throttle,
    private fetchImpl: FetchLike = fetch,
    private call: CallFn = direct,
  ) {}

  /** GET through the provider runtime. The throttle and the token are only used on live calls. */
  private get(operation: string, url: string, ttlHours: number | null): Promise<any> {
    return this.call(operation, { url: url.replace(CL_API, "") }, async () => {
      if (!this.token) throw new MissingKeyError("COURTLISTENER_TOKEN");
      await this.throttle.take();
      const res = await this.fetchImpl(url, {
        headers: { Authorization: `Token ${this.token}`, Accept: "application/json", "User-Agent": "curbside-radar/0.1" },
      });
      if (res.status === 429) throw new BudgetExhausted("server-side", new Date(Date.now() + 3_600_000));
      if (!res.ok) throw new Error(`CourtListener ${res.status} for ${url.replace(CL_API, "")}`);
      return res.json();
    }, ttlHours);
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

export function docketFacts(hit: ClSearchHit): DocketFacts {
  const { plaintiff, defendant } = splitCaseName(hit.case_name);
  return {
    docket_id: hit.docket_id,
    court: "C.D. Cal.",
    case_number: hit.docket_number,
    case_name: hit.case_name,
    filed_date: hit.date_filed,
    plaintiff,
    defendants: defendant ? [defendant] : [],
    nature_of_suit: hit.suit_nature,
    cause: hit.cause,
  };
}
