// Thin client for the Curbside API (apps/api). In dev, Vite proxies /v1 to it.
// Every call reports one of: ok, not_built (404: endpoint doesn't exist yet),
// api_down (nothing answered), or error. The UI shows each one honestly.

export type ApiResult<T> =
  | { state: "ok"; data: T }
  | { state: "not_built" }
  | { state: "api_down" }
  | { state: "error"; status: number; message?: string };

const PROXY_DOWN = new Set([500, 502, 503, 504]);

/** Vite's proxy answers 500/502/504 with an empty or HTML body when the API isn't listening. */
async function isProxyFailure(res: Response): Promise<boolean> {
  if (!PROXY_DOWN.has(res.status)) return false;
  const type = res.headers.get("content-type") ?? "";
  return !type.includes("application/json");
}

export async function getJson<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, { headers: { accept: "application/json" }, ...init });
  } catch {
    return { state: "api_down" };
  }
  if (res.status === 404) return { state: "not_built" };
  if (await isProxyFailure(res)) return { state: "api_down" };
  if (!res.ok) return { state: "error", status: res.status, message: await safeMessage(res) };
  if (res.status === 204) return { state: "ok", data: undefined as T };
  try {
    return { state: "ok", data: (await res.json()) as T };
  } catch {
    return { state: "error", status: res.status, message: "Response was not JSON" };
  }
}

async function safeMessage(res: Response): Promise<string | undefined> {
  try {
    const body = await res.json();
    return typeof body?.error === "string" ? body.error : typeof body?.message === "string" ? body.message : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads a streamed response line by line. Accepts both NDJSON (one JSON object per line)
 * and SSE (`data: {...}` lines), so it keeps working whichever the API settles on.
 */
export async function* readJsonStream(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const parsed = parseLine(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
      if (parsed !== undefined) yield parsed;
    }
    if (done) break;
  }
  const last = parseLine(buffer);
  if (last !== undefined) yield last;
}

function parseLine(raw: string): unknown {
  let line = raw.trim();
  if (!line || line.startsWith(":") || line.startsWith("event:") || line.startsWith("id:")) return undefined;
  if (line.startsWith("data:")) line = line.slice(5).trim();
  if (line === "[DONE]") return undefined;
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/** POST that returns the raw response for streaming, with the same honest failure states. */
export async function postStream(path: string, body: unknown, signal?: AbortSignal): Promise<ApiResult<Response>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/x-ndjson, text/event-stream, application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    return { state: "api_down" };
  }
  if (res.status === 404) return { state: "not_built" };
  if (await isProxyFailure(res)) return { state: "api_down" };
  if (!res.ok || !res.body) return { state: "error", status: res.status, message: await safeMessage(res) };
  return { state: "ok", data: res };
}

/** JSON request with a body (POST, PATCH), with the same honest failure states. */
export function sendJson<T>(path: string, method: "POST" | "PATCH", body: unknown): Promise<ApiResult<T>> {
  return getJson<T>(path, {
    method,
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
}
