// GET /v1/watching: what Curbside watches, read from the radars' own query config and the
// source_cursors table, so the "Curbside is watching" footer never states a source we don't check.
// Read-only and free (no provider calls). Public: it holds no owner data.
import { Hono } from "hono";
import { defineModule, type AppEnv } from "../modules.js";
import { OC_CITIES as OC_PLACES } from "../radar/oc.js";
import { newsQueries, TRACKING_DOMAINS } from "../radar/sources.js";
import { OC_CITIES as CITY_SITES } from "../rules/sources.js";

type Lang = "en" | "es" | "ko" | "vi";

/** The language a news query is written in, from its own text. */
export function queryLanguage(q: string): Lang {
  if (/[가-힯]/.test(q)) return "ko";
  if (/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(q)) return "vi";
  if (/\b(demanda|discapacidad|negocio)\b/i.test(q)) return "es";
  return "en";
}

export function newsByLanguage() {
  const ctx = { from: "", to: "", cursor: {}, log: () => {} } as unknown as Parameters<typeof newsQueries>[0];
  const out = new Map<Lang, { queries: number; outlets: Set<string> }>();
  for (const { q, opts } of newsQueries(ctx)) {
    const lang = queryLanguage(q);
    const e = out.get(lang) ?? { queries: 0, outlets: new Set<string>() };
    e.queries += 1;
    for (const d of (opts as { includeDomains?: string[] }).includeDomains ?? []) e.outlets.add(d);
    out.set(lang, e);
  }
  return [...out].map(([language, e]) => ({ language, queries: e.queries, outlets: [...e.outlets] }));
}

const router = new Hono<AppEnv>().get("/v1/watching", (c) => {
  const { db } = c.get("ctx");
  const rows = db.prepare("SELECT source, updated_at FROM source_cursors").all() as { source: string; updated_at: string }[];
  const last = (prefix: string) =>
    rows.filter((r) => r.source.startsWith(prefix) && !r.source.endsWith("-throttle")).map((r) => r.updated_at).sort().at(-1) ?? null;
  return c.json({
    courts: {
      court: "C.D. Cal.",
      division: "Southern Division (Santa Ana)",
      docket_prefix: "8:",
      via: "CourtListener",
      last_checked: last("radar:courtlistener"),
    },
    news: { languages: newsByLanguage(), last_checked: last("radar:tavily_news") },
    tracking: { sites: TRACKING_DOMAINS.length, last_checked: last("radar:tavily_tracking") },
    city_sites: {
      cities: Object.keys(CITY_SITES).length,
      domains: Object.values(CITY_SITES).flat().length,
      last_checked: last("rules:"),
    },
    places: OC_PLACES.length,
  });
});

export default defineModule({ name: "watching", router });
