import type { TavilyClient } from "../lib/tavily.js";
import { publisherOf, type Search } from "./sources.js";

export type Tavily = Pick<TavilyClient, "search" | "extract">;
export type Page = { title: string; url: string; publisher: string; published_at?: string; text: string };
export type Log = (message: string) => void;

const MAX_CHARS = 40_000;
/** Just under a day, so the daily run always looks again but a repeat soon after costs nothing. */
const ttlHours = 20;

/** The same address without a site-search leftover such as ?search=public+comment. */
export function cleanUrl(url: string): string {
  const clean = new URL(url);
  clean.searchParams.delete("search");
  return clean.href;
}

/** PDFs often come back titled with their own address; use the file name instead. */
export function pageTitle(title: string, url: string): string {
  if (title.trim() && !/^https?:\/\//i.test(title.trim())) return title;
  const { pathname, hostname } = new URL(url);
  return pathname.split("/").filter(Boolean).at(-1)?.replace(/%20|[-_+]+/g, " ").replace(/\.?\s*pdf$/i, "").trim() || hostname;
}

/** Pages that differ only by #fragment or a trailing slash are the same page. */
export const pageKey = (url: string) => url.replace(/#.*$/, "").replace(/\/$/, "");

/** Runs one search and returns the full text of each official page it found. */
export async function collectPages(tavily: Tavily, { topic, query, domains }: Search, log: Log): Promise<Page[]> {
  const { results } = await tavily.search(query, {
    searchDepth: "advanced", maxResults: 8, includeDomains: domains, includeRawContent: "markdown", ttlHours,
  });
  const official = results.filter((r) => publisherOf(r.url));
  const text = new Map(official.map((r) => [r.url, r.rawContent ?? ""]));

  const missing = official.filter((r) => !text.get(r.url)).map((r) => r.url);
  if (missing.length) {
    const extracted = await tavily.extract(missing, { extractDepth: "advanced", format: "markdown", ttlHours });
    for (const r of extracted.results) text.set(r.url, r.rawContent);
    for (const f of extracted.failedResults) log(`[${topic}] could not read ${f.url}`);
  }

  // Too long to send whole (full code books): ask Tavily for the passages that match the topic.
  const long = official.filter((r) => text.get(r.url)!.length > MAX_CHARS).map((r) => r.url);
  if (long.length) {
    const passages = await tavily.extract(long, { query, chunksPerSource: 5, extractDepth: "advanced", format: "markdown", ttlHours });
    for (const url of long) {
      const found = passages.results.find((r) => r.url === url)?.rawContent ?? "";
      text.set(url, found.slice(0, MAX_CHARS));
      log(`[${topic}] long page, using matching passages only: ${url}`);
    }
  }

  return official.flatMap((r) => {
    const body = text.get(r.url)!.trim();
    if (!body) return [];
    const published = r.publishedDate ? new Date(r.publishedDate) : undefined;
    return [{
      title: pageTitle(r.title, r.url), url: cleanUrl(r.url), publisher: publisherOf(r.url)!, text: body,
      ...(published && !Number.isNaN(published.getTime()) && { published_at: published.toISOString().slice(0, 10) }),
    }];
  });
}
