import { describe, expect, it, vi } from "vitest";
import { openDb } from "../src/db/index.js";
import { Geocoder, normalizeAddress, type GeoFetch } from "../src/lib/geocoder.js";
import { ProviderRuntime } from "../src/lib/provider.js";
import { numberSources, publisherFromUrl, UnknownSourceIndexError } from "../src/lib/sources.js";
import { tempDir } from "./helpers.js";

describe("numberSources", () => {
  const sources = [
    { title: "Page one", url: "https://www.example.com/a", publisher: "example.com", content: "alpha" },
    { title: "Page two", url: "https://example.org/b", publisher: "example.org", content: "beta" },
  ];

  it("numbers blocks from 1 and leaves URLs out of the prompt", () => {
    const n = numberSources(sources);
    expect(n.text).toContain('<source index="1">');
    expect(n.text).toContain('<source index="2">');
    expect(n.text).not.toContain("https://");
  });

  it("maps indexes to citations and dedupes", () => {
    const n = numberSources(sources);
    expect(n.resolve([2, 1, 2])).toEqual([
      { title: "Page two", url: "https://example.org/b", publisher: "example.org" },
      { title: "Page one", url: "https://www.example.com/a", publisher: "example.com" },
    ]);
  });

  it("rejects unknown indexes", () => {
    const n = numberSources(sources);
    expect(() => n.resolve([3])).toThrow(UnknownSourceIndexError);
    expect(() => n.cite(0)).toThrow(UnknownSourceIndexError);
    expect(n.allKnown([1, 2])).toBe(true);
    expect(n.allKnown([1, 1.5])).toBe(false);
  });

  it("derives publisher from host", () => {
    expect(publisherFromUrl("https://www.example.com/x")).toBe("example.com");
  });
});

describe("Geocoder", () => {
  const settings = { provider: "nominatim" as const, nominatimUrl: "https://nominatim.test", userAgent: "Curbside/0.1 (test)", minIntervalMs: 20 };

  function setup(rows: unknown[]) {
    const db = openDb(":memory:");
    const rt = new ProviderRuntime(db, { fixtures: "0", fixturesDir: tempDir(), cacheTtlHours: 24 });
    const fetch = vi.fn<GeoFetch>(async () => ({ ok: true, status: 200, json: async () => rows }));
    return { db, fetch, geo: new Geocoder(db, rt, settings, fetch) };
  }

  it("normalizes addresses", () => {
    expect(normalizeAddress(" 100 Main St., Suite #2 ")).toBe("100 main st suite 2");
  });

  it("caches forever by normalized address and sends only the address", async () => {
    const { fetch, geo } = setup([{ lat: "33.7", lon: "-117.9", display_name: "Somewhere" }]);
    expect(await geo.geocode("100 Main St, Testville")).toEqual({ lat: 33.7, lng: -117.9, display_name: "Somewhere", provider: "nominatim" });
    expect(await geo.geocode("100  main st testville")).toMatchObject({ lat: 33.7 });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(new URL(url).searchParams.get("q")).toBe("100 main st testville");
    expect(init.headers).toEqual({ "User-Agent": "Curbside/0.1 (test)" });
  });

  it("remembers not-found results too", async () => {
    const { fetch, geo } = setup([]);
    expect(await geo.geocode("nowhere at all")).toBeNull();
    expect(await geo.geocode("Nowhere at all")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("spaces Nominatim requests out", async () => {
    const { fetch, geo } = setup([{ lat: "1", lon: "2" }]);
    const times: number[] = [];
    fetch.mockImplementation(async () => {
      times.push(Date.now());
      return { ok: true, status: 200, json: async () => [{ lat: "1", lon: "2" }] };
    });
    await Promise.all([geo.geocode("a st"), geo.geocode("b st"), geo.geocode("c st")]);
    expect(times).toHaveLength(3);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(15);
    expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(15);
  });
});
