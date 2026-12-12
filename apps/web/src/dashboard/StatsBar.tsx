// Header stats (brief 3.2) from GET /v1/stats: "N accessibility suits in Orange County in the last
// 12 months · M against [restaurants] · K within 5 miles of you". Counted by the API from the
// database. Each number is a button that applies the same filter to the map (the stat's `filter`).
import type { BusinessType } from "@curbside/shared";
import { useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import type { Loadable } from "@/lib/useEndpoint";
import type { MapFilter, Stats } from "./feed";

export function StatsBar({ res, onPick }: { res: Loadable<Stats>; onPick: (f: MapFilter, days: number) => void }) {
  const { t, locale } = useI18n();
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);

  if (res.state === "loading") return <p className="text-[15px] text-ink-muted"> </p>;
  if (res.state === "skipped" || (res.state === "error" && res.status === 401)) {
    return <p className="text-[15px] text-ink-muted">{t("panel.needsProfile")}</p>;
  }
  if (res.state !== "ok") return <p className="text-[15px] text-ink-muted">{t("stats.unavailable")}</p>;
  const s = res.data;
  const days = s.window.days;
  const btn = "inline-flex min-h-11 items-center rounded-full px-3 text-left underline-offset-4 hover:bg-fill-subtle hover:underline";
  const sameType = s.same_type;
  return (
    <ul aria-label={t("stats.label")} className="cs-fade flex flex-wrap items-center gap-x-1 text-body text-ink">
      <li>
        <button type="button" className={btn} onClick={() => onPick(s.oc_last_12_months.filter, days)}>
          {t("stats.total", { n: n(s.oc_last_12_months.count) })}
        </button>
      </li>
      {sameType && (
        <li>
          <span aria-hidden="true">·</span>
          <button type="button" className={btn} onClick={() => onPick(sameType.filter, days)}>
            {t("stats.type", { n: n(sameType.count), type: t(`bt.${sameType.business_type as BusinessType}` as MessageKey).toLowerCase() })}
          </button>
        </li>
      )}
      {s.within_radius && (
        <li>
          <span aria-hidden="true">·</span>
          <button type="button" className={btn} onClick={() => onPick(s.within_radius!.filter, days)}>
            {t("stats.near", { n: n(s.within_radius.count), miles: n(s.within_radius.miles) })}
          </button>
        </li>
      )}
    </ul>
  );
}
