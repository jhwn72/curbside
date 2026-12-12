// Client for POST /v1/onboard/extract (brief 6.3): streamed BusinessProfile partials,
// then { profile, missing_fields, followup_question? }.
//
// Wire format accepted (NDJSON or SSE `data:` lines), one JSON object per message:
//   { "type": "partial", "profile": { ...partial BusinessProfile } }
//   { "type": "final", "profile": {...}, "missing_fields": [...], "followup_question": "..." }
//   { "type": "error", "message": "..." }
// For robustness a message without `type` is treated as final if it has `missing_fields`,
// otherwise as a partial profile (either under `profile`/`partial` or bare).

import type { BusinessProfile } from "@curbside/shared";
import { postStream, readJsonStream, sendJson, type ApiResult } from "@/lib/api";

export type PartialProfile = Partial<Omit<BusinessProfile, "facility" | "online">> & {
  facility?: Partial<BusinessProfile["facility"]>;
  online?: Partial<BusinessProfile["online"]>;
};

export type ExtractFinal = {
  profile: BusinessProfile;
  missing_fields: string[];
  followup_question?: string;
  /** The owner gave a name and city but no street address or website: offer the "Is this you?" lookup. */
  lookup_available?: boolean;
  /** Signed session for the saved profile; startSession() turns it into the cookie. */
  session_token?: string;
};

export type ExtractEvent =
  | { kind: "start" }
  | { kind: "partial"; profile: PartialProfile }
  | { kind: "final"; result: ExtractFinal }
  | { kind: "error"; message?: string };

export function toEvent(msg: unknown): ExtractEvent | undefined {
  if (!msg || typeof msg !== "object") return undefined;
  const m = msg as Record<string, unknown>;
  // The server opened the stream and Claude is reading (used for the honest status steps).
  if (m.type === "start") return { kind: "start" };
  if (m.type === "error") return { kind: "error", message: typeof m.message === "string" ? m.message : undefined };
  if (m.type === "final" || (m.type === undefined && Array.isArray(m.missing_fields))) {
    return {
      kind: "final",
      result: {
        profile: m.profile as BusinessProfile,
        missing_fields: (m.missing_fields as string[]) ?? [],
        followup_question: typeof m.followup_question === "string" ? m.followup_question : undefined,
        lookup_available: m.lookup_available === true,
        session_token: typeof m.session_token === "string" ? m.session_token : undefined,
      },
    };
  }
  const p = (m.profile ?? m.partial ?? (m.type === undefined ? m : undefined)) as PartialProfile | undefined;
  return p && typeof p === "object" ? { kind: "partial", profile: p } : undefined;
}

export async function startExtract(
  text: string,
  language: string | undefined,
  signal: AbortSignal,
): Promise<ApiResult<AsyncGenerator<ExtractEvent>>> {
  const res = await postStream("/v1/onboard/extract", { text, language }, signal);
  if (res.state !== "ok") return res;
  return { state: "ok", data: events(readJsonStream(res.data.body!)) };
}

async function* events(src: AsyncGenerator<unknown>): AsyncGenerator<ExtractEvent> {
  for await (const msg of src) {
    const ev = toEvent(msg);
    if (ev) yield ev;
  }
}

// ---------- Dev-only replay of a recorded stream ----------
// Recordings are real responses from the API, saved with:
//   curl -sN -X POST localhost:8787/v1/onboard/extract -H 'content-type: application/json' \
//     -d @ramble.json > apps/web/dev-recordings/<name>.ndjson
// Nothing is recorded or shipped by default, so the toggle stays hidden until one exists.
// The glob only runs in dev builds; production bundles never include recordings.

const recordings: Record<string, () => Promise<string>> = import.meta.env.DEV
  ? (import.meta.glob("../../dev-recordings/*.ndjson", { query: "?raw", import: "default" }) as Record<
      string,
      () => Promise<string>
    >)
  : {};

export const recordingNames = Object.keys(recordings).map((p) => p.split("/").pop()!.replace(/\.ndjson$/, ""));

export async function* replayRecording(name: string, signal: AbortSignal): AsyncGenerator<ExtractEvent> {
  const key = Object.keys(recordings).find((p) => p.endsWith(`/${name}.ndjson`));
  if (!key) return;
  const raw = await recordings[key]();
  const stream = new Response(raw).body!;
  for await (const msg of readJsonStream(stream)) {
    if (signal.aborted) return;
    await new Promise((r) => setTimeout(r, 220));
    const ev = toEvent(msg);
    if (ev) yield ev;
  }
}

/** Deep-merge a partial into the current partial profile (objects merge, everything else replaces). */
export function mergePartial(base: PartialProfile, next: PartialProfile): PartialProfile {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(next)) {
    const prev = out[k];
    out[k] =
      v && typeof v === "object" && !Array.isArray(v) && prev && typeof prev === "object" && !Array.isArray(prev)
        ? mergePartial(prev as PartialProfile, v as PartialProfile)
        : v;
  }
  return out as PartialProfile;
}

/**
 * The extract stream never sets a cookie (a failed run must not sign a returning owner out).
 * After a final event, POST /v1/auth/session sets it for the new profile. One retry; true when set.
 */
export async function startSession(token: string): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    const res = await sendJson("/v1/auth/session", "POST", { session_token: token });
    if (res.state === "ok") return true;
  }
  return false;
}
