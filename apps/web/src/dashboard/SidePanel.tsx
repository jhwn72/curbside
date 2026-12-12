// Side pane (brief 3.2): Near you this month, Your checklist, Rule changes for you, Help that exists.
// Each section reads its own endpoint and shows an honest state: loading, not connected,
// server down, empty (brief copy), or the real data. Nothing is filled in by the app.
import { useEffect, useId, useState, type ReactNode } from "react";
import type { IssueCategory, LawsuitRecord, RuleChange } from "@curbside/shared";
import { getJson, sendJson, type ApiResult } from "@/lib/api";
import { formatDate, useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Card, Chip, useToast } from "@/components/ui";
import type { NearMe, Checklist, ChecklistItem } from "./feed";

export type Loadable<T> = ApiResult<T> | { state: "loading" } | { state: "skipped" };

export function useEndpoint<T>(path: string | null): [Loadable<T>, (r: Loadable<T>) => void] {
  const [res, setRes] = useState<Loadable<T>>({ state: path ? "loading" : "skipped" });
  useEffect(() => {
    if (!path) {
      setRes({ state: "skipped" });
      return;
    }
    let live = true;
    setRes({ state: "loading" });
    getJson<T>(path).then((r) => live && setRes(r));
    return () => {
      live = false;
    };
  }, [path]);
  return [res, setRes];
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <Card as="section" aria-labelledby={id} className="flex flex-col gap-3 !p-6">
      <h2 id={id} className="text-[22px] leading-snug font-semibold text-ink">
        {title}
      </h2>
      {children}
    </Card>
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
        <p className="cs-thinking text-body font-medium" role="status">
          {t("panel.loading")}
        </p>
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

const SourceLink = ({ url, label }: { url: string; label: string }) => {
  const { t } = useI18n();
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">
      {t("source")}: {label}
    </a>
  );
};

/** One "Near you" match: the record, why it matters (only when Jerry's applicability exists) and its source. */
export function NearItem({ item, onShowOnMap }: { item: NearMe["items"][number]; onShowOnMap?: () => void }) {
  const { t, locale } = useI18n();
  const r = item.record as LawsuitRecord;
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (
    <li className="flex flex-col gap-1">
      <p className="font-semibold text-ink">{r.business_name}</p>
      <p className="text-ink-soft">
        {t(`bt.${r.business_type}` as MessageKey)} · {r.city}
        {r.filed_date ? ` · ${formatDate(r.filed_date, locale)}` : ""}
        {item.distance_miles !== undefined && r.location_precision !== "city" ? ` · ${t("near.miles", { n: nf.format(item.distance_miles) })}` : ""}
      </p>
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
        <p className="text-ink">
          <span className="sr-only">{t("near.why")}: </span>
          {item.applicability.why_it_matters}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4">
        {r.sources[0] && <SourceLink url={r.sources[0].url} label={r.sources[0].publisher} />}
        {onShowOnMap && (
          <button type="button" onClick={onShowOnMap} className="inline-flex min-h-11 items-center font-medium text-ink underline">
            {t("near.showOnMap")}
          </button>
        )}
      </div>
    </li>
  );
}

export function SidePanel({
  profileId,
  near,
  canShow,
  onShowRecord,
  onFilterIssue,
}: {
  profileId?: string;
  near: Loadable<NearMe>;
  canShow: (id: string) => boolean;
  onShowRecord: (id: string) => void;
  onFilterIssue: (issue: IssueCategory) => void;
}) {
  const { t, locale } = useI18n();
  const [checklist, setChecklist] = useEndpoint<Checklist>(profileId ? "/v1/checklist" : null);
  // /v1/rules is Jerry's (src/rules). His route reads ?business_id= until it reads the session.
  const [rules] = useEndpoint<{ rules: RuleChange[] }>(profileId ? `/v1/rules?relevant=1&business_id=${encodeURIComponent(profileId)}` : null);
  // Help programs are Jerry's (src/programs); no route exists yet, so this shows "Not connected yet" on a 404.
  const [help] = useEndpoint<{ programs: { id: string; title: string; summary_plain?: string; sources: { url: string; publisher: string }[] }[] }>(
    profileId ? "/v1/programs" : null,
  );

  return (
    <div className="flex flex-col gap-5" aria-label={t("panel.label")} role="complementary">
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
                  onChecked={(next) =>
                    setChecklist({
                      state: "ok",
                      data: { ...d, items: d.items.map((x) => (x.item_key === item.item_key ? { ...x, ...next } : x)) },
                    })
                  }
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
                <li key={r.id} className="flex flex-col gap-1">
                  <p className="font-semibold text-ink">{r.title}</p>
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
                <li key={p.id} className="flex flex-col gap-1">
                  <p className="font-semibold text-ink">{p.title}</p>
                  {p.summary_plain && <p className="text-ink-soft">{p.summary_plain}</p>}
                  {p.sources?.[0] && <SourceLink url={p.sources[0].url} label={p.sources[0].publisher} />}
                </li>
              ))}
            </ul>
          )}
        </StateLine>
      </Section>
    </div>
  );
}

function ChecklistRow({
  item,
  onFilter,
  onChecked,
}: {
  item: ChecklistItem;
  onFilter: () => void;
  onChecked: (next: Pick<ChecklistItem, "checked" | "checked_at">) => void;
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
    onChecked({ checked });
    const res = await sendJson<{ checked: boolean; checked_at?: string }>("/v1/checklist", "PATCH", { item_key: item.item_key, checked });
    if (res.state === "ok") onChecked({ checked: res.data.checked, checked_at: res.data.checked_at });
    else {
      onChecked({ checked: !checked });
      toast(t("checklist.saveFailed"));
    }
    setBusy(false);
  };

  return (
    <li className="flex flex-col gap-2">
      <h3 id={id} className={"text-[19px] leading-snug font-semibold " + (item.checked ? "text-ink-muted" : "text-ink")}>
        {item.label}
      </h3>
      <p className="text-ink-soft">{t("checklist.suits", { n: new Intl.NumberFormat(locale).format(item.suits_count) })}</p>
      {quote && (
        <p className="text-ink">
          {t("checklist.quote", { quote: quote.quote })}{" "}
          <a href={quote.source.url} target="_blank" rel="noreferrer" className="underline">
            {quote.business_name}, {quote.city}
          </a>
        </p>
      )}
      {ref ? (
        <div className="flex flex-col gap-2">
          {ref.rules.length > 0 && (
            <div>
              <p className="text-[15px] font-semibold text-ink-muted">{t("checklist.rule")}</p>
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
              <p className="text-[15px] font-semibold text-ink-muted">{t("checklist.how")}</p>
              <ul className="ml-5 list-disc">
                {ref.how_to_check.map((h) => (
                  <li key={h.text}>{h.text}</li>
                ))}
              </ul>
            </div>
          )}
          {ref.cost && (
            <p className="text-ink-soft">
              {t("checklist.cost", { low: money(ref.cost.low), high: money(ref.cost.high) })} ({ref.cost.what}).{" "}
              <a href={ref.cost.source.url} target="_blank" rel="noreferrer" className="underline">
                {t("source")}: {ref.cost.source.publisher}
              </a>
            </p>
          )}
        </div>
      ) : (
        <p className="text-[15px] text-ink-muted">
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
        <button type="button" onClick={onFilter} className="inline-flex min-h-11 items-center font-medium text-ink underline">
          {t("checklist.showOnMap")}
        </button>
      </div>
    </li>
  );
}
