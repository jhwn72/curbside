// Header stats (brief 3.2) from GET /v1/stats. Each number is a button that filters the map.
// Assumed response shape (to confirm with the API): { total_12mo, same_type_12mo?, within_5mi? }.
import { useEffect, useState } from "react";
import type { BusinessType } from "@curbside/shared";
import { getJson, type ApiResult } from "@/lib/api";
import { useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";

type Stats = { total_12mo?: number; same_type_12mo?: number; within_5mi?: number };

export function StatsBar({
  businessType,
  onPick,
}: {
  businessType?: BusinessType;
  onPick: (which: "all" | "type" | "near") => void;
}) {
  const { t, locale } = useI18n();
  const [res, setRes] = useState<ApiResult<Stats> | null>(null);
  useEffect(() => {
    getJson<Stats>(`/v1/stats${businessType ? `?type=${businessType}` : ""}`).then(setRes);
  }, [businessType]);
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);

  if (!res || res.state !== "ok" || typeof res.data.total_12mo !== "number") {
    return <p className="text-[15px] text-ink-muted">{res ? t("stats.unavailable") : " "}</p>;
  }
  const s = res.data;
  const btn = "inline-flex min-h-11 items-center rounded-full px-3 text-left underline-offset-4 hover:bg-fill-subtle hover:underline";
  return (
    <ul aria-label={t("stats.label")} className="cs-fade flex flex-wrap items-center gap-x-1 text-body text-ink">
      <li>
        <button type="button" className={btn} onClick={() => onPick("all")}>
          {t("stats.total", { n: n(s.total_12mo!) })}
        </button>
      </li>
      {typeof s.same_type_12mo === "number" && businessType && (
        <li>
          <span aria-hidden="true">·</span>
          <button type="button" className={btn} onClick={() => onPick("type")}>
            {t("stats.type", { n: n(s.same_type_12mo), type: t(`bt.${businessType}` as MessageKey).toLowerCase() })}
          </button>
        </li>
      )}
      {typeof s.within_5mi === "number" && (
        <li>
          <span aria-hidden="true">·</span>
          <button type="button" className={btn} onClick={() => onPick("near")}>
            {t("stats.near", { n: n(s.within_5mi) })}
          </button>
        </li>
      )}
    </ul>
  );
}
