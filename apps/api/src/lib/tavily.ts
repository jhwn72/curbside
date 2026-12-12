// Tavily client (@tavily/core): search to find candidates, extract to read full
// pages, crawl only for list pages (brief 4.1). Options use the SDK's
// camelCase names, e.g. { topic: "news", timeRange: "month", includeDomains: [...] }.
// Every call goes through ProviderRuntime: cached, logged, replayable.
import {
  tavily,
  type TavilyCrawlOptions,
  type TavilyCrawlResponse,
  type TavilyExtractOptions,
  type TavilyExtractResponse,
  type TavilySearchOptions,
  type TavilySearchResponse,
} from "@tavily/core";
import { MissingKeyError, type ProviderRuntime } from "./provider.js";

/** The network seam; tests pass a fake with the same three methods. */
export interface TavilyTransport {
  search(query: string, options: TavilySearchOptions): Promise<TavilySearchResponse>;
  extract(urls: string[], options: TavilyExtractOptions): Promise<TavilyExtractResponse>;
  crawl(url: string, options: TavilyCrawlOptions): Promise<TavilyCrawlResponse>;
}

export function sdkTavilyTransport(apiKey: string | undefined): TavilyTransport {
  let client: ReturnType<typeof tavily> | undefined;
  const get = () => {
    if (!apiKey) throw new MissingKeyError("TAVILY_API_KEY");
    return (client ??= tavily({ apiKey }));
  };
  return {
    search: (q, o) => get().search(q, o),
    extract: (u, o) => get().extract(u, o),
    crawl: (u, o) => get().crawl(u, o),
  };
}

type CacheOpt = { ttlHours?: number | null };

export class TavilyClient {
  constructor(
    private readonly runtime: ProviderRuntime,
    private readonly transport: TavilyTransport,
  ) {}

  async search(query: string, options: TavilySearchOptions & CacheOpt = {}): Promise<TavilySearchResponse> {
    const { ttlHours, ...opts } = options;
    const o = { includeUsage: true, ...opts };
    const r = await this.runtime.call({
      provider: "tavily",
      operation: "search",
      request: { query, options: o },
      ttlHours,
      live: async () => {
        const value = await this.transport.search(query, o);
        return { value, usage: { credits: value.usage?.credits } };
      },
    });
    return r.value;
  }

  async extract(urls: string[], options: TavilyExtractOptions & CacheOpt = {}): Promise<TavilyExtractResponse> {
    if (urls.length === 0) throw new Error("extract() needs at least one URL");
    if (urls.length > 20) throw new Error("Tavily extract takes at most 20 URLs per call");
    const { ttlHours, ...opts } = options;
    const o = { includeUsage: true, ...opts };
    const r = await this.runtime.call({
      provider: "tavily",
      operation: "extract",
      request: { urls, options: o },
      ttlHours,
      live: async () => {
        const value = await this.transport.extract(urls, o);
        return { value, usage: { credits: value.usage?.credits } };
      },
    });
    return r.value;
  }

  async crawl(url: string, options: TavilyCrawlOptions & CacheOpt = {}): Promise<TavilyCrawlResponse> {
    const { ttlHours, ...opts } = options;
    const o = { includeUsage: true, ...opts };
    const r = await this.runtime.call({
      provider: "tavily",
      operation: "crawl",
      request: { url, options: o },
      ttlHours,
      live: async () => {
        const value = await this.transport.crawl(url, o);
        return { value, usage: { credits: value.usage?.credits } };
      },
    });
    return r.value;
  }
}
