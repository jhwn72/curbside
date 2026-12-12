// "Curbside is watching": what the radars check, from GET /v1/watching (their own query config and
// last-run times). If the endpoint isn't there, nothing is shown rather than a made-up list.
import { useEndpoint } from "@/lib/useEndpoint";

export type WatchingInfo = {
  courts: { court: string; division: string; docket_prefix: string; via: string; last_checked: string | null };
  news: { languages: { language: string; queries: number; outlets: string[] }[]; last_checked: string | null };
  tracking: { sites: number; last_checked: string | null };
  city_sites: { cities: number; domains: number; last_checked: string | null };
  places: number;
};

const LANG = { en: "English", es: "Español", ko: "한국어", vi: "Tiếng Việt" } as Record<string, string>;

function ago(iso: string | null): string | undefined {
  if (!iso) return undefined;
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(min) || min < 0) return undefined;
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (min < 60) return rtf.format(-min, "minute");
  if (min < 48 * 60) return rtf.format(-Math.round(min / 60), "hour");
  return rtf.format(-Math.round(min / 1440), "day");
}

export function Watching() {
  const [res] = useEndpoint<WatchingInfo>("/v1/watching");
  if (res.state !== "ok") return null;
  const w = res.data;
  const rows: { label: string; detail: string; when?: string }[] = [
    { label: "Federal court", detail: `${w.courts.court} ${w.courts.division}, via ${w.courts.via}`, when: ago(w.courts.last_checked) },
    {
      label: "Local news",
      detail: w.news.languages.map((l) => LANG[l.language] ?? l.language).join(" · "),
      when: ago(w.news.last_checked),
    },
    { label: "City sites", detail: `${w.city_sites.cities} Orange County cities`, when: ago(w.city_sites.last_checked) },
    { label: "Legal trackers", detail: `${w.tracking.sites} sites`, when: ago(w.tracking.last_checked) },
  ];
  return (
    <footer className="cs-fade flex flex-col gap-3 border-t border-hairline pt-4" aria-label="What Curbside is watching">
      <p className="flex items-center gap-2 text-small font-semibold text-ink">
        <span className="st-live" aria-hidden="true" />
        Curbside is watching
      </p>
      <ul className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        {rows.map((r) => (
          <li key={r.label} className="flex min-w-0 flex-col text-small leading-snug">
            <span className="font-semibold text-ink-soft">{r.label}</span>
            <span className="text-ink-muted">
              {r.detail}
              {r.when ? ` · checked ${r.when}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </footer>
  );
}
