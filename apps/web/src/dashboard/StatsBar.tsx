// Header stats (brief 3.2) from GET /v1/stats: "N accessibility suits in Orange County in the last
// 12 months · M against [restaurants] · K within 5 miles of you". Counted by the API from the
// database. Each figure is a button that applies the same filter to the map (the stat's `filter`).
// Look: Clear Day figures (44/300) whose digits roll in on Liquid Glass GlassCounter drums.
import { useEffect, useState } from "react";
import type { BusinessType } from "@curbside/shared";
import { useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { GlassCounter } from "@/components/liquid-glass";
import type { Loadable } from "@/lib/useEndpoint";
import type { MapFilter, Stats } from "./feed";

const MARK = "⁣";

/** The sentence with its number taken out, so the number can be the figure and the rest its label. */
const labelOf = (sentence: string) => sentence.split(MARK).map((s) => s.trim()).filter(Boolean).join(" ");

function Figure({ value, sentence, label, onClick }: { value: number; sentence: string; label: string; onClick: () => void }) {
  const { locale } = useI18n();
  // Start from 0 so the drums roll to the real count once (GlassCounter rests on its first value).
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(value));
    return () => cancelAnimationFrame(id);
  }, [value]);
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onClick}
        title={sentence}
        className="cs-gel flex min-h-11 w-full flex-col items-start gap-1 rounded-[18px] px-2 py-2 text-left hover:bg-pill sm:px-3"
      >
        {/* The drums are drawn for the eye; screen readers get the plain number. */}
        <span className="sr-only">{new Intl.NumberFormat(locale).format(value)} </span>
        <span aria-hidden="true">
          <GlassCounter value={shown} locales={locale} className="text-[36px] leading-none sm:text-figure font-light tracking-tight text-ink tabular-nums" />
        </span>
        <span className="text-small leading-snug text-ink-soft">{label}</span>
      </button>
    </li>
  );
}

export function StatsBar({ res, onPick }: { res: Loadable<Stats>; onPick: (f: MapFilter, days: number) => void }) {
  const { t, locale } = useI18n();
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);

  if (res.state === "loading") {
    return (
      <div className="grid grid-cols-3 gap-3" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className="flex flex-col gap-2 px-3 py-2">
            <span className="cs-skeleton h-10 w-16 rounded-[12px]" />
            <span className="cs-skeleton h-4 w-full rounded-full" />
          </span>
        ))}
      </div>
    );
  }
  if (res.state === "skipped" || (res.state === "error" && res.status === 401)) {
    return <p className="text-body text-ink-muted">{t("panel.needsProfile")}</p>;
  }
  if (res.state !== "ok") return <p className="text-body text-ink-muted">{t("stats.unavailable")}</p>;
  const s = res.data;
  const days = s.window.days;
  const sameType = s.same_type;
  const typeName = sameType ? t(`bt.${sameType.business_type as BusinessType}` as MessageKey).toLowerCase() : "";
  return (
    <ul aria-label={t("stats.label")} className="cs-fade -mx-2 grid grid-cols-3 gap-1">
      <Figure
        value={s.oc_last_12_months.count}
        sentence={t("stats.total", { n: n(s.oc_last_12_months.count) })}
        label={labelOf(t("stats.total", { n: MARK }))}
        onClick={() => onPick(s.oc_last_12_months.filter, days)}
      />
      {sameType && (
        <Figure
          value={sameType.count}
          sentence={t("stats.type", { n: n(sameType.count), type: typeName })}
          label={labelOf(t("stats.type", { n: MARK, type: typeName }))}
          onClick={() => onPick(sameType.filter, days)}
        />
      )}
      {s.within_radius && (
        <Figure
          value={s.within_radius.count}
          sentence={t("stats.near", { n: n(s.within_radius.count), miles: n(s.within_radius.miles) })}
          label={labelOf(t("stats.near", { n: MARK, miles: n(s.within_radius.miles) }))}
          onClick={() => onPick(s.within_radius!.filter, days)}
        />
      )}
    </ul>
  );
}
