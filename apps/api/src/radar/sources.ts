// Source adapters. Each turns one provider into Candidates (for extraction) or ContextStats (CCDA).
// Query lists come from the live checks in SOURCES.md.
import { createHash } from "node:crypto";
import { BudgetExhausted, CourtListenerClient, docketDoc, docketFacts } from "./courtlistener.js";
import { CACD_SOUTHERN_PREFIX, OC_CITIES } from "./oc.js";
import type { SearchHit, SearchOptions, WebSearch } from "./providers.js";
import type { Candidate, ContextStat, SourceCursor, SourceDoc } from "./schema.js";

export type AdapterResult = {
  candidates: Candidate[];
  stats?: ContextStat[];
  /** Per-query or per-step counts for the run report. */
  counts: Record<string, number>;
  /** Newest date seen, becomes cursor.last_seen. */
  newest?: string;
  /** Adapter stopped early (budget, missing key); the cursor still advances only for what was read. */
  stopped?: string;
  pending?: SourceCursor["pending"];
  /** Where Tavily results went (hits, already seen, filtered, kept). */
  funnel?: Funnel;
};

export type AdapterCtx = { from: string; to: string; cursor: SourceCursor; log: (msg: string) => void };

// ---------------- shared helpers ----------------

export const BLOCKED_HOSTS = [
  "facebook.com", "instagram.com", "youtube.com", "tiktok.com", "x.com", "twitter.com",
  "web.archive.org", "archive.ph", "tavily.com", "reddit.com", "apple.news", "pinterest.com",
  // Court-record sites whose terms or robots.txt forbid automated reading (checked 2026-12-12, SOURCES.md
  // section 8). CourtListener data comes through its REST API (courtlistener.ts) instead.
  "pacermonitor.com", "trellis.law", "unicourt.com", "dockets.justia.com", "courtlistener.com",
];

const PUBLISHERS: Record<string, string> = {
  "latimes.com": "Los Angeles Times", "ocregister.com": "Orange County Register", "voiceofoc.org": "Voice of OC",
  "dailypilot.com": "Daily Pilot", "koreadaily.com": "Korea Daily", "koreatimes.com": "Korea Times",
  "knewsla.com": "KNEWS LA", "nguoi-viet.com": "Người Việt", "vietbao.com": "Việt Báo",
  "saigonnhonews.com": "Saigon Nhỏ", "viendongdaily.com": "Viễn Đông", "laopinion.com": "La Opinión",
  "univision.com": "Univision", "telemundo52.com": "Telemundo 52", "patch.com": "Patch",
  "courthousenews.com": "Courthouse News Service", "dailyjournal.com": "Daily Journal",
  "adatitleiii.com": "Seyfarth Shaw ADA Title III blog", "jdsupra.com": "JD Supra", "law360.com": "Law360",
  "natlawreview.com": "National Law Review", "dgs.ca.gov": "California Department of General Services (CCDA)",
  "courtlistener.com": "CourtListener", "disabilityscoop.com": "Disability Scoop", "lbpost.com": "Long Beach Post",
};

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").replace(/^mobile\./, "");
  } catch {
    return "";
  }
}

export function publisherFor(url: string): string {
  const h = hostOf(url);
  const key = Object.keys(PUBLISHERS).find((d) => h === d || h.endsWith(`.${d}`));
  return key ? PUBLISHERS[key]! : h;
}

/** Cheap pre-filter before triage: the page must mention disability access in some language. */
const ACCESS_TERMS = /\bADA\b|disab|accessib|Unruh|wheelchair|장애인|discapacidad|accesibilidad|khuyết tật|người tàn tật/i;
export function mentionsAccess(text: string): boolean {
  return ACCESS_TERMS.test(text);
}

export function isUsableUrl(url: string): boolean {
  const h = hostOf(url);
  if (!h || !/^https?:\/\//.test(url)) return false;
  return !BLOCKED_HOSTS.some((b) => h === b || h.endsWith(`.${b}`));
}

/** Canonical URL for dedupe: no hash, no tracking params, no trailing slash. */
export function canonicalUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|amp$|hl$)/.test(k)) u.searchParams.delete(k);
    u.hostname = u.hostname.replace(/^www\./, "");
    return u.toString().replace(/\/$/, "");
  } catch {
    return url;
  }
}

function hitToDoc(h: SearchHit): SourceDoc {
  return {
    url: h.url,
    title: h.title,
    publisher: publisherFor(h.url),
    published_at: h.publishedDate ? toIsoDate(h.publishedDate) : undefined,
    text: (h.rawContent && h.rawContent.length > h.content.length ? h.rawContent : h.content).slice(0, 24_000),
  };
}

export function toIsoDate(s: string): string | undefined {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString().slice(0, 10);
}

export type QuerySpec = { q: string; opts: SearchOptions };

/** Funnel counters every Tavily adapter reports, so "nothing new" says why. */
export type Funnel = { queries_run: number; queries_deferred: number; hits: number; blocked_host: number; already_seen: number; duplicate: number; no_access_terms: number; too_old: number; other_court: number; kept: number };
export const emptyFunnel = (): Funnel => ({ queries_run: 0, queries_deferred: 0, hits: 0, blocked_host: 0, already_seen: 0, duplicate: 0, no_access_terms: 0, too_old: 0, other_court: 0, kept: 0 });

const DAY = 86_400_000;
/** A news query whose date range ends within this many days of today covers "now" and reruns every time. */
const PAST_SLICE_DAYS = 14;
/** Past slices and undated queries rerun at most once per this many days. */
export const QUERY_COOLDOWN_DAYS = 30;

export function queryKey({ q, opts }: QuerySpec): string {
  return [q, opts?.topic ?? "", opts?.startDate ?? "", opts?.endDate ?? "", (opts?.includeDomains ?? []).join(",")].join("|");
}

/**
 * Picks this run's queries. News queries over the current weeks (endDate within 14 days of today)
 * run every time, since new articles appear there. Past slices and undated queries that ran within
 * the last 30 days are deferred: their results barely change, so rerunning them only returns pages
 * already seen (the cause of "43 queries returned nothing new"). At most `max` run per call.
 */
export function pickQueries(all: QuerySpec[], ctx: AdapterCtx, max: number): { run: QuerySpec[]; deferred: number } {
  const today = Date.parse(`${ctx.to}T00:00:00Z`);
  const log = ctx.cursor.query_log ?? {};
  const due = all.filter((x) => {
    const end = x.opts?.endDate ? Date.parse(`${x.opts.endDate}T00:00:00Z`) : NaN;
    const live = x.opts?.topic === "news" && Number.isFinite(end) && today - end <= PAST_SLICE_DAYS * DAY;
    if (live) return true;
    const last = log[queryKey(x)];
    return !last || today - Date.parse(`${last}T00:00:00Z`) >= QUERY_COOLDOWN_DAYS * DAY;
  });
  const run = due.slice(0, Math.max(0, max));
  return { run, deferred: all.length - run.length };
}

export function recordQuery(ctx: AdapterCtx, x: QuerySpec): void {
  const log = (ctx.cursor.query_log ??= {});
  log[queryKey(x)] = ctx.to;
  // Keep the log bounded: entries older than twice the cooldown no longer defer anything.
  const cutoff = Date.parse(`${ctx.to}T00:00:00Z`) - 2 * QUERY_COOLDOWN_DAYS * DAY;
  for (const [k, d] of Object.entries(log)) if (Date.parse(`${d}T00:00:00Z`) < cutoff) delete log[k];
}

/** Splits [from, to] into slices of `months` months, newest first. Used for news, which is dated. */
export function timeSlices(from: string, to: string, months = 3): { startDate: string; endDate: string }[] {
  const out: { startDate: string; endDate: string }[] = [];
  let end = new Date(`${to}T00:00:00Z`);
  const stop = new Date(`${from}T00:00:00Z`);
  while (end > stop && out.length < 24) {
    const start = new Date(end);
    start.setUTCMonth(start.getUTCMonth() - months);
    const s = start < stop ? stop : start;
    out.push({ startDate: s.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) });
    end = new Date(s.getTime() - DAY);
  }
  return out;
}

export function queryMax(): number {
  return Number(process.env.RADAR_TAVILY_QUERY_MAX) || 30;
}

async function runQueries(search: WebSearch, queries: QuerySpec[], ctx: AdapterCtx, source: Candidate["source"]): Promise<AdapterResult> {
  const counts: Record<string, number> = {};
  const funnel = emptyFunnel();
  const byUrl = new Map<string, Candidate>();
  let newest: string | undefined;
  const { run, deferred } = pickQueries(queries, ctx, queryMax());
  funnel.queries_deferred = deferred;
  for (const x of run) {
    const { q, opts } = x;
    let hits: SearchHit[] = [];
    try {
      // Social, video and archive hosts are never usable sources: keep them out of the result slots
      // (a third of the news hits were YouTube, Facebook and the like).
      hits = await search.search(q, opts?.includeDomains?.length ? opts : { ...opts, excludeDomains: BLOCKED_HOSTS });
    } catch (e: any) {
      ctx.log(`  query failed (${q}): ${e.message}`);
      counts[`error: ${q}`] = 1;
      continue;
    }
    funnel.queries_run++;
    recordQuery(ctx, x);
    let kept = 0;
    for (const h of hits) {
      funnel.hits++;
      if (!isUsableUrl(h.url)) { funnel.blocked_host++; continue; }
      const key = canonicalUrl(h.url);
      if (ctx.cursor.seen_keys.includes(key)) { funnel.already_seen++; continue; }
      if (byUrl.has(key)) { funnel.duplicate++; continue; }
      const doc = hitToDoc(h);
      if (!mentionsAccess(`${doc.title}\n${doc.text}`)) { funnel.no_access_terms++; continue; }
      if (doc.published_at && doc.published_at < ctx.from) { funnel.too_old++; continue; }
      if (doc.published_at && (!newest || doc.published_at > newest)) newest = doc.published_at;
      byUrl.set(key, { source, key, docs: [doc] });
      kept++;
      funnel.kept++;
    }
    counts[`${q}${opts?.startDate && opts.topic === "news" ? ` [${opts.startDate}..${opts.endDate}]` : ""}`] = kept;
  }
  return { candidates: [...byUrl.values()], counts, newest, funnel };
}

// ---------------- CourtListener ----------------

/**
 * Southern Division ADA dockets since the cursor. Each new docket is parked in `pending` until its
 * business location is sourced: by the defendant lookup (locate.ts), by a news or tracking record
 * that names the case number, or (opt-in, RADAR_CL_COMPLAINTS=1) by the complaint text in RECAP.
 * Search pages are filtered on the server, so one request yields 20 Southern Division dockets.
 */
export async function collectCourtListener(
  cl: CourtListenerClient,
  ctx: AdapterCtx,
  opts: { maxPages?: number; complaints?: boolean } = {},
): Promise<AdapterResult> {
  const counts: Record<string, number> = { search_pages: 0, dockets_found: 0, southern_division: 0, new_dockets: 0, with_complaint: 0 };
  const candidates: Candidate[] = [];
  const pending: NonNullable<SourceCursor["pending"]> = { ...(ctx.cursor.pending ?? {}) };
  let newest: string | undefined;
  let stopped: string | undefined;
  // Resume from the newest filed date already processed (minus a 7-day overlap for late indexing),
  // but only once a sweep has covered the whole window back to ctx.from. Otherwise (first backfill,
  // a sweep that stopped early, or a wider window than before) read everything from ctx.from.
  const covered = Boolean(ctx.cursor.swept_from && ctx.cursor.swept_from <= ctx.from && ctx.cursor.last_seen && ctx.cursor.last_seen > ctx.from);
  const from = covered ? shiftDays(ctx.cursor.last_seen!, -7) : ctx.from;
  let next: string | undefined;
  const maxPages = opts.maxPages ?? 50;
  try {
    const u = await cl.usage().catch(() => undefined);
    if (u?.blocked) throw new BudgetExhausted(`server-side ${u.scope ?? ""}`.trim(), new Date(u.resetAt ?? Date.now() + 3_600_000));
    for (let page = 0; page < maxPages; page++) {
      const res = await cl.searchAdaDockets({ from, to: ctx.to, next });
      counts.search_pages!++;
      for (const hit of res.hits) {
        counts.dockets_found!++;
        if (!hit.docket_number.startsWith(CACD_SOUTHERN_PREFIX)) continue;
        counts.southern_division!++;
        const key = `cl:${hit.docket_id}`;
        if (ctx.cursor.seen_keys.includes(key)) continue;
        counts.new_dockets!++;
        if (hit.date_filed && (!newest || hit.date_filed > newest)) newest = hit.date_filed;
        const facts = docketFacts(hit);
        const complaint = opts.complaints ? await cl.complaintText(hit.docket_id) : null;
        ctx.cursor.seen_keys.push(key);
        if (!complaint) {
          pending[key] ??= { reason: "city not sourced yet", first_seen: new Date().toISOString(), docket: facts, docket_url: hit.url };
          continue;
        }
        counts.with_complaint!++;
        delete pending[key];
        candidates.push({
          source: "courtlistener",
          key,
          docket: facts,
          pretriaged: true,
          docs: [
            docketDoc(facts, hit.url),
            {
              url: complaint.url || hit.url,
              title: `Complaint, ${hit.case_name}, ${hit.docket_number}`,
              publisher: "CourtListener (RECAP)",
              published_at: hit.date_filed,
              text: complaint.text.slice(0, 30_000),
            },
          ],
        });
      }
      if (!res.next) break;
      next = res.next;
    }
  } catch (e) {
    if (e instanceof BudgetExhausted) stopped = e.message;
    else throw e;
  }
  // Results are newest first: a sweep that stopped early has not reached older dockets, so the
  // cursor must not move past them. The next run re-reads the first pages from cache (6 h) or
  // live, skips what it has seen, and continues.
  if (!stopped && !covered) ctx.cursor.swept_from = ctx.from;
  return { candidates, counts, newest: stopped ? undefined : newest, stopped, pending };
}

function shiftDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ---------------- Tavily news ----------------

const NEWS_DOMAINS_EN = ["latimes.com", "ocregister.com", "voiceofoc.org", "dailypilot.com", "patch.com", "abc7.com", "ktla.com", "nbclosangeles.com", "foxla.com", "disabilityscoop.com"];

/** OC cities in groups of five: one query per group instead of one per city (34 per-city news queries returned 1 to 5 hits each, mostly other kinds of lawsuits). */
export function cityGroups(cities: readonly string[] = OC_CITIES, size = 5): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < cities.length; i += size) out.push(cities.slice(i, i + size));
  return out;
}

/**
 * News queries. English news-topic queries are dated, so a long window is split into 3-month
 * slices (each slice returns different articles); the newest slice reruns every time and older
 * ones once a month. Undated general and non-English queries rerun once a month.
 */
export function newsQueries(ctx: AdapterCtx, cities: readonly string[] = OC_CITIES): QuerySpec[] {
  const base = { includeRawContent: "markdown" as const, maxResults: 10 };
  const slices = timeSlices(ctx.from, ctx.to, 3);
  const news = (q: string) => slices.map((s) => ({ q, opts: { ...base, ...s, topic: "news" as const } }));
  const general = { ...base, topic: "general" as const, startDate: ctx.from, endDate: ctx.to };
  return [
    ...news("ADA lawsuit Orange County restaurant"),
    ...news("ADA accessibility lawsuit Orange County small business sued"),
    ...news("Unruh Act disability access lawsuit Orange County"),
    { q: "disability access lawsuit Orange County business", opts: { ...general, includeDomains: NEWS_DOMAINS_EN } },
    ...cityGroups(cities).map((g) => ({ q: `disability access ADA lawsuit filed against business in ${g.join(", ")} California`, opts: general })),
    // Korean media had the best non-English coverage (SOURCES.md section 2).
    { q: "장애인 소송 오렌지카운티 업소 ADA", opts: { ...general, includeDomains: ["koreadaily.com", "koreatimes.com", "knewsla.com"] } },
    { q: "장애인 공익소송 한인 업주 피소 어바인 가든그로브 부에나팍", opts: { ...general, includeDomains: ["koreadaily.com", "koreatimes.com", "knewsla.com"] } },
    { q: "demanda ADA discapacidad negocio Orange County Santa Ana", opts: { ...general, includeDomains: ["laopinion.com", "univision.com", "telemundo52.com"] } },
    { q: "kiện ADA người khuyết tật tiệm Little Saigon", opts: { ...general, maxResults: 5, includeDomains: ["nguoi-viet.com", "vietbao.com", "saigonnhonews.com", "viendongdaily.com"] } },
    { q: "vụ kiện ADA Westminster Garden Grove cơ sở kinh doanh", opts: { ...general, maxResults: 5, includeDomains: ["nguoi-viet.com", "vietbao.com", "saigonnhonews.com", "viendongdaily.com"] } },
  ];
}

export function collectTavilyNews(search: WebSearch, ctx: AdapterCtx, cities?: readonly string[]) {
  return runQueries(search, newsQueries(ctx, cities), ctx, "tavily_news");
}

// ---------------- Tavily tracking sites and firm blogs ----------------

export const TRACKING_DOMAINS = [
  "adatitleiii.com", "jdsupra.com", "courthousenews.com", "dailyjournal.com", "natlawreview.com",
  "nklegal.com", "scottwu.com", "skylinebusinesslaw.com", "feherlawfirm.com", "karlinlaw.com", "ada.jeffer.com",
];

export function trackingQueries(ctx: AdapterCtx) {
  const opts = { topic: "general" as const, startDate: ctx.from, endDate: ctx.to, includeRawContent: "markdown" as const, maxResults: 10, includeDomains: TRACKING_DOMAINS };
  return [
    { q: "ADA lawsuit Orange County business Central District of California", opts },
    { q: "Santa Ana federal court ADA accessibility lawsuit filed against restaurant", opts },
    { q: "Unruh Act construction-related accessibility claim Orange County", opts },
    { q: "ADA Title III lawsuit filings California", opts },
    // Defense-firm pages that list a plaintiff's recent suits by business and city.
    { q: "ADA plaintiff lawsuits filed against businesses Orange County list", opts: { ...opts, includeDomains: ["karlinlaw.com", "skylinebusinesslaw.com", "nklegal.com"] } },
  ];
}

export function collectTavilyTracking(search: WebSearch, ctx: AdapterCtx) {
  return runQueries(search, trackingQueries(ctx), ctx, "tavily_tracking");
}

// ---------------- CCDA (context only) ----------------

export async function collectCcda(search: WebSearch, ctx: AdapterCtx): Promise<AdapterResult> {
  const counts: Record<string, number> = {};
  const urls = new Set<string>();
  for (const q of ["Top Ten Alleged Construction-Related Disability Access Violations", "State and Federal Complaints and Demand Letters Report"]) {
    const hits = await search.search(q, { includeDomains: ["dgs.ca.gov"], maxResults: 10 });
    for (const h of hits) if (/\/CCDA\/Resources\/Page-Content\//i.test(h.url) && /Top-Ten|Complaints-and-Demand-Letters/i.test(h.url)) urls.add(h.url);
    counts[`found: ${q}`] = hits.length;
  }
  const pages = await search.extract([...urls].slice(0, 20));
  const now = new Date().toISOString();
  const stats = pages.flatMap((p) => parseCcdaPage(p.url, p.title ?? "", p.rawContent, now));
  counts.pages = pages.length;
  counts.stats = stats.length;
  return { candidates: [], stats, counts };
}

const clean = (s: string) => s.replace(/\*+/g, "").replace(/\s+/g, " ").trim();

/** Deterministic parse of CCDA markdown tables. No model involved. */
export function parseCcdaPage(url: string, title: string, md: string, fetchedAt: string): ContextStat[] {
  const heading = clean(md.match(/^#\s+(.+)$/m)?.[1] ?? title);
  const out: ContextStat[] = [];
  let section = heading;
  const source = { title: heading, url, publisher: "California Commission on Disability Access (dgs.ca.gov)" };
  const isTopTen = /top ten/i.test(heading);
  for (const line of md.split("\n")) {
    const t = line.trim();
    if (!t.startsWith("|") && /^\*\*.+\*\*$/.test(t) && !/^\*\*\s*\*\*$/.test(t)) section = clean(t);
    if (!t.startsWith("|")) continue;
    const cells = t.split("|").slice(1, -1).map(clean);
    if (cells.length < 3 || cells.every((c) => /^-*$/.test(c))) continue;
    const id = (s: string) => createHash("sha1").update(`${url}|${s}`).digest("hex").slice(0, 16);
    if (isTopTen) {
      const rank = Number(cells[0]);
      const count = Number(cells[2]!.replace(/,/g, ""));
      if (Number.isInteger(rank) && Number.isFinite(count)) {
        out.push({ id: id(`rank${rank}`), kind: "top_violation", period: heading.replace(/^Top Ten Alleged Construction-Related (Disability Access )?Violations\s*/i, ""), label: cells[1]!, rank, count, source, fetched_at: fetchedAt });
      }
    } else {
      const count = Number(cells[1]!.replace(/,/g, ""));
      if (cells[0] && !/type of submission/i.test(cells[0]) && Number.isFinite(count)) {
        out.push({ id: id(`${section}|${cells[0]}`), kind: "complaint_count", period: section, label: cells[0], count, percent: cells[2], source, fetched_at: fetchedAt });
      }
    }
  }
  return out;
}
