// The same records as the map, as a list for keyboard and screen reader users (brief 3.2, 7).
import type { MessageKey } from "@/i18n/en";
import { formatDate, useI18n } from "@/i18n";
import { Button } from "@/components/ui";
import { isRecent, type MapRecord } from "./lawsuits";
import { RecordDetails } from "./RecordDetails";

export function ListView({ records, onShowOnMap }: { records: MapRecord[]; onShowOnMap: (r: MapRecord) => void }) {
  const { t, locale } = useI18n();
  const sorted = [...records].sort((a, b) => (b.filed_date ?? "").localeCompare(a.filed_date ?? ""));
  return (
    <section aria-labelledby="list-caption">
      <h2 id="list-caption" className="sr-only">
        {t("list.caption")}
      </h2>
      <ul className="flex flex-col gap-3 p-1">
        {sorted.map((r, i) => (
          <li key={r.id} className="cs-rise" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
            <article className="cs-tile !rounded-[22px] !p-5">
              <h3 className="text-[20px] leading-snug font-semibold text-ink">{r.business_name}</h3>
              <p className="text-body text-ink-soft">
                {t(`bt.${r.business_type}` as MessageKey)} · {r.city}
                {r.filed_date && (
                  <>
                    {" · "}
                    <span className={isRecent(r) ? "inline-flex items-center gap-1.5 font-semibold text-recent-text" : undefined}>
                      {isRecent(r) && <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-recent ring-2 ring-ink/70" />}
                      {formatDate(r.filed_date, locale)}</span>
                  </>
                )}
              </p>
              {r.location_precision === "city" && <p className="text-small text-ink-muted">{t("p.approx")}</p>}
              <details className="mt-2">
                <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium underline underline-offset-4">
                  {t("list.details")}
                  <span className="sr-only">: {r.business_name}</span>
                </summary>
                <div className="mt-3">
                  <RecordDetails r={r} showTitle={false} />
                </div>
              </details>
              {r.coords && (
                <Button variant="secondary" className="mt-3 min-h-11 px-5" onClick={() => onShowOnMap(r)}>
                  {t("list.showOnMap")}
                  <span className="sr-only">: {r.business_name}</span>
                </Button>
              )}
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}
