import type { BusinessType, IssueCategory } from "@curbside/shared";
import type { MessageKey } from "@/i18n/en";
import { useI18n } from "@/i18n";
import { Field, Input, Select, Switch } from "@/components/ui";
import { BUSINESS_TYPES } from "@/onboarding/fields";
import type { Filters } from "./lawsuits";

const ISSUES: IssueCategory[] = [
  "parking", "path_of_travel", "entrance_ramp", "door_hardware", "door_width_threshold", "restroom",
  "counter_height", "dining_surfaces", "signage", "fitting_room", "pool_spa", "lodging_room",
  "website", "service_animal", "other",
];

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
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters({ ...filters, [k]: v });
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Field label={t("filters.type")}>
          {({ id }) => (
            <Select id={id} value={filters.type} onChange={(e) => set("type", e.target.value as BusinessType | "all")}>
              <option value="all">{t("filters.anyType")}</option>
              {BUSINESS_TYPES.map((b) => (
                <option key={b} value={b}>
                  {t(`bt.${b}` as MessageKey)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("filters.issue")}>
          {({ id }) => (
            <Select id={id} value={filters.issue} onChange={(e) => set("issue", e.target.value as IssueCategory | "all")}>
              <option value="all">{t("filters.anyIssue")}</option>
              {ISSUES.map((i) => (
                <option key={i} value={i}>
                  {t(`is.${i}` as MessageKey)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("filters.since")}>
          {({ id }) => (
            <Select id={id} value={filters.sinceDays} onChange={(e) => set("sinceDays", Number(e.target.value) as Filters["sinceDays"])}>
              <option value={90}>{t("since.90")}</option>
              <option value={365}>{t("since.365")}</option>
              <option value={730}>{t("since.730")}</option>
            </Select>
          )}
        </Field>
        <Field label={t("filters.radius")} hint={hasLocation ? undefined : t("filters.radiusNeedsAddress")}>
          {({ id, describedBy }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              disabled={!hasLocation}
              value={hasLocation ? filters.radiusMiles : 0}
              onChange={(e) => set("radiusMiles", Number(e.target.value) as Filters["radiusMiles"])}
            >
              <option value={0}>{t("radius.any")}</option>
              {[1, 3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {t("radius.n", { n: new Intl.NumberFormat(locale).format(n) })}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("filters.party")}>
          {({ id }) => <Input id={id} type="search" value={filters.party} onChange={(e) => set("party", e.target.value)} />}
        </Field>
      </div>
      <Switch
        label={t("filters.similar")}
        hint={hasProfile ? t("filters.similarHint") : t("filters.similarNeedsProfile")}
        checked={filters.similar && hasProfile}
        disabled={!hasProfile}
        onChange={(v) => set("similar", v)}
      />
      <p className="text-[15px] text-ink-muted" aria-live="polite">
        {t("filters.count", { n: new Intl.NumberFormat(locale).format(shown) })}
      </p>
    </div>
  );
}
