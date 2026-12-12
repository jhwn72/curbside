// Radar storage. The brief's SQLite tables (lawsuits, lawsuit_sources, firms, plaintiffs,
// source_cursors) are being created by api-foundation in src/lib. Until then the radar persists to
// a JSON file behind this interface; swapping in a SQLite-backed RadarStore changes nothing else.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { LawsuitRecord } from "@curbside/shared";
import type { ContextStat, SourceCursor, SourceId } from "./schema";

export type RecordMeta = {
  docket_id?: number;
  /** Per-URL result of the last link check. */
  links?: Record<string, { status: "live" | "dead" | "unverified"; checked_at: string; http?: number; last_live?: string }>;
};

export type RadarState = {
  version: 1;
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
  return { version: 1, records: {}, meta: {}, cursors: {}, context: {}, courtlistener_requests: [] };
}

export class JsonFileStore implements RadarStore {
  constructor(private path: string) {}
  async load(): Promise<RadarState> {
    try {
      return { ...emptyState(), ...JSON.parse(readFileSync(this.path, "utf8")) };
    } catch (e: any) {
      if (e?.code === "ENOENT") return emptyState();
      throw e;
    }
  }
  async save(state: RadarState): Promise<void> {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 1));
    renameSync(tmp, this.path);
  }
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
