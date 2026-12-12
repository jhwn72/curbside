// One lawsuit record, laid out per brief 3.2: business name, type, city, date filed, court and
// case number, plaintiff, plaintiff's firm, issues as plain chips, source links, outcome.
// Used in the map popup and in the list view, so both show the same facts.
// Look: a Clear Day cited card (BWarning reasons + numbered source chips, BCheckout fact tiles).
import type { MessageKey } from "@/i18n/en";
import { formatDate, useI18n } from "@/i18n";
import { Chip } from "@/components/ui";
import { Eyebrow, FactTile, SourceChip } from "@/components/clearday";
import { isRecent, type MapRecord } from "./lawsuits";

export function RecordDetails({ r, headingLevel = 3, showTitle = true }: { r: MapRecord; headingLevel?: 2 | 3 | 4; showTitle?: boolean }) {
  const { t, locale } = useI18n();
  const H = `h${headingLevel}` as "h2" | "h3" | "h4";
  const unknown = <span className="font-normal text-ink-muted italic">{t("p.unknown")}</span>;
  const filed = formatDate(r.filed_date, locale);
  const recent = isRecent(r);
  const outcomeSource = r.outcome ? r.sources?.[r.outcome.source_index] : undefined;

  return (
    <div className="flex flex-col gap-4 text-body">
      {showTitle && (
        <div className="flex flex-col gap-1.5 pr-12">
          <Eyebrow>
            {t(`bt.${r.business_type}` as MessageKey)} · {r.city}
          </Eyebrow>
          <H className="text-[26px] leading-tight font-normal text-ink">{r.business_name}</H>
        </div>
      )}

      {/* The key fact, Clear Day style: one sentence with the fact in 600. Recent dates in amber text with a dot. */}
      <p className="flex flex-wrap items-center gap-x-2 text-lede leading-snug text-ink">
        {recent && <span aria-hidden="true" className="h-3 w-3 flex-none rounded-full bg-recent ring-2 ring-recent-text/40" />}
        <span>
          {t("p.filed")}{" "}
          {filed ? <b className={recent ? "font-semibold text-recent-text" : "font-semibold"}>{filed}</b> : unknown}
        </span>
      </p>

      {r.location_precision === "city" && (
        <p className="rounded-sheet border border-dashed border-ink/40 px-4 py-2.5 text-small text-ink-soft">{t("p.approx")}</p>
      )}

      <dl className="grid grid-cols-2 gap-2">
        <FactTile label={t("p.court")}>{r.court ?? unknown}</FactTile>
        <FactTile label={t("p.case")}>{r.case_number ?? unknown}</FactTile>
        <FactTile label={t("p.plaintiff")}>{r.plaintiff ?? unknown}</FactTile>
        <FactTile label={t("p.firm")}>{r.plaintiff_firm ?? unknown}</FactTile>
        <FactTile label={t("p.outcome")} className="col-span-2">
          {r.outcome ? (
            <>
              {t(`outcome.${r.outcome.status}` as MessageKey)}
              {r.outcome.amount ? ` · ${r.outcome.amount}` : ""}
              {outcomeSource && <span className="font-normal text-ink-soft"> · {outcomeSource.publisher}</span>}
            </>
          ) : (
            <span className="font-normal text-ink-muted">{t("p.outcomeNone")}</span>
          )}
        </FactTile>
      </dl>

      {r.issues?.length > 0 && (
        <div className="flex flex-col gap-2">
          <Eyebrow>{t("p.issues")}</Eyebrow>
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
        <div className="flex flex-col gap-2">
          <Eyebrow>{t("p.sources")}</Eyebrow>
          <ul className="flex flex-col gap-2">
            {r.sources.map((s, i) => (
              <li key={s.url + i} className="flex">
                <SourceChip n={i + 1} href={s.url} title={s.title}>
                  {s.publisher || s.title}
                  <span className="sr-only"> ({s.title})</span>
                </SourceChip>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
