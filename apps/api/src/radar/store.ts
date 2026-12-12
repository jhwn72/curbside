// Radar storage. `RadarState` is loaded whole, changed in memory by a run, then saved in one
// transaction. SqliteRadarStore writes the core tables the map and matching read (lawsuits,
// lawsuit_sources, firms, plaintiffs, source_cursors) plus the two radar tables.
import type { LawsuitRecord } from "@curbside/shared";
import { parseJson, type DB } from "../db/index.js";
import type { ContextStat, SourceCursor, SourceId } from "./schema.js";

export type LinkInfo = { status: "live" | "dead" | "unverified"; checked_at: string; http?: number; last_live?: string };
export type RecordMeta = { links?: Record<string, LinkInfo> };

export type RadarState = {
  records: Record<string, LawsuitRecord>;
  meta: Record<string, RecordMeta>;
  cursors: Partial<Record<SourceId, SourceCursor>>;
  context: Record<string, ContextStat>;
  courtlistener_requests: number[];
};

export interface RadarStore {
  load(): Promise<RadarState>;
  save(state: RadarState): Promise<void>;
}

export function emptyState(): RadarState {
  return { records: {}, meta: {}, cursors: {}, context: {}, courtlistener_requests: [] };
}

export class MemoryStore implements RadarStore {
  state = emptyState();
  async load() {
    return structuredClone(this.state);
  }
  async save(s: RadarState) {
    this.state = structuredClone(s);
  }
}

export function getCursor(state: RadarState, source: SourceId): SourceCursor {
  return (state.cursors[source] ??= { source, seen_keys: [] });
}

const MAX_SEEN = 20_000;
export function markSeen(cursor: SourceCursor, key: string): void {
  if (!cursor.seen_keys.includes(key)) cursor.seen_keys.push(key);
  if (cursor.seen_keys.length > MAX_SEEN) cursor.seen_keys.splice(0, cursor.seen_keys.length - MAX_SEEN);
}

export const normalizedName = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9가-힯]+/g, " ").trim();

const THROTTLE_KEY = "radar:courtlistener-throttle";
const CURSOR_PREFIX = "radar:";

type LawsuitRow = Record<string, unknown> & { id: string };

export class SqliteRadarStore implements RadarStore {
  constructor(private db: DB) {}

  async load(): Promise<RadarState> {
    const state = emptyState();
    const rows = this.db.prepare("SELECT * FROM lawsuits").all() as LawsuitRow[];
    const sources = this.db
      .prepare("SELECT lawsuit_id, url, title, publisher, published_at FROM lawsuit_sources ORDER BY added_at, rowid")
      .all() as { lawsuit_id: string; url: string; title: string; publisher: string; published_at: string | null }[];
    const byRecord = new Map<string, LawsuitRecord["sources"]>();
    for (const s of sources) {
      const list = byRecord.get(s.lawsuit_id) ?? [];
      list.push({ title: s.title, url: s.url, publisher: s.publisher, ...(s.published_at ? { published_at: s.published_at } : {}) });
      byRecord.set(s.lawsuit_id, list);
    }
    for (const r of rows) {
      const rec: Record<string, unknown> = {
        id: r.id,
        business_name: r.business_name,
        business_type: r.business_type,
        city: r.city,
        location_precision: r.location_precision,
        issues: parseJson(r.issues, []),
        issues_quoted: parseJson(r.issues_quoted, []),
        laws_cited: parseJson(r.laws_cited, []),
        sources: byRecord.get(r.id) ?? [],
        confidence: r.confidence,
        first_seen: r.first_seen,
        last_seen: r.last_seen,
      };
      for (const k of ["address", "zip", "lat", "lng", "filed_date", "court", "case_number", "plaintiff", "plaintiff_firm"]) {
        if (r[k] !== null && r[k] !== undefined) rec[k] = r[k];
      }
      const outcome = parseJson(r.outcome, null);
      if (outcome) rec.outcome = outcome;
      state.records[r.id] = rec as LawsuitRecord;
    }
    for (const l of this.db.prepare("SELECT * FROM radar_link_checks").all() as any[]) {
      const m = (state.meta[l.lawsuit_id] ??= { links: {} });
      m.links![l.url] = { status: l.status, checked_at: l.checked_at, ...(l.http ? { http: l.http } : {}), ...(l.last_live ? { last_live: l.last_live } : {}) };
    }
    for (const c of this.db.prepare("SELECT source, last_seen, cursor FROM source_cursors WHERE source LIKE 'radar:%'").all() as any[]) {
      if (c.source === THROTTLE_KEY) {
        state.courtlistener_requests = parseJson(c.cursor, []);
        continue;
      }
      const id = c.source.slice(CURSOR_PREFIX.length) as SourceId;
      state.cursors[id] = { source: id, ...(c.last_seen ? { last_seen: c.last_seen } : {}), seen_keys: [], ...parseJson(c.cursor, {}) };
    }
    for (const s of this.db.prepare("SELECT * FROM radar_context_stats").all() as any[]) {
      state.context[s.id] = {
        id: s.id, kind: s.kind, period: s.period, label: s.label, count: s.count,
        ...(s.rank !== null ? { rank: s.rank } : {}), ...(s.percent !== null ? { percent: s.percent } : {}),
        source: { title: s.source_title, url: s.source_url, publisher: s.publisher }, fetched_at: s.fetched_at,
      };
    }
    return state;
  }

  async save(state: RadarState): Promise<void> {
    const db = this.db;
    const now = new Date().toISOString();
    const upsertParty = (table: "firms" | "plaintiffs", name: string | undefined, first: string, last: string): string | null => {
      if (!name) return null;
      const norm = normalizedName(name);
      if (!norm) return null;
      const id = `${table === "firms" ? "fm" : "pl"}_${Buffer.from(norm).toString("base64url").slice(0, 40)}`;
      db.prepare(
        `INSERT INTO ${table} (id, name, normalized_name, first_seen, last_seen) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(normalized_name) DO UPDATE SET first_seen = min(first_seen, excluded.first_seen), last_seen = max(last_seen, excluded.last_seen)`,
      ).run(id, name, norm, first, last);
      return (db.prepare(`SELECT id FROM ${table} WHERE normalized_name = ?`).get(norm) as { id: string }).id;
    };
    const upsertLawsuit = db.prepare(`
      INSERT INTO lawsuits (id, business_name, business_type, address, city, zip, lat, lng, location_precision, filed_date,
        court, case_number, plaintiff, plaintiff_firm, firm_id, plaintiff_id, issues, issues_quoted, laws_cited, outcome,
        confidence, first_seen, last_seen)
      VALUES (@id, @business_name, @business_type, @address, @city, @zip, @lat, @lng, @location_precision, @filed_date,
        @court, @case_number, @plaintiff, @plaintiff_firm, @firm_id, @plaintiff_id, @issues, @issues_quoted, @laws_cited, @outcome,
        @confidence, @first_seen, @last_seen)
      ON CONFLICT(id) DO UPDATE SET business_name = excluded.business_name, business_type = excluded.business_type,
        address = excluded.address, city = excluded.city, zip = excluded.zip, lat = excluded.lat, lng = excluded.lng,
        location_precision = excluded.location_precision, filed_date = excluded.filed_date, court = excluded.court,
        case_number = excluded.case_number, plaintiff = excluded.plaintiff, plaintiff_firm = excluded.plaintiff_firm,
        firm_id = excluded.firm_id, plaintiff_id = excluded.plaintiff_id, issues = excluded.issues,
        issues_quoted = excluded.issues_quoted, laws_cited = excluded.laws_cited, outcome = excluded.outcome,
        confidence = excluded.confidence, last_seen = excluded.last_seen`);
    const insertSource = db.prepare(`
      INSERT INTO lawsuit_sources (lawsuit_id, url, title, publisher, published_at, link_status, checked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(lawsuit_id, url) DO UPDATE SET title = excluded.title, publisher = excluded.publisher,
        published_at = excluded.published_at, link_status = excluded.link_status, checked_at = excluded.checked_at`);
    const upsertLink = db.prepare(`
      INSERT INTO radar_link_checks (lawsuit_id, url, status, http, checked_at, last_live) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(lawsuit_id, url) DO UPDATE SET status = excluded.status, http = excluded.http,
        checked_at = excluded.checked_at, last_live = excluded.last_live`);

    db.transaction(() => {
      const ids = Object.keys(state.records);
      // Records dropped by the link checker (or merged away) leave the table.
      const existing = (db.prepare("SELECT id FROM lawsuits").all() as { id: string }[]).map((r) => r.id);
      const keep = new Set(ids);
      for (const id of existing) if (!keep.has(id)) db.prepare("DELETE FROM lawsuits WHERE id = ?").run(id);

      for (const r of Object.values(state.records)) {
        upsertLawsuit.run({
          id: r.id, business_name: r.business_name, business_type: r.business_type, address: r.address ?? null,
          city: r.city, zip: r.zip ?? null, lat: r.lat ?? null, lng: r.lng ?? null, location_precision: r.location_precision,
          filed_date: r.filed_date ?? null, court: r.court ?? null, case_number: r.case_number ?? null,
          plaintiff: r.plaintiff ?? null, plaintiff_firm: r.plaintiff_firm ?? null,
          firm_id: upsertParty("firms", r.plaintiff_firm, r.first_seen, r.last_seen),
          plaintiff_id: upsertParty("plaintiffs", r.plaintiff, r.first_seen, r.last_seen),
          issues: JSON.stringify(r.issues), issues_quoted: JSON.stringify(r.issues_quoted), laws_cited: JSON.stringify(r.laws_cited),
          outcome: r.outcome ? JSON.stringify(r.outcome) : null, confidence: r.confidence, first_seen: r.first_seen, last_seen: r.last_seen,
        });
        const links = state.meta[r.id]?.links ?? {};
        const urls = new Set(r.sources.map((s) => s.url));
        for (const old of db.prepare("SELECT url FROM lawsuit_sources WHERE lawsuit_id = ?").all(r.id) as { url: string }[]) {
          if (!urls.has(old.url)) db.prepare("DELETE FROM lawsuit_sources WHERE lawsuit_id = ? AND url = ?").run(r.id, old.url);
        }
        for (const s of r.sources) {
          const l = links[s.url];
          const status = !l ? "unchecked" : l.status === "live" ? "ok" : l.status === "dead" ? "dead" : "unchecked";
          insertSource.run(r.id, s.url, s.title, s.publisher, s.published_at ?? null, status, l?.checked_at ?? null);
          if (l) upsertLink.run(r.id, s.url, l.status, l.http ?? null, l.checked_at, l.last_live ?? null);
        }
      }

      const putCursor = db.prepare(`
        INSERT INTO source_cursors (source, last_seen, cursor, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(source) DO UPDATE SET last_seen = excluded.last_seen, cursor = excluded.cursor, updated_at = excluded.updated_at`);
      for (const c of Object.values(state.cursors)) {
        if (!c) continue;
        const { source, last_seen, ...rest } = c;
        putCursor.run(`${CURSOR_PREFIX}${source}`, last_seen ?? null, JSON.stringify(rest), now);
      }
      putCursor.run(THROTTLE_KEY, null, JSON.stringify(state.courtlistener_requests), now);

      const putStat = db.prepare(`
        INSERT INTO radar_context_stats (id, kind, period, label, rank, count, percent, source_url, source_title, publisher, fetched_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET count = excluded.count, percent = excluded.percent, label = excluded.label, fetched_at = excluded.fetched_at`);
      for (const s of Object.values(state.context)) {
        putStat.run(s.id, s.kind, s.period, s.label, s.rank ?? null, s.count, s.percent ?? null, s.source.url, s.source.title, s.source.publisher, s.fetched_at);
      }
    })();
  }
}
