// Geocoder with a forever cache (brief 6.1, 6.4).
// - Only the business address is sent: never an owner's name or email.
// - Results (including "not found") are kept in geocode_cache forever, keyed by
//   normalized address, so each address hits the provider at most once.
// - Default provider: Nominatim (OpenStreetMap), at most 1 request per second
//   with a generic app user agent, per its usage policy. Set GEOCODER=geocodio
//   with GEOCODIO_API_KEY for a keyed provider whose terms allow storing results.
// - Live lookups also go through ProviderRuntime, so usage is logged and
//   fixture mode replays them.
import type { DB } from "../db/index.js";
import { MissingKeyError, type ProviderRuntime } from "./provider.js";

export type GeocodeResult = {
  lat: number;
  lng: number;
  display_name?: string;
  provider: string;
};

export type GeocoderSettings = {
  provider: "nominatim" | "geocodio";
  nominatimUrl: string;
  userAgent: string;
  geocodioKey?: string;
  /** Minimum ms between live Nominatim requests. */
  minIntervalMs?: number;
};

export type GeoFetch = (url: string, init: { headers: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/** Lowercase, collapse whitespace and punctuation, so "9200 Bolsa Ave." == "9200  bolsa ave". */
export function normalizeAddress(address: string): string {
  return address
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[.,#;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export class Geocoder {
  private queue: Promise<unknown> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly db: DB,
    private readonly runtime: ProviderRuntime,
    private readonly settings: GeocoderSettings,
    private readonly fetchImpl: GeoFetch = fetch as unknown as GeoFetch,
  ) {}

  /** Returns coordinates, or null if the provider found nothing. Throws on provider errors. */
  async geocode(address: string): Promise<GeocodeResult | null> {
    const key = normalizeAddress(address);
    if (!key) return null;

    const cached = this.db
      .prepare("SELECT lat, lng, display_name, provider FROM geocode_cache WHERE normalized_address = ?")
      .get(key) as { lat: number | null; lng: number | null; display_name: string | null; provider: string } | undefined;
    const call = { provider: "geocoder", operation: this.settings.provider, request: { address: key } };
    if (cached) {
      const hit: GeocodeResult | null =
        cached.lat === null || cached.lng === null
          ? null
          : { lat: cached.lat, lng: cached.lng, display_name: cached.display_name ?? undefined, provider: cached.provider };
      // A geocode_cache hit never reaches the runtime, so record mode saves the fixture here
      // (otherwise addresses geocoded before a recording run would be missing offline).
      this.runtime.saveFixture(call, hit);
      return hit;
    }

    const { value } = await this.runtime.call<GeocodeResult | null>({
      ...call,
      ttlHours: 0, // geocode_cache is the cache
      live: async () => ({ value: await this.lookup(key) }),
    });

    this.db
      .prepare(
        `INSERT OR REPLACE INTO geocode_cache (normalized_address, query, lat, lng, display_name, provider)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(key, address, value?.lat ?? null, value?.lng ?? null, value?.display_name ?? null, this.settings.provider);
    return value;
  }

  private lookup(address: string): Promise<GeocodeResult | null> {
    return this.settings.provider === "geocodio" ? this.geocodio(address) : this.serialized(() => this.nominatim(address));
  }

  /** One Nominatim request at a time, spaced by minIntervalMs. */
  private serialized<T>(fn: () => Promise<T>): Promise<T> {
    const run = async () => {
      const wait = this.lastRequestAt + (this.settings.minIntervalMs ?? 1100) - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try {
        return await fn();
      } finally {
        this.lastRequestAt = Date.now();
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async nominatim(address: string): Promise<GeocodeResult | null> {
    const url = new URL("/search", this.settings.nominatimUrl);
    url.searchParams.set("q", address);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("countrycodes", "us");
    const res = await this.fetchImpl(url.toString(), { headers: { "User-Agent": this.settings.userAgent } });
    if (!res.ok) throw new Error(`Nominatim returned HTTP ${res.status}`);
    const rows = (await res.json()) as { lat: string; lon: string; display_name?: string }[];
    const hit = rows[0];
    if (!hit) return null;
    return { lat: Number(hit.lat), lng: Number(hit.lon), display_name: hit.display_name, provider: "nominatim" };
  }

  private async geocodio(address: string): Promise<GeocodeResult | null> {
    if (!this.settings.geocodioKey) throw new MissingKeyError("GEOCODIO_API_KEY");
    const url = new URL("https://api.geocod.io/v1.7/geocode");
    url.searchParams.set("q", address);
    url.searchParams.set("limit", "1");
    const res = await this.fetchImpl(url.toString(), {
      headers: { Authorization: `Bearer ${this.settings.geocodioKey}` },
    });
    if (!res.ok) throw new Error(`Geocodio returned HTTP ${res.status}`);
    const body = (await res.json()) as {
      results?: { location: { lat: number; lng: number }; formatted_address?: string }[];
    };
    const hit = body.results?.[0];
    if (!hit) return null;
    return { lat: hit.location.lat, lng: hit.location.lng, display_name: hit.formatted_address, provider: "geocodio" };
  }
}
