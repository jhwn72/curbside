// Side pane (brief 3.2): Near you this month, Your checklist, Rule changes for you, Help that exists.
// Each section fetches its own endpoint and shows an honest state: loading, not connected,
// server down, empty (brief copy), or the real data. Nothing is filled in by the app.
import { useEffect, useId, useState, type ReactNode } from "react";
import type { AlertItem, RuleChange } from "@curbside/shared";
import { getJson, type ApiResult } from "@/lib/api";
import { formatDate, useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Card, Chip } from "@/components/ui";

function useEndpoint<T>(path: string | null): ApiResult<T> | { state: "loading" } | { state: "skipped" } {
  const [res, setRes] = useState<ApiResult<T> | { state: "loading" } | { state: "skipped" }>({ state: path ? "loading" : "skipped" });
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
  return res;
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

function StateLine<T>({
  res,
  empty,
  isEmpty,
  children,
}: {
  res: ApiResult<T> | { state: "loading" } | { state: "skipped" };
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
      return p("panel.error");
    case "ok":
      return isEmpty(res.data) ? p(empty, "text-ink-soft") : <div className="cs-rise">{children(res.data)}</div>;
  }
}

const asList = <T,>(d: unknown, key: string): T[] =>
  Array.isArray(d) ? (d as T[]) : Array.isArray((d as Record<string, unknown>)?.[key]) ? ((d as Record<string, T[]>)[key]) : [];

export function SidePanel({ hasProfile }: { hasProfile: boolean }) {
  const { t, locale } = useI18n();
  const near = useEndpoint<unknown>(hasProfile ? "/v1/feed/near-me" : null);
  const checklist = useEndpoint<unknown>(hasProfile ? "/v1/checklist" : null);
  const rules = useEndpoint<unknown>(hasProfile ? "/v1/rules?relevant=1" : null);
  const [checked, setChecked] = useState<Set<string>>(new Set());

  return (
    <div className="flex flex-col gap-5" aria-label={t("panel.label")} role="complementary">
      <Section title={t("panel.near")}>
        <StateLine res={near} empty="panel.near.empty" isEmpty={(d) => asList(d, "items").length === 0}>
          {(d) => (
            <ul className="flex flex-col gap-4">
              {asList<AlertItem>(d, "items")
                .filter((i) => i.kind === "lawsuit")
                .slice(0, 5)
                .map((i) => {
                  const r = i.record as AlertItem["record"] & { business_name: string; city: string; filed_date?: string };
                  return (
                    <li key={r.id} className="flex flex-col gap-1">
                      <p className="font-semibold text-ink">{r.business_name}</p>
                      <p className="text-ink-soft">
                        {r.city}
                        {r.filed_date ? ` · ${formatDate(r.filed_date, locale)}` : ""}
                      </p>
                      {i.applicability?.why_it_matters && <p className="text-ink">{i.applicability.why_it_matters}</p>}
                      {r.sources?.[0] && (
                        <a href={r.sources[0].url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">
                          {t("source")}: {r.sources[0].publisher}
                        </a>
                      )}
                    </li>
                  );
                })}
            </ul>
          )}
        </StateLine>
      </Section>

      <Section title={t("panel.checklist")}>
        <StateLine res={checklist} empty="panel.checklist.empty" isEmpty={(d) => asList(d, "items").length === 0}>
          {(d) => (
            <ul className="flex flex-col gap-3">
              {asList<{ id: string; title?: string; text?: string; sources?: { url: string; publisher: string }[] }>(d, "items").map((item) => (
                <li key={item.id}>
                  <label className="flex min-h-11 items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1 h-6 w-6 flex-none accent-[var(--cs-you)]"
                      checked={checked.has(item.id)}
                      onChange={(e) =>
                        setChecked((s) => {
                          const n = new Set(s);
                          if (e.target.checked) n.add(item.id);
                          else n.delete(item.id);
                          return n;
                        })
                      }
                    />
                    <span>
                      <span className="block text-ink">{item.title ?? item.text}</span>
                      <span className="sr-only">{t("checklist.checked")}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </StateLine>
      </Section>

      <Section title={t("panel.rules")}>
        <StateLine res={rules} empty="panel.rules.empty" isEmpty={(d) => asList(d, "rules").length === 0}>
          {(d) => (
            <ul className="flex flex-col gap-4">
              {asList<RuleChange>(d, "rules").map((r) => (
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
                  {r.sources?.[0] && (
                    <a href={r.sources[0].url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">
                      {t("source")}: {r.sources[0].publisher}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </StateLine>
      </Section>

      <Section title={t("panel.help")}>
        {/* No help-programs endpoint is defined in brief 6.3 yet (Jerry's src/programs). */}
        <p className="text-body text-ink-muted" role="status">
          {hasProfile ? t("panel.not_built") : t("panel.needsProfile")}
        </p>
      </Section>
    </div>
  );
}
