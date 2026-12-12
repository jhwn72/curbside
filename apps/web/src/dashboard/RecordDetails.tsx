// One lawsuit record, laid out per brief 3.2: business name, type, city, date filed, court and
// case number, plaintiff, plaintiff's firm, issues as plain chips, source links, outcome.
// Used in the map popup and in the list view, so both show the same facts.
import type { MessageKey } from "@/i18n/en";
import { formatDate, useI18n } from "@/i18n";
import { Chip } from "@/components/ui";
import { isRecent, type MapRecord } from "./lawsuits";

export function RecordDetails({ r, headingLevel = 3, showTitle = true }: { r: MapRecord; headingLevel?: 2 | 3 | 4; showTitle?: boolean }) {
  const { t, locale } = useI18n();
  const H = `h${headingLevel}` as "h2" | "h3" | "h4";
  const unknown = <span className="text-ink-muted italic">{t("p.unknown")}</span>;
  const filed = formatDate(r.filed_date, locale);
  const outcomeSource = r.outcome ? r.sources?.[r.outcome.source_index] : undefined;

  return (
    <div className="flex flex-col gap-3 text-body">
      {showTitle && (
        <div>
          <H className="pr-10 text-[22px] leading-snug font-semibold text-ink">{r.business_name}</H>
          <p className="text-ink-soft">
            {t(`bt.${r.business_type}` as MessageKey)} · {r.city}
          </p>
        </div>
      )}
      {r.location_precision === "city" && (
        <p className="rounded-sheet border border-dashed border-line px-3 py-2 text-[15px] text-ink-soft">{t("p.approx")}</p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-ink-muted">{t("p.filed")}</dt>
        <dd>
          {filed ? (
            <span className={isRecent(r) ? "font-semibold text-recent-text" : undefined}>{filed}</span>
          ) : (
            unknown
          )}
        </dd>
        <dt className="text-ink-muted">{t("p.court")}</dt>
        <dd>{r.court ?? unknown}</dd>
        <dt className="text-ink-muted">{t("p.case")}</dt>
        <dd className="break-words">{r.case_number ?? unknown}</dd>
        <dt className="text-ink-muted">{t("p.plaintiff")}</dt>
        <dd>{r.plaintiff ?? unknown}</dd>
        <dt className="text-ink-muted">{t("p.firm")}</dt>
        <dd>{r.plaintiff_firm ?? unknown}</dd>
        <dt className="text-ink-muted">{t("p.outcome")}</dt>
        <dd>
          {r.outcome ? (
            <>
              {t(`outcome.${r.outcome.status}` as MessageKey)}
              {r.outcome.amount ? ` · ${r.outcome.amount}` : ""}
              {outcomeSource && (
                <>
                  {" · "}
                  <a href={outcomeSource.url} target="_blank" rel="noreferrer">
                    {outcomeSource.publisher}
                  </a>
                </>
              )}
            </>
          ) : (
            <span className="text-ink-muted">{t("p.outcomeNone")}</span>
          )}
        </dd>
      </dl>
      {r.issues?.length > 0 && (
        <div>
          <p className="mb-1.5 text-ink-muted">{t("p.issues")}</p>
          <ul className="flex flex-wrap gap-2">
            {r.issues.map((i) => (
              <li key={i}>
                <Chip>{t(`is.${i}` as MessageKey)}</Chip>
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.sources?.length > 0 && (
        <div>
          <p className="mb-1 text-ink-muted">{t("p.sources")}</p>
          <ul className="flex flex-col gap-1">
            {r.sources.map((s, i) => (
              <li key={s.url + i}>
                <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">
                  {s.publisher || s.title}
                  <span className="sr-only"> ({s.title})</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
