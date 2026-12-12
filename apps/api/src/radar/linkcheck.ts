// Link checker: every record must keep at least one source URL that resolves (brief 8).
// live: 2xx/3xx. dead: 404/410, DNS or connection failure. unverified: 401/403/429/5xx/timeouts
// (bot walls such as CloudFront in front of CourtListener pages). Dead sources are removed;
// a record is kept only if at least one source is live now, was fetched by a provider in this run
// (apiVerifiedUrls: the authenticated CourtListener API or Tavily returned its content), or was
// live within the last 30 days and is only blocked to our checker now.
import type { LawsuitRecord } from "@curbside/shared";
import type { FetchLike } from "./providers.js";
import type { RecordMeta } from "./store.js";

export type LinkStatus = { status: "live" | "dead" | "unverified"; http?: number };

export async function checkUrl(url: string, fetchImpl: FetchLike = fetch, timeoutMs = 12_000): Promise<LinkStatus> {
  const attempt = async (method: "HEAD" | "GET"): Promise<LinkStatus> => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method,
        redirect: "follow",
        signal: ctrl.signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; curbside-linkcheck/0.1)", Accept: "text/html,application/pdf,*/*" },
      });
      res.body?.cancel().catch(() => {});
      if (res.status < 400) return { status: "live", http: res.status };
      if (res.status === 404 || res.status === 410) return { status: "dead", http: res.status };
      return { status: "unverified", http: res.status };
    } catch (e: any) {
      if (e?.name === "AbortError") return { status: "unverified" };
      return { status: "dead" };
    } finally {
      clearTimeout(t);
    }
  };
  const head = await attempt("HEAD");
  if (head.status === "live") return head;
  // Many servers reject HEAD (405) or bots; retry with GET before deciding.
  const get = await attempt("GET");
  if (get.status === "live" || get.status === "dead") return get;
  return head.status === "dead" ? head : get;
}

export type LinkCheckResult = { kept: LawsuitRecord[]; dropped: { id: string; business: string; reason: string }[]; deadSources: number };

export async function checkRecords(
  records: LawsuitRecord[],
  meta: Record<string, RecordMeta>,
  opts: { fetchImpl?: FetchLike; nowIso: string; concurrency?: number; recheckAfterHours?: number; apiVerifiedUrls?: Set<string> },
): Promise<LinkCheckResult> {
  const cache = new Map<string, Promise<LinkStatus>>();
  const recheckMs = (opts.recheckAfterHours ?? 72) * 3_600_000;
  const status = (url: string, prev?: { status: LinkStatus["status"]; checked_at: string; http?: number }) => {
    if (opts.apiVerifiedUrls?.has(url)) return Promise.resolve<LinkStatus>({ status: "live" });
    if (prev && prev.status === "live" && Date.parse(opts.nowIso) - Date.parse(prev.checked_at) < recheckMs) return Promise.resolve<LinkStatus>(prev);
    if (!cache.has(url)) cache.set(url, checkUrl(url, opts.fetchImpl));
    return cache.get(url)!;
  };

  const kept: LawsuitRecord[] = [];
  const dropped: LinkCheckResult["dropped"] = [];
  let deadSources = 0;
  const queue = [...records];
  const worker = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      const m = (meta[r.id] ??= {});
      m.links ??= {};
      const results = await Promise.all(r.sources.map((s) => status(s.url, m.links![s.url])));
      const recentlyLive = r.sources.map((s) => {
        const last = m.links![s.url]?.last_live;
        return !!last && Date.parse(opts.nowIso) - Date.parse(last) < 30 * 86_400_000;
      });
      r.sources.forEach((s, i) => {
        const x = results[i]!;
        m.links![s.url] = { ...x, checked_at: opts.nowIso, last_live: x.status === "live" ? opts.nowIso : m.links![s.url]?.last_live };
      });
      const keepIdx = results.map((x, i) => (x.status === "dead" ? -1 : i)).filter((i) => i >= 0);
      deadSources += r.sources.length - keepIdx.length;
      const usable = keepIdx.some((i) => results[i]!.status === "live" || recentlyLive[i]);
      if (!usable) {
        dropped.push({ id: r.id, business: r.business_name, reason: keepIdx.length === 0 ? "all sources dead" : "no source could be verified" });
        continue;
      }
      // Remap outcome.source_index after removing dead sources.
      let outcome = r.outcome;
      if (outcome) {
        const pos = keepIdx.indexOf(outcome.source_index);
        outcome = pos >= 0 ? { ...outcome, source_index: pos } : undefined;
      }
      kept.push({ ...r, sources: keepIdx.map((i) => r.sources[i]!), outcome });
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 6 }, worker));
  return { kept, dropped, deadSources };
}
