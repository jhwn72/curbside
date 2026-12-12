// Small provider interfaces the radar codes against. api-foundation (branch john/api-foundation)
// is building the real Claude/Tavily clients (cache, usage log, fixture mode) in src/lib.
// When those land, swap the default implementations below for adapters over src/lib; the radar
// itself only sees these interfaces, so nothing else changes.
import Anthropic from "@anthropic-ai/sdk";
import { tavily } from "@tavily/core";
import { z } from "zod";

export const MODELS = {
  triage: "claude-haiku-5-5",
  extract: "claude-sonnet-5-5",
  normalize: "claude-haiku-5-5",
} as const;

export interface LlmClient {
  /** Structured output via a forced tool call, Zod-validated, retried once on invalid output. */
  structured<S extends z.ZodType>(opts: {
    model: string;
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

/** Thrown when a provider needs a key that is not configured. */
export class MissingKeyError extends Error {
  constructor(public readonly envVar: string) {
    super(`${envVar} is not set; add it to apps/api/.env`);
  }
}

// ---------- default implementations (replace with src/lib adapters) ----------

export function anthropicLlm(apiKey = process.env.ANTHROPIC_API_KEY): LlmClient {
  if (!apiKey) throw new MissingKeyError("ANTHROPIC_API_KEY");
  const client = new Anthropic({ apiKey });
  return {
    async structured({ model, system, prompt, schema, toolName, toolDescription, maxTokens = 4096 }) {
      const input_schema = z.toJSONSchema(schema, { target: "draft-7" }) as Anthropic.Tool.InputSchema;
      const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await client.messages.create({
          model,
          max_tokens: maxTokens,
          system,
          messages,
          tools: [{ name: toolName, description: toolDescription, input_schema }],
          tool_choice: { type: "tool", name: toolName },
        });
        const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
        const parsed = schema.safeParse(call?.input);
        if (parsed.success) return parsed.data;
        if (attempt === 0 && call) {
          messages.push({ role: "assistant", content: res.content });
          messages.push({
            role: "user",
            content: [{
              type: "tool_result",
              tool_use_id: call.id,
              is_error: true,
              content: `Invalid output: ${parsed.error.message.slice(0, 1500)}. Call ${toolName} again with valid input.`,
            }],
          });
        }
      }
      throw new Error(`${toolName}: model output failed validation twice`);
    },
  };
}

export function tavilySearch(apiKey = process.env.TAVILY_API_KEY): WebSearch {
  if (!apiKey) throw new MissingKeyError("TAVILY_API_KEY");
  const client = tavily({ apiKey });
  return {
    async search(query, opts = {}) {
      const res = await client.search(query, { ...opts });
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
      const res = await client.extract(urls, { format: "markdown" });
      return res.results.map((r) => ({ url: r.url, title: r.title, rawContent: r.rawContent }));
    },
  };
}

/**
 * Dev-only WebSearch over the signed-in `tvly` CLI (RADAR_SEARCH=tvly-cli). Lets the Tavily and
 * CCDA adapters run live on a machine where the CLI is logged in but no key is in apps/api/.env.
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
