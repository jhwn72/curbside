// Dashboard (brief 3.2): map pane (left, larger) and side pane (right); stacked on phones.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Button, Notice, Segmented } from "@/components/ui";
import type { PartialProfile } from "@/onboarding/extract";
import { applyFilters, fetchLawsuits, youCoords, type Filters, type MapRecord } from "./lawsuits";
import { MapView, type MapHandle } from "./MapView";
import { ListView } from "./ListView";
import { FiltersPanel } from "./FiltersPanel";
import { SidePanel } from "./SidePanel";
import { StatsBar } from "./StatsBar";

type Load = "loading" | "ok" | "api_down" | "not_built" | "error";

export function Dashboard({ profile }: { profile: PartialProfile }) {
  const { t } = useI18n();
  const you = youCoords(profile);
  const hasProfile = !!profile.business_type;
  const [view, setView] = useState<"map" | "list">("map");
  const [records, setRecords] = useState<MapRecord[]>([]);
  const [load, setLoad] = useState<Load>("loading");
  const [tilesFailed, setTilesFailed] = useState(false);
  const [filters, setFilters] = useState<Filters>(() => ({
    type: profile.business_type ?? "all",
    issue: "all",
    sinceDays: 730,
    radiusMiles: you ? 5 : 0,
    party: "",
    similar: false,
  }));
  const handle = useRef<MapHandle | null>(null);

  const fetchAll = useCallback(async () => {
    setLoad("loading");
    const res = await fetchLawsuits(730);
    if (res.state === "ok") {
      setRecords(res.data);
      setLoad("ok");
    } else setLoad(res.state);
  }, []);
  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const shown = useMemo(() => applyFilters(records, filters, profile), [records, filters, profile]);

  const loadMsg: Record<Exclude<Load, "ok">, MessageKey> = {
    loading: "map.loading",
    api_down: "map.api_down",
    not_built: "map.not_built",
    error: "map.error",
  };

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-4 py-5 sm:px-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-[28px] leading-tight font-normal text-ink sm:text-title">{t("map.title")}</h1>
        <StatsBar
          businessType={profile.business_type}
          onPick={(w) =>
            setFilters((f) => ({
              ...f,
              sinceDays: 365,
              type: w === "type" && profile.business_type ? profile.business_type : "all",
              radiusMiles: w === "near" && you ? 5 : 0,
              issue: "all",
              similar: false,
            }))
          }
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(340px,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <details className="group rounded-card bg-card shadow-card" open={typeof window !== "undefined" && window.innerWidth >= 1024}>
            <summary className="flex min-h-14 cursor-pointer items-center justify-between px-6 text-[20px] font-semibold text-ink">
              {t("filters.title")}
              <span aria-hidden="true" className="text-ink-muted transition-transform duration-300 ease-calm group-open:rotate-180">
                ▾
              </span>
            </summary>
            <div className="px-6 pb-6">
              <FiltersPanel filters={filters} setFilters={setFilters} hasLocation={!!you} hasProfile={hasProfile} shown={shown.length} />
            </div>
          </details>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented
              label={t("map.view.label")}
              value={view}
              onChange={setView}
              options={[
                { value: "map", label: t("map.view.map") },
                { value: "list", label: t("map.view.list") },
              ]}
            />
          </div>

          {load !== "ok" && (
            <Notice>
              <span className={load === "loading" ? "cs-thinking font-medium" : undefined}>{t(loadMsg[load])}</span>
              {load !== "loading" && (
                <Button variant="secondary" className="mt-3 ml-0 flex min-h-11 px-5" onClick={fetchAll}>
                  {t("map.retry")}
                </Button>
              )}
            </Notice>
          )}
          {load === "ok" && shown.length === 0 && (
            <Notice>{records.length === 0 || filters.similar ? t("map.empty") : t("map.emptyFilters")}</Notice>
          )}
          {tilesFailed && view === "map" && <Notice>{t("map.tilesFailed")}</Notice>}

          {/* Map stays mounted so switching views keeps its position. */}
          <div
            className={
              view === "map"
                ? "relative h-[62vh] min-h-[420px] overflow-hidden rounded-card shadow-card lg:h-[calc(100vh-260px)]"
                : "invisible h-0 overflow-hidden"
            }
          >
            <MapView records={shown} you={you} onReady={(h) => (handle.current = h)} onTilesFailed={() => setTilesFailed(true)} />
          </div>
          {view === "list" && (
            <div className="cs-caption-in">
              <ListView
                records={shown}
                onShowOnMap={(r) => {
                  setView("map");
                  requestAnimationFrame(() => handle.current?.focus(r));
                }}
              />
            </div>
          )}
        </div>

        <SidePanel hasProfile={hasProfile} />
      </div>
    </div>
  );
}
