import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { openDb } from "../src/db/index.js";
import { FixtureMissingError, ProviderRuntime, requestKey, stableStringify } from "../src/lib/provider.js";
import { TavilyClient, type TavilyTransport } from "../src/lib/tavily.js";
import { tempDir } from "./helpers.js";

function runtime(fixtures: "0" | "1" | "record" = "0", dir = tempDir(), ttl = 24) {
  return new ProviderRuntime(openDb(":memory:"), { fixtures, fixturesDir: dir, cacheTtlHours: ttl });
}

describe("ProviderRuntime", () => {
  it("hashes requests independent of key order", () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(stableStringify({ a: { c: 3, d: 2 }, b: 1 }));
    expect(requestKey("p", "o", { a: 1, b: 2 })).toBe(requestKey("p", "o", { b: 2, a: 1 }));
    expect(requestKey("p", "o", { a: 1 })).not.toBe(requestKey("p", "o", { a: 2 }));
  });

  it("caches within TTL and calls again after expiry", async () => {
    const rt = runtime();
    const live = vi.fn(async () => ({ value: { n: 1 } }));
    expect((await rt.call({ provider: "t", operation: "op", request: { q: 1 }, live })).source).toBe("live");
    expect((await rt.call({ provider: "t", operation: "op", request: { q: 1 }, live })).source).toBe("cache");
    expect(live).toHaveBeenCalledTimes(1);

    rt.db.prepare("UPDATE cache SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    expect((await rt.call({ provider: "t", operation: "op", request: { q: 1 }, live })).source).toBe("live");
    expect(live).toHaveBeenCalledTimes(2);
  });

  it("ttlHours 0 skips the cache", async () => {
    const rt = runtime();
    const live = vi.fn(async () => ({ value: 1 }));
    await rt.call({ provider: "t", operation: "op", request: {}, live, ttlHours: 0 });
    await rt.call({ provider: "t", operation: "op", request: {}, live, ttlHours: 0 });
    expect(live).toHaveBeenCalledTimes(2);
  });

  it("records fixtures, then replays them without the network", async () => {
    const dir = tempDir();
    const rec = runtime("record", dir);
    await rec.call({ provider: "t", operation: "op", request: { q: "hi" }, live: async () => ({ value: { answer: 42 } }) });
    const files = fs.readdirSync(`${dir}/t`);
    expect(files).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(`${dir}/t/${files[0]}`, "utf8"))).toMatchObject({
      request: { q: "hi" },
      response: { answer: 42 },
    });

    const replay = runtime("1", dir);
    const live = vi.fn();
    const r = await replay.call({ provider: "t", operation: "op", request: { q: "hi" }, live });
    expect(r).toMatchObject({ value: { answer: 42 }, source: "fixture" });
    expect(live).not.toHaveBeenCalled();
  });

  it("fixture mode never falls through to a live call", async () => {
    const rt = runtime("1");
    const live = vi.fn();
    await expect(rt.call({ provider: "t", operation: "op", request: { q: "new" }, live })).rejects.toBeInstanceOf(
      FixtureMissingError,
    );
    expect(live).not.toHaveBeenCalled();
  });

  it("logs usage for live calls and failures", async () => {
    const rt = runtime();
    await rt.call({
      provider: "t",
      operation: "op",
      request: 1,
      live: async () => ({ value: 1, usage: { model: "m", inputTokens: 5, outputTokens: 7, credits: 1 } }),
    });
    await expect(
      rt.call({ provider: "t", operation: "op", request: 2, live: async () => { throw new Error("boom"); } }),
    ).rejects.toThrow("boom");
    const rows = rt.db.prepare("SELECT model, input_tokens, output_tokens, credits, ok, error FROM usage ORDER BY id").all();
    expect(rows).toEqual([
      { model: "m", input_tokens: 5, output_tokens: 7, credits: 1, ok: 1, error: null },
      { model: null, input_tokens: null, output_tokens: null, credits: null, ok: 0, error: "boom" },
    ]);
  });
});

describe("TavilyClient", () => {
  it("goes through the cache and logs credits", async () => {
    const rt = runtime();
    const search = vi.fn(async () => ({
      query: "q",
      responseTime: 1,
      images: [],
      results: [],
      requestId: "r",
      usage: { credits: 1 },
    }));
    const transport = { search, extract: vi.fn(), crawl: vi.fn() } as unknown as TavilyTransport;
    const t = new TavilyClient(rt, transport);
    await t.search("q", { topic: "news", timeRange: "month" });
    await t.search("q", { timeRange: "month", topic: "news" });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith("q", { includeUsage: true, topic: "news", timeRange: "month" });
    expect(rt.db.prepare("SELECT credits FROM usage WHERE source = 'live'").get()).toEqual({ credits: 1 });
  });

  it("rejects more than 20 URLs for extract", async () => {
    const t = new TavilyClient(runtime(), {} as TavilyTransport);
    await expect(t.extract(Array.from({ length: 21 }, (_, i) => `https://example.com/${i}`))).rejects.toThrow(/20/);
  });
});
