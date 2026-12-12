// Side pane (brief 3.2): Near you this month, Your checklist, Rule changes for you, Help that exists.
// Each section reads its own endpoint and shows an honest state: loading, not connected,
// server down, empty (brief copy), or the real data. Nothing is filled in by the app.
import { useId, useState, type ReactNode } from "react";
import type { IssueCategory, LawsuitRecord } from "@curbside/shared";
import type { Loadable } from "@/lib/useEndpoint";
import { formatDate, useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Chip, useToast } from "@/components/ui";
import { GlassPanel, QuoteChip, SourceChip, StatusPill } from "@/components/clearday";
import type { NearMe, ChecklistItem } from "./feed";
import { checkSource } from "./checks";
import { useChecklist, useHelp, useRules } from "./useSidePanel";

export type { Loadable };

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 border-t border-hairline px-6 py-6 first:border-t-0">
      <h2 id={id} className="cs-eyebrow">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function StateLine<T>({
  res,
  empty,
  isEmpty,
  children,
}: {
  res: Loadable<T>;
  empty: MessageKey;
  isEmpty: (d: T) => boolean;
  children: (d: T) => ReactNode;
}) {
  const { t } = useI18n();
  const p = (k: MessageKey, cls = "text-ink-muted") => (
    <p className={`text-body ${cls}`} role="status">
      {t(k)}
    </p>
  );
  switch (res.state) {
    case "skipped":
      return p("panel.needsProfile");
    case "loading":
      return (
        <div role="status">
          <StatusPill phases={[t("panel.loading")]} />
        </div>
      );
    case "not_built":
      return p("panel.not_built");
    case "api_down":
      return p("panel.api_down");
    case "error":
      return p(res.status === 401 ? "panel.needsProfile" : "panel.error");
    case "ok":
      return isEmpty(res.data) ? p(empty, "text-ink-soft") : <div className="cs-rise">{children(res.data)}</div>;
  }
}

/** A cited source as a Clear Day source chip (numbered disc, publisher, arrow). */
const SourceLink = ({ url, label, n = 1 }: { url: string; label: string; n?: number }) => {
  const { t } = useI18n();
  return (
    <SourceChip n={n} href={url} title={`${t("source")}: ${label}`}>
      {label}
    </SourceChip>
  );
};

/** One "Near you" match: the record, why it matters (only when Jerry's applicability exists) and its source. */
export function NearItem({ item, onShowOnMap }: { item: NearMe["items"][number]; onShowOnMap?: () => void }) {
  const { t, locale } = useI18n();
  const r = item.record as LawsuitRecord;
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  // Sources are numbered in the order they appear (Clear Day cited answer).
  const checks = (item.applicability?.checks ?? []).map((c) => ({ c, src: checkSource(item, c) }));
  let n = 0;
  const numbered = checks.map((x) => ({ ...x, n: x.src ? ++n : 0 }));
  const recordN = n + 1;
  return (
    <li className="flex gap-3">
      <span
        aria-hidden="true"
        className={"mt-2 h-3 w-3 flex-none rounded-full ring-2 ring-ink/70 " + (item.matched_issues.length ? "bg-recent" : "bg-ink-muted/40")}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div>
          <p className="text-body font-semibold text-ink">{r.business_name}</p>
          <p className="text-small text-ink-soft">
            {t(`bt.${r.business_type}` as MessageKey)} · {r.city}
            {r.filed_date ? ` · ${formatDate(r.filed_date, locale)}` : ""}
            {item.distance_miles !== undefined && r.location_precision !== "city" ? ` · ${t("near.miles", { n: nf.format(item.distance_miles) })}` : ""}
          </p>
        </div>
        {r.issues.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label={t("p.issues")}>
            {r.issues.map((i) => (
              <li key={i}>
                <Chip tone={item.matched_issues.includes(i) ? "you" : "neutral"}>{t(`is.${i}` as MessageKey)}</Chip>
              </li>
            ))}
          </ul>
        )}
        {item.applicability?.why_it_matters && (
          <p className="text-body leading-relaxed text-ink">
            <span className="sr-only">{t("near.why")}: </span>
            {item.applicability.why_it_matters}
          </p>
        )}
        {numbered.length > 0 && (
          <ul className="flex flex-col gap-3" aria-label={t("near.checks")}>
            {numbered.map(({ c, src, n: i }) => (
              <li key={c.text} className="cs-tile flex flex-col gap-2 !py-3">
                <p className="text-body leading-snug text-ink">
                  {c.rule_ref && <span className="font-semibold">{c.rule_ref}: </span>}
                  {c.text}
                </p>
                {src && <SourceLink url={src.url} label={src.publisher} n={i} />}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {r.sources[0] && <SourceLink url={r.sources[0].url} label={r.sources[0].publisher} n={recordN} />}
          {onShowOnMap && (
            <button
              type="button"
              onClick={onShowOnMap}
              className="cs-gel inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-chip font-medium text-ink hover:bg-pill"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z" />
                <circle cx="12" cy="11" r="2.2" />
              </svg>
              {t("near.showOnMap")}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

export function SidePanel({
  signedIn,
  refreshKey,
  near,
  canShow,
  onShowRecord,
  onFilterIssue,
}: {
  /** The onboarding session exists (every request below rides on its cookie). */
  signedIn: boolean;
  /** Changes when the profile is saved, so the lists refetch. */
  refreshKey?: unknown;
  near: Loadable<NearMe>;
  canShow: (id: string) => boolean;
  onShowRecord: (id: string) => void;
  onFilterIssue: (issue: IssueCategory) => void;
}) {
  const { t, locale } = useI18n();
  const { checklist, toggle } = useChecklist(signedIn, refreshKey);
  const rules = useRules(signedIn, refreshKey);
  const help = useHelp(signedIn, refreshKey);

  return (
    <GlassPanel as="aside" strong aria-label={t("panel.label")} className="cs-rise flex flex-col">
      <Section title={t("panel.near")}>
        <StateLine res={near} empty="panel.near.empty" isEmpty={(d) => d.items.length === 0}>
          {(d) => (
            <ul className="flex flex-col gap-5">
              {d.items
                .filter((i) => i.kind === "lawsuit")
                .map((i) => (
                  <NearItem key={i.record.id} item={i} onShowOnMap={canShow(i.record.id) ? () => onShowRecord(i.record.id) : undefined} />
                ))}
            </ul>
          )}
        </StateLine>
      </Section>

      <Section title={t("panel.checklist")}>
        <StateLine res={checklist} empty="panel.checklist.empty" isEmpty={(d) => d.items.length === 0}>
          {(d) => (
            <ul className="flex flex-col gap-5">
              {d.items.map((item) => (
                <ChecklistRow
                  key={item.item_key}
                  item={item}
                  onFilter={() => onFilterIssue(item.issue)}
                  onToggle={(checked) => toggle(item.item_key, checked)}
                />
              ))}
            </ul>
          )}
        </StateLine>
      </Section>

      <Section title={t("panel.rules")}>
        <StateLine res={rules} empty="panel.rules.empty" isEmpty={(d) => !d.rules?.length}>
          {(d) => (
            <ul className="flex flex-col gap-4">
              {d.rules.map((r) => (
                <li key={r.id} className="flex flex-col gap-2">
                  <p className="text-body font-semibold text-ink">{r.title}</p>
                  <div className="flex flex-wrap gap-2">
                    {r.status === "proposed" ? (
                      <Chip>{t("rules.proposed")}</Chip>
                    ) : r.effective_date ? (
                      <Chip>{t("rules.effective", { date: formatDate(r.effective_date, locale) ?? r.effective_date })}</Chip>
                    ) : null}
                  </div>
                  <p className="text-ink-soft">{r.summary_plain}</p>
                  {r.sources?.[0] && <SourceLink url={r.sources[0].url} label={r.sources[0].publisher} />}
                </li>
              ))}
            </ul>
          )}
        </StateLine>
      </Section>

      <Section title={t("panel.help")}>
        <StateLine res={help} empty="panel.help.empty" isEmpty={(d) => !d.programs?.length}>
          {(d) => (
            <ul className="flex flex-col gap-4">
              {d.programs.map((p) => (
                <li key={p.id} className="flex flex-col gap-2">
                  <p className="text-body font-semibold text-ink">{p.name}</p>
                  <p className="text-small text-ink-soft">
                    {p.run_by}
                    {p.amount_text ? ` · ${p.amount_text}` : ""}
                    {p.deadline ? ` · ${t("help.deadline", { date: formatDate(p.deadline, locale) ?? p.deadline })}` : ""}
                  </p>
                  <p className="text-ink">{p.summary_plain}</p>
                  {p.notes && p.notes.length > 0 && (
                    <ul className="ml-5 list-disc">
                      {p.notes.map((n) => (
                        <li key={n}>{t("help.checkWhether", { text: n })}</li>
                      ))}
                    </ul>
                  )}
                  {p.sources[0] && <SourceLink url={p.sources[0].url} label={p.sources[0].publisher} />}
                </li>
              ))}
            </ul>
          )}
        </StateLine>
      </Section>
    </GlassPanel>
  );
}

function ChecklistRow({
  item,
  onFilter,
  onToggle,
}: {
  item: ChecklistItem;
  onFilter: () => void;
  /** Saves "I checked this"; resolves false when it didn't save (already rolled back). */
  onToggle: (checked: boolean) => Promise<boolean>;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const money = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
  const quote = item.suits_cite[0];
  const ref = item.reference;

  const toggle = async (checked: boolean) => {
    setBusy(true);
    if (!(await onToggle(checked))) toast(t("checklist.saveFailed"));
    setBusy(false);
  };

  return (
    <li className="flex gap-3">
      {/* Tick list (designbookmark Checkbox list): the drawn check mirrors the real checkbox below. */}
      <span
        aria-hidden="true"
        className={
          "mt-0.5 grid h-7 w-7 flex-none place-items-center rounded-full transition-colors duration-300 " +
          (item.checked ? "bg-you text-card" : "bg-card text-transparent ring-2 ring-ink/25")
        }
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path className={item.checked ? "cs-draw" : undefined} d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
      <h3 id={id} className={"text-[19px] leading-snug font-semibold " + (item.checked ? "text-ink-muted line-through decoration-ink-muted/50" : "text-ink")}>
        {item.label}
      </h3>
      <p className="text-small text-ink-soft">{t("checklist.suits", { n: new Intl.NumberFormat(locale).format(item.suits_count) })}</p>
      {quote && (
        <div className="flex flex-col gap-2">
          <QuoteChip>{quote.quote}</QuoteChip>
          <SourceChip n={1} href={quote.source.url} title={quote.source.publisher}>
            {quote.business_name}, {quote.city}
          </SourceChip>
        </div>
      )}
      {ref ? (
        <div className="flex flex-col gap-2">
          {ref.rules.length > 0 && (
            <div>
              <p className="text-small font-semibold text-ink-muted">{t("checklist.rule")}</p>
              <ul className="flex flex-col gap-1">
                {ref.rules.map((r) => (
                  <li key={r.ref + r.source.url}>
                    <a href={r.source.url} target="_blank" rel="noreferrer" className="underline">
                      {r.ref}
                    </a>
                    {": "}
                    {r.says}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {ref.how_to_check.length > 0 && (
            <div>
              <p className="text-small font-semibold text-ink-muted">{t("checklist.how")}</p>
              <ul className="ml-5 list-disc">
                {ref.how_to_check.map((h) => (
                  <li key={h.text}>{h.text}</li>
                ))}
              </ul>
            </div>
          )}
          {ref.cost && (
            <div className="flex flex-col gap-2">
              <p className="text-ink-soft">
                {t("checklist.cost", { low: money(ref.cost.low), high: money(ref.cost.high) })} ({ref.cost.what}).
              </p>
              <SourceLink url={ref.cost.source.url} label={ref.cost.source.publisher} />
            </div>
          )}
        </div>
      ) : (
        <p className="text-small text-ink-muted">
          {t(item.reference_status === "not_configured" ? "checklist.refNotConfigured" : item.reference_status === "none_found" ? "checklist.refNone" : "panel.error")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            className="h-6 w-6 flex-none accent-[var(--cs-you)]"
            checked={item.checked}
            disabled={busy}
            aria-labelledby={`${id}-check ${id}`}
            onChange={(e) => void toggle(e.target.checked)}
          />
          <span id={`${id}-check`} className="text-ink">
            {t("checklist.checked")}
          </span>
        </label>
        <button type="button" onClick={onFilter} className="cs-gel inline-flex min-h-11 items-center rounded-full px-4 text-chip font-medium text-ink hover:bg-pill">
          {t("checklist.showOnMap")}
        </button>
      </div>
      </div>
    </li>
  );
}
