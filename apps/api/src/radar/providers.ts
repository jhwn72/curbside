// The two small interfaces the radar codes against, and adapters onto the shared clients in
// src/lib (cache, usage log and fixture mode come from there). Tests pass fakes.
import type { z } from "zod";
import { MODELS as LIB_MODELS, type ClaudeClient, type ClaudeModel } from "../lib/claude.js";
import type { TavilyClient } from "../lib/tavily.js";

export const MODELS = {
  triage: LIB_MODELS.haiku,
  extract: LIB_MODELS.sonnet,
  normalize: LIB_MODELS.haiku,
} as const;

export interface LlmClient {
  /** Structured output via a forced tool call, Zod-validated, retried once on invalid output. */
  structured<S extends z.ZodType>(opts: {
    model: ClaudeModel;
    system: string;
    prompt: string;
    schema: S;
    toolName: string;
    toolDescription: string;
    maxTokens?: number;
  }): Promise<z.infer<S>>;
}

export type SearchHit = {
  url: string;
  title: string;
  content: string;
  rawContent?: string;
  publishedDate?: string;
  score?: number;
};

export type SearchOptions = {
  topic?: "general" | "news";
  maxResults?: number;
  startDate?: string;        // YYYY-MM-DD
  endDate?: string;
  includeDomains?: string[];
  excludeDomains?: string[];
  includeRawContent?: false | "markdown" | "text";
  searchDepth?: "basic" | "advanced";
};

export interface WebSearch {
  search(query: string, opts?: SearchOptions): Promise<SearchHit[]>;
  extract(urls: string[]): Promise<{ url: string; title: string | null; rawContent: string }[]>;
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export function llmFromClaude(claude: ClaudeClient): LlmClient {
  return {
    async structured({ model, system, prompt, schema, toolName, toolDescription, maxTokens }) {
      const res = await claude.structured({
        model,
        system,
        prompt,
        maxTokens,
        tool: { name: toolName, description: toolDescription, schema },
        // Keyed by the full prompt; keep a week so reruns of the same item cost nothing.
        ttlHours: 24 * 7,
      });
      return res.data as z.infer<typeof schema>;
    },
  };
}

export function searchFromTavily(tavily: TavilyClient): WebSearch {
  return {
    async search(query, opts = {}) {
      // Results change between runs, so search responses are cached for 6 hours only.
      const res = await tavily.search(query, { ...opts, ttlHours: 6 });
      return res.results.map((r) => ({
        url: r.url,
        title: r.title,
        content: r.content,
        rawContent: r.rawContent,
        publishedDate: r.publishedDate || undefined,
        score: r.score,
      }));
    },
    async extract(urls) {
      if (urls.length === 0) return [];
      const res = await tavily.extract(urls, { format: "markdown", ttlHours: 24 * 7 });
      return res.results.map((r) => ({ url: r.url, title: r.title, rawContent: r.rawContent }));
    },
  };
}

/**
 * Dev-only WebSearch over the signed-in `tvly` CLI (RADAR_SEARCH=tvly-cli). Lets the Tavily and
 * CCDA adapters run live on a machine where the CLI is logged in but no key is in apps/api/.env.
 * Bypasses the cache, usage log and fixtures, so it is never used when CURBSIDE_FIXTURES is set.
 */
export function tvlyCliSearch(bin = "tvly"): WebSearch {
  const run = async (args: string[]): Promise<any> => {
    const { execFile } = await import("node:child_process");
    const out = await new Promise<string>((res, rej) =>
      execFile(bin, [...args, "--json"], { maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => (err ? rej(err) : res(stdout))),
    );
    return JSON.parse(out);
  };
  return {
    async search(query, opts = {}) {
      const args = ["search", query];
      if (opts.topic) args.push("--topic", opts.topic);
      if (opts.maxResults) args.push("--max-results", String(opts.maxResults));
      if (opts.startDate) args.push("--start-date", opts.startDate);
      if (opts.endDate) args.push("--end-date", opts.endDate);
      if (opts.includeDomains?.length) args.push("--include-domains", opts.includeDomains.join(","));
      if (opts.excludeDomains?.length) args.push("--exclude-domains", opts.excludeDomains.join(","));
      // The CLI path rejects include_raw_content="markdown"; full text comes from extract() after triage.
      if (opts.searchDepth) args.push("--depth", opts.searchDepth);
      const body = await run(args);
      const results: any[] = Array.isArray(body) ? body[0]?.results ?? [] : body.results ?? [];
      return results.map((r) => ({
        url: r.url,
        title: r.title,
        content: r.content ?? "",
        rawContent: r.raw_content ?? r.rawContent ?? undefined,
        publishedDate: r.published_date ?? r.publishedDate ?? undefined,
        score: r.score,
      }));
    },
    async extract(urls) {
      if (urls.length === 0) return [];
      const body = await run(["extract", ...urls, "--format", "markdown"]);
      return (body.results ?? []).map((r: any) => ({ url: r.url, title: r.title ?? null, rawContent: r.raw_content ?? r.rawContent ?? "" }));
    },
  };
}
