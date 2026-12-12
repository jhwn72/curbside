// The lawsuit radar job: sweep sources, triage, extract, validate, merge, link-check, save.
// Used by `pnpm backfill --months 24`, `POST /v1/admin/refresh?job=lawsuits` and the 6-hour cron.
import type { IssueCategory, LawsuitRecord } from "@curbside/shared";
import type { AppContext } from "../context.js";
import { MissingKeyError } from "../lib/provider.js";
import { CourtListenerClient, limitsFromEnv, Throttle, type CallFn } from "./courtlistener.js";
import { extractRecords, isRejection, normalizeIssues, triage, validateExtracted, type Draft } from "./extract.js";
import { checkRecords } from "./linkcheck.js";
import { normCaseNumber, partyCounts, upsert } from "./merge.js";
import { llmFromClaude, searchFromTavily, tvlyCliSearch, type FetchLike, type LlmClient, type WebSearch } from "./providers.js";
import { LawsuitRecordSchema, SOURCE_IDS, type Candidate, type PendingDocket, type SourceId } from "./schema.js";
import {
  collectCcda, collectCourtListener, collectTavilyNews, collectTavilyTracking,
  type AdapterCtx, type AdapterResult,
} from "./sources.js";
import { getCursor, markSeen, SqliteRadarStore, type RadarStore } from "./store.js";
import { isLocated, locateDocket } from "./locate.js";

export type RadarDeps = {
  store: RadarStore;
  /** Each provider is optional: a missing key skips the sources that need it, with a note. */
  llm?: LlmClient;
  search?: WebSearch;
  courtListener?: (throttle: Throttle) => CourtListenerClient | undefined;
  fetchImpl?: FetchLike;
  /** Coordinates for map pins; city-precision records get the city's center (shown as approximate). */
  geocode?: (query: string) => Promise<{ lat: number; lng: number } | null>;
  now?: () => Date;
  log?: (msg: string) => void;
};

export type SourceReport = {
  source: SourceId;
  skipped?: string;
  stopped?: string;
  candidates: number;
  triaged_in: number;
  records_extracted: number;
  rejected: { business?: string; reason: string }[];
  created: number;
  merged: number;
  context_stats?: number;
  counts: Record<string, number>;
};

export type RunReport = {
  started_at: string;
  finished_at: string;
  window: { from: string; to: string };
  sources: SourceReport[];
  link_check: { checked: number; dropped: { id: string; business: string; reason: string }[]; dead_sources: number };
  totals: { records: number; created_this_run: number; merged_this_run: number; pending_dockets: number; context_stats: number };
  top_firms: { name: string; total: number }[];
  sample: LawsuitRecord[];
};

/**
 * Builds deps from the app context. A provider whose key is missing (and that can't replay
 * fixtures) is left out, so its sources show "skipped: KEY missing" in the run report.
 */
export function depsFromContext(ctx: AppContext, log: (msg: string) => void = console.log): RadarDeps {
  const { env } = ctx;
  const replay = env.CURBSIDE_FIXTURES === "1";
  const has = (key: "ANTHROPIC_API_KEY" | "TAVILY_API_KEY" | "COURTLISTENER_TOKEN") => replay || Boolean(env[key]);
  const call: CallFn = async (operation, request, live, ttlHours) =>
    (await ctx.providers.call({ provider: "courtlistener", operation, request, ttlHours, live: async () => ({ value: await live() }) })).value;
  const cliSearch = process.env.RADAR_SEARCH === "tvly-cli" && !env.CURBSIDE_FIXTURES.match(/^(1|record)$/);
  return {
    store: new SqliteRadarStore(ctx.db),
    llm: has("ANTHROPIC_API_KEY") ? llmFromClaude(ctx.claude) : undefined,
    search: cliSearch ? tvlyCliSearch() : has("TAVILY_API_KEY") ? searchFromTavily(ctx.tavily) : undefined,
    courtListener: (throttle) => (has("COURTLISTENER_TOKEN") ? new CourtListenerClient(env.COURTLISTENER_TOKEN, throttle, fetch, call) : undefined),
    geocode: async (q) => {
      try {
        return await ctx.geocoder.geocode(q);
      } catch (e) {
        if (e instanceof MissingKeyError) return null;
        throw e;
      }
    },
    log,
  };
}

let running: Promise<RunReport> | null = null;

/** Runs the radar. Concurrent calls share the run in progress instead of starting a second one. */
export type RunOpts = {
  months?: number;
  sources?: SourceId[];
  /** Collect candidates only: no Claude, nothing saved. */
  collectOnly?: boolean;
  /** Defendant lookups per run (1 Tavily credit + 1 Claude call each). Default RADAR_LOCATE_MAX or 40. */
  locateMax?: number;
};

export function refreshLawsuits(deps: RadarDeps, opts: RunOpts = {}): Promise<RunReport> {
  running ??= runOnce(deps, opts).finally(() => (running = null));
  return running;
}

async function mapLimit<T>(items: T[], limit: number, fn: (x: T) => Promise<void>) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, q.length) }, async () => {
    for (let x = q.shift(); x !== undefined; x = q.shift()) await fn(x);
  }));
}

async function runOnce(deps: RadarDeps, opts: RunOpts): Promise<RunReport> {
  const log = deps.log ?? (() => {});
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const to = nowIso.slice(0, 10);
  const fromDate = new Date(now);
  fromDate.setUTCMonth(fromDate.getUTCMonth() - (opts.months ?? 1));
  const from = fromDate.toISOString().slice(0, 10);
  const state = await deps.store.load();
  const throttle = new Throttle(state.courtlistener_requests, limitsFromEnv());
  const cl = deps.courtListener?.(throttle);
  const wanted = opts.sources ?? SOURCE_IDS;
  const reports: SourceReport[] = [];
  const touched = new Set<string>();
  const apiVerifiedUrls = new Set<string>();
  let created = 0, merged = 0;

  for (const source of wanted) {
    const cursor = getCursor(state, source);
    const ctx: AdapterCtx = { from, to, cursor, log };
    const rep: SourceReport = { source, candidates: 0, triaged_in: 0, records_extracted: 0, rejected: [], created: 0, merged: 0, counts: {} };
    reports.push(rep);
    const needsSearch = source !== "courtlistener";
    if (needsSearch && !deps.search) { rep.skipped = "TAVILY_API_KEY missing"; continue; }
    if (source === "courtlistener" && !cl) { rep.skipped = "COURTLISTENER_TOKEN missing"; continue; }
    if (source !== "ccda" && !deps.llm && !opts.collectOnly) { rep.skipped = "ANTHROPIC_API_KEY missing (needed for extraction)"; continue; }
    log(`[radar] ${source}: collecting ${from} → ${to}`);

    let res: AdapterResult;
    try {
      res =
        source === "courtlistener" ? await collectCourtListener(cl!, ctx, { complaints: process.env.RADAR_CL_COMPLAINTS === "1" })
        : source === "tavily_news" ? await collectTavilyNews(deps.search!, ctx)
        : source === "tavily_tracking" ? await collectTavilyTracking(deps.search!, ctx)
        : await collectCcda(deps.search!, ctx);
    } catch (e: any) {
      rep.skipped = `adapter failed: ${e.message}`;
      continue;
    }
    rep.counts = res.counts;
    rep.stopped = res.stopped;
    rep.candidates = res.candidates.length;
    if (res.pending) cursor.pending = res.pending;
    for (const s of res.stats ?? []) state.context[s.id] = s;
    rep.context_stats = res.stats?.length;
    if (opts.collectOnly) {
      for (const c of res.candidates) log(`    candidate: ${c.docs[0]?.publisher} | ${c.docs[0]?.published_at ?? "-"} | ${c.docs[0]?.title.slice(0, 90)}`);
      continue;
    }

    await mapLimit(res.candidates, 4, async (c: Candidate) => {
      try {
        for (const d of c.docs) apiVerifiedUrls.add(d.url);
        const t = await triage(deps.llm!, c);
        if (!t.keep) { markSeen(cursor, c.key); return; }
        rep.triaged_in++;
        if (deps.search && c.source !== "courtlistener") await fillFullText(deps.search, c);
        const extracted = await extractRecords(deps.llm!, c);
        rep.records_extracted += extracted.length;
        for (const e of extracted) {
          const v = validateExtracted(e, c);
          if (isRejection(v)) { rep.rejected.push(v); continue; }
          const draft: Draft & { issues: IssueCategory[] } = { ...v, issues: await normalizeIssues(deps.llm!, v.issues_quoted) };
          attachPendingDocket(draft, state.cursors.courtlistener?.pending);
          const id = upsertValidated(state.records, draft, nowIso, rep);
          if (id) touched.add(id);
        }
        markSeen(cursor, c.key);
      } catch (e: any) {
        // Leave the item unseen so the next run retries it.
        rep.rejected.push({ reason: `error: ${e.message}` });
      }
    });
    if (source === "courtlistener" && cursor.pending) {
      if (deps.search) {
        const max = opts.locateMax ?? (Number(process.env.RADAR_LOCATE_MAX) || 40);
        await locatePending(cursor.pending, deps.search, deps.llm!, max, nowIso, rep, state.records, touched, apiVerifiedUrls, log);
      } else rep.counts.locate_skipped_no_tavily = Object.keys(cursor.pending).length;
    }
    created += rep.created;
    merged += rep.merged;
    if (res.newest && (!cursor.last_seen || res.newest > cursor.last_seen)) cursor.last_seen = res.newest;
    cursor.last_run = nowIso;
    log(`[radar] ${source}: ${rep.candidates} candidates, ${rep.triaged_in} relevant, ${rep.created} new, ${rep.merged} merged, ${rep.rejected.length} rejected${rep.stopped ? ` (stopped: ${rep.stopped})` : ""}`);
  }

  if (opts.collectOnly) {
    return { started_at: nowIso, finished_at: new Date().toISOString(), window: { from, to }, sources: reports,
      link_check: { checked: 0, dropped: [], dead_sources: 0 },
      totals: { records: Object.keys(state.records).length, created_this_run: 0, merged_this_run: 0, pending_dockets: 0, context_stats: 0 },
      top_firms: [], sample: [] };
  }

  // Link check: records touched this run, plus older ones due for a recheck (cached for 72 h).
  const toCheck = Object.values(state.records);
  const lc = await checkRecords(toCheck, state.meta, { fetchImpl: deps.fetchImpl, nowIso, apiVerifiedUrls });
  for (const d of lc.dropped) {
    delete state.records[d.id];
    delete state.meta[d.id];
  }
  for (const r of lc.kept) state.records[r.id] = r;
  if (deps.geocode) await geocodeRecords(Object.values(state.records), deps.geocode, log);
  state.courtlistener_requests = throttle.timestamps;
  await deps.store.save(state);

  const all = Object.values(state.records);
  const sample = [...all].filter((r) => touched.has(r.id)).slice(0, 3);
  return {
    started_at: nowIso,
    finished_at: new Date().toISOString(),
    window: { from, to },
    sources: reports,
    link_check: { checked: toCheck.length, dropped: lc.dropped, dead_sources: lc.deadSources },
    totals: {
      records: all.length,
      created_this_run: created,
      merged_this_run: merged,
      pending_dockets: Object.keys(state.cursors.courtlistener?.pending ?? {}).length,
      context_stats: Object.keys(state.context).length,
    },
    top_firms: partyCounts(all, "plaintiff_firm").slice(0, 5).map(({ name, total }) => ({ name, total })),
    sample: sample.length ? sample : all.slice(0, 3),
  };
}

/** Adds lat/lng to records that lack them. Address-level when we have one, else the city center. */
async function geocodeRecords(records: LawsuitRecord[], geocode: NonNullable<RadarDeps["geocode"]>, log: (m: string) => void) {
  for (const r of records) {
    if (r.lat !== undefined && r.lng !== undefined) continue;
    const query = r.address && r.location_precision !== "city" ? `${r.address}, ${r.city}, CA${r.zip ? ` ${r.zip}` : ""}` : `${r.city}, Orange County, CA`;
    try {
      let g = await geocode(query);
      if (!g && r.location_precision !== "city") {
        // Address not found: pin at the city center and say so.
        g = await geocode(`${r.city}, Orange County, CA`);
        if (g) r.location_precision = "city";
      }
      if (g) Object.assign(r, { lat: g.lat, lng: g.lng });
    } catch (e: any) {
      log(`  geocode failed for ${r.id}: ${e.message}`);
    }
  }
}

/** Search results may carry only a snippet: read the full page before extraction (kept items only). */
async function fillFullText(search: WebSearch, c: Candidate) {
  const short = c.docs.filter((d) => d.text.length < 2_000);
  if (short.length === 0) return;
  try {
    const pages = await search.extract(short.map((d) => d.url));
    for (const d of short) {
      const p = pages.find((x) => x.url === d.url);
      if (p?.rawContent && p.rawContent.length > d.text.length) d.text = p.rawContent.slice(0, 24_000);
    }
  } catch {
    // Keep the snippet; quote checks still run against whatever text we have.
  }
}

function upsertValidated(records: Record<string, LawsuitRecord>, draft: Draft & { issues: IssueCategory[] }, nowIso: string, rep: SourceReport): string | null {
  const { id, created } = upsert(records, draft, nowIso);
  const parsed = LawsuitRecordSchema.safeParse(records[id]);
  if (!parsed.success) {
    if (created) delete records[id];
    rep.rejected.push({ business: draft.business_name, reason: `schema: ${parsed.error.issues[0]?.message}` });
    return null;
  }
  if (created) rep.created++;
  else rep.merged++;
  return id;
}

/**
 * A news or tracking record that names a case number we parked (docket with no sourced city):
 * attach the CourtListener docket as a source and take court, filed date and plaintiff from it.
 */
function attachPendingDocket(draft: Draft, pending: NonNullable<ReturnType<typeof getCursor>["pending"]> | undefined) {
  if (!draft.case_number || !pending) return;
  const want = normCaseNumber(draft.case_number);
  for (const [key, p] of Object.entries(pending)) {
    if (!p.docket || normCaseNumber(p.docket.case_number) !== want) continue;
    draft.court = p.docket.court;
    draft.case_number = p.docket.case_number;
    draft.filed_date = p.docket.filed_date ?? draft.filed_date;
    draft.plaintiff ??= p.docket.plaintiff;
    draft.docket_id = p.docket.docket_id;
    if (p.docket_url && !draft.sources.some((s) => s.url === p.docket_url)) {
      draft.sources.push({ title: `${p.docket.case_name}, ${p.docket.case_number} (C.D. Cal.)`, url: p.docket_url, publisher: "CourtListener", published_at: p.docket.filed_date });
    }
    delete pending[key];
    return;
  }
}

const RELOCATE_AFTER_DAYS = 30;

/**
 * Defendant lookup for parked dockets, newest filed first, up to `max` per run. A located docket
 * becomes a record (docket + listing as sources) and leaves `pending`; a dropped one stays parked
 * with the reason, so news can still place it, and is looked up again after 30 days.
 */
async function locatePending(
  pending: Record<string, PendingDocket>,
  search: WebSearch,
  llm: LlmClient,
  max: number,
  nowIso: string,
  rep: SourceReport,
  records: Record<string, LawsuitRecord>,
  touched: Set<string>,
  apiVerifiedUrls: Set<string>,
  log: (m: string) => void,
) {
  const cutoff = new Date(Date.parse(nowIso) - RELOCATE_AFTER_DAYS * 86_400_000).toISOString();
  const due = Object.entries(pending)
    .filter(([, p]) => p.docket && p.docket_url && (!p.locate_attempted || p.locate_attempted < cutoff))
    .sort(([, a], [, b]) => (b.docket!.filed_date ?? "").localeCompare(a.docket!.filed_date ?? ""));
  const batch = due.slice(0, Math.max(0, max));
  rep.counts.locate_due = due.length;
  rep.counts.locate_attempted = 0;
  rep.counts.located = 0;
  rep.counts.locate_deferred = due.length - batch.length;
  await mapLimit(batch, 3, async ([key, p]) => {
    rep.counts.locate_attempted!++;
    try {
      const r = await locateDocket(search, llm, p.docket!, p.docket_url!);
      if (!isLocated(r)) {
        p.locate_attempted = nowIso;
        p.reason = `lookup: ${r.reason}`;
        rep.rejected.push({ business: r.business, reason: `lookup: ${simplifyReason(r.reason)}` });
        return;
      }
      for (const s of r.draft.sources) apiVerifiedUrls.add(s.url);
      const id = upsertValidated(records, { ...r.draft, issues: [] }, nowIso, rep);
      if (id) {
        touched.add(id);
        rep.counts.located!++;
        delete pending[key];
        log(`    located: ${r.draft.business_name}, ${r.draft.city} (${r.draft.location_precision}) | ${p.docket!.case_number} | ${r.draft.sources[1]?.url}`);
      } else p.locate_attempted = nowIso;
    } catch (e: any) {
      // Provider error (budget, network): leave it due so the next run retries.
      rep.rejected.push({ business: p.docket!.defendants[0], reason: `lookup error: ${e.message}` });
    }
  });
}

/** Groups free-text model reasons for the report. */
function simplifyReason(r: string): string {
  return r.replace(/^no clear listing \(.*\)$/, "no clear listing").replace(/^listing is in ".*", not Orange County$/, "listing is outside Orange County").replace(/^best page is not a listing \(.*\)$/, "best page is not a listing").replace(/^confidence .*$/, "low confidence");
}

/** Short human-readable report for the CLI and logs. */
export function formatReport(r: RunReport): string {
  const lines = [`Lawsuit radar ${r.window.from} → ${r.window.to}`];
  for (const s of r.sources) {
    if (s.skipped) { lines.push(`  ${s.source.padEnd(16)} skipped: ${s.skipped}`); continue; }
    lines.push(
      `  ${s.source.padEnd(16)} candidates ${s.candidates}, relevant ${s.triaged_in}, extracted ${s.records_extracted}, new ${s.created}, merged ${s.merged}, rejected ${s.rejected.length}` +
        (s.context_stats ? `, context stats ${s.context_stats}` : "") + (s.stopped ? `\n${" ".repeat(19)}stopped early: ${s.stopped}` : ""),
    );
    const reasons = new Map<string, number>();
    for (const x of s.rejected) reasons.set(x.reason, (reasons.get(x.reason) ?? 0) + 1);
    for (const [reason, n] of reasons) lines.push(`${" ".repeat(19)}rejected ${n}× ${reason}`);
    const zero = Object.entries(s.counts).filter(([, n]) => n === 0).length;
    lines.push(`${" ".repeat(19)}${Object.keys(s.counts).length} queries/steps, ${zero} returned nothing new`);
  }
  lines.push(`  link check: ${r.link_check.checked} records, ${r.link_check.dead_sources} dead sources, ${r.link_check.dropped.length} records dropped`);
  lines.push(`  totals: ${r.totals.records} records (${r.totals.created_this_run} new, ${r.totals.merged_this_run} merged), ${r.totals.pending_dockets} dockets waiting for a sourced city, ${r.totals.context_stats} CCDA stats`);
  if (r.top_firms.length) lines.push(`  firms by record count: ${r.top_firms.map((f) => `${f.name} (${f.total})`).join(", ")}`);
  if (r.sample.length) {
    lines.push("  sample:");
    for (const s of r.sample) lines.push(`    - ${s.business_name}, ${s.city} | ${s.filed_date ?? "date unknown"} | ${s.case_number ?? "no case number"} | ${s.issues.join(", ") || "issues unknown"} | ${s.sources[0]?.url}`);
  }
  return lines.join("\n");
}
