// Filter bar (brief 3.2): a row of Clear Day pills on glass. Each pill holds a native select laid
// over it, so keyboards, screen readers and phones get the platform picker. "Similar to you" is the
// Liquid Glass Switch in teal.
import type { ReactNode } from "react";
import { ISSUE_CATEGORIES, type BusinessType, type IssueCategory } from "@curbside/shared";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n";
import { Switch } from "@/components/ui";
import { BUSINESS_TYPES } from "@/onboarding/fields";
import type { Filters } from "./lawsuits";

const Chevron = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true" className="flex-none text-ink-muted">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

/** A pill showing "Label  Value ▾" with the real <select> invisible on top of it. */
function SelectPill<V extends string | number>({
  label,
  value,
  shown,
  onChange,
  disabled,
  active,
  hint,
  children,
}: {
  label: string;
  value: V;
  shown: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  active?: boolean;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label
      title={hint}
      className={
        "cs-pill cs-gel relative max-w-full gap-2 pr-4 pl-4 " +
        (active ? "!bg-card ring-1 ring-ink/25 " : "") +
        (disabled ? "opacity-60" : "cursor-pointer")
      }
    >
      <span className="text-ink-muted">{label}</span>
      <span className="min-w-0 truncate font-semibold text-ink">{shown}</span>
      <Chevron />
      <select
        aria-label={label}
        aria-description={hint}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full opacity-0 disabled:cursor-not-allowed"
      >
        {children}
      </select>
    </label>
  );
}

export function FiltersPanel({
  filters,
  setFilters,
  hasLocation,
  hasProfile,
  shown,
}: {
  filters: Filters;
  setFilters: (f: Filters) => void;
  hasLocation: boolean;
  hasProfile: boolean;
  shown: number;
}) {
  const { t, locale } = useI18n();
  const nf = new Intl.NumberFormat(locale);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters({ ...filters, [k]: v });
  const radius = hasLocation ? filters.radiusMiles : 0;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <SelectPill
          label={t("filters.type")}
          value={filters.type}
          active={filters.type !== "all"}
          shown={filters.type === "all" ? t("filters.anyType") : t(`bt.${filters.type}` as MessageKey)}
          onChange={(v) => set("type", v as BusinessType | "all")}
        >
          <option value="all">{t("filters.anyType")}</option>
          {BUSINESS_TYPES.map((b) => (
            <option key={b} value={b}>
              {t(`bt.${b}` as MessageKey)}
            </option>
          ))}
        </SelectPill>
        <SelectPill
          label={t("filters.issue")}
          value={filters.issue}
          active={filters.issue !== "all"}
          shown={filters.issue === "all" ? t("filters.anyIssue") : t(`is.${filters.issue}` as MessageKey)}
          onChange={(v) => set("issue", v as IssueCategory | "all")}
        >
          <option value="all">{t("filters.anyIssue")}</option>
          {ISSUE_CATEGORIES.map((i) => (
            <option key={i} value={i}>
              {t(`is.${i}` as MessageKey)}
            </option>
          ))}
        </SelectPill>
        <SelectPill
          label={t("filters.since")}
          value={filters.sinceDays}
          shown={t(`since.${filters.sinceDays}` as MessageKey)}
          onChange={(v) => set("sinceDays", Number(v) as Filters["sinceDays"])}
        >
          <option value={90}>{t("since.90")}</option>
          <option value={365}>{t("since.365")}</option>
          <option value={730}>{t("since.730")}</option>
        </SelectPill>
        <SelectPill
          label={t("filters.radius")}
          value={radius}
          disabled={!hasLocation}
          active={radius > 0}
          hint={hasLocation ? (radius ? t("filters.radiusApprox") : undefined) : t("filters.radiusNeedsAddress")}
          shown={radius ? t("radius.n", { n: nf.format(radius) }) : t("radius.any")}
          onChange={(v) => set("radiusMiles", Number(v) as Filters["radiusMiles"])}
        >
          <option value={0}>{t("radius.any")}</option>
          {[1, 3, 5, 10].map((n) => (
            <option key={n} value={n}>
              {t("radius.n", { n: nf.format(n) })}
            </option>
          ))}
        </SelectPill>
        <label className="cs-pill relative max-w-full gap-2 pr-2 pl-4 focus-within:bg-card [&:has(:focus-visible)]:[outline:var(--cs-focus)] [&:has(:focus-visible)]:outline-offset-[3px]">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true" className="flex-none text-ink-muted">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <span className="sr-only">{t("filters.party")}</span>
          <input
            type="search"
            value={filters.party}
            placeholder={t("filters.party")}
            onChange={(e) => set("party", e.target.value)}
            className="min-h-11 w-44 min-w-0 bg-transparent text-chip text-ink outline-none placeholder:text-ink-muted"
          />
        </label>
      </div>
      <Switch
        label={t("filters.similar")}
        hint={hasProfile ? t("filters.similarHint") : t("filters.similarNeedsProfile")}
        checked={filters.similar && hasProfile}
        disabled={!hasProfile}
        onChange={(v) => set("similar", v)}
      />
      <p className="text-small text-ink-muted" aria-live="polite">
        {t("filters.count", { n: nf.format(shown) })}
      </p>
    </div>
  );
}
