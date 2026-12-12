// Dashboard (brief 3.2): a full-bleed warm map with glass panels floating over it (Clear Day glass over
// a real page): figures and filters on the left, the side panel on the right. Stacked on phones.
// On arrival from the magic link (`welcome`), the map flies to the owner's block and the first
// alert grows into the inbox preview (brief 3.1, 7).
// State and data live in ./useDashboard.ts; this file is layout only.
import { useId, useState } from "react";
import { useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Button, Segmented } from "@/components/ui";
import { GlassPanel, StateCard, StatusPill } from "@/components/clearday";
import type { PartialProfile } from "@/onboarding/extract";
import { MapView } from "./MapView";
import { ListView } from "./ListView";
import { FiltersPanel } from "./FiltersPanel";
import { SidePanel } from "./SidePanel";
import { StatsBar } from "./StatsBar";
import { SourceThreads } from "@/alerts-ui/SourceThreads";
import { useDashboard, type Load } from "./useDashboard";

export function Dashboard({
  profile,
  restored = true,
  emailConfirmed = true,
  welcome = false,
  onWelcomed,
}: {
  profile: PartialProfile;
  /** False until the app has asked the API for a saved profile. */
  restored?: boolean;
  /** False when the owner skipped the email step: alerts stay off until they confirm. */
  emailConfirmed?: boolean;
  /** Just confirmed the email: show the first alert. */
  welcome?: boolean;
  onWelcomed?: () => void;
}) {
  const { t, locale } = useI18n();
  const d = useDashboard(profile, { welcome, onWelcomed });
  const { you, hasProfile, view, setView, records, shown, load, filters, setFilters, near, stats } = d;
  // Phones only: the filters fold into one banner. UI state, not data.
  const filtersId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);

  const loadMsg: Record<Exclude<Load, "ok">, MessageKey> = {
    loading: "map.loading",
    api_down: "map.api_down",
    not_built: "map.not_built",
    error: "map.error",
  };

  const list = view === "list";
  return (
    <div className="relative flex flex-col gap-4 px-4 py-5 sm:px-6 lg:block lg:h-[calc(100svh-var(--cs-header-h))] lg:min-h-[680px] lg:overflow-hidden lg:p-0">
      {/* Left: figures, filters, view switch, states (and the list sheet). */}
      <div
        className={
          "relative z-10 flex min-w-0 flex-col gap-4 lg:absolute lg:top-5 lg:bottom-5 lg:left-5 lg:overflow-y-auto lg:p-1 " +
          (list ? "lg:right-[468px]" : "lg:w-[540px] lg:pb-20")
        }
      >
        <GlassPanel kind="dialog" strong className="cs-pop flex flex-col gap-5 p-6">
          <h1 className="text-[28px] leading-tight font-light text-ink sm:text-title-lg">{t("map.title")}</h1>
          {restored && <StatsBar res={stats} onPick={d.pickStat} />}
          <div className="border-t border-hairline pt-4 lg:pt-5">
            <h2 className="sr-only">{t("filters.title")}</h2>
            {/* Phones: the filters fold into one banner (Clear Day banner accordion) so the map stays in view. */}
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls={filtersId}
              onClick={() => setFiltersOpen((o) => !o)}
              className="cs-gel flex min-h-12 w-full items-center justify-between gap-3 rounded-full bg-pill px-5 text-left text-body font-semibold text-ink shadow-raised lg:hidden"
            >
              <span>
                {t("filters.title")}
                <span className="font-normal text-ink-soft"> · {t("filters.count", { n: new Intl.NumberFormat(locale).format(shown.length) })}</span>
              </span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true" className={"flex-none text-ink-muted transition-transform duration-300 " + (filtersOpen ? "rotate-180" : "")}>
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            <div id={filtersId} className={(filtersOpen ? "mt-4 block" : "hidden") + " lg:mt-0 lg:block"}>
              <FiltersPanel filters={filters} setFilters={setFilters} hasLocation={!!you} hasProfile={hasProfile} shown={shown.length} />
            </div>
          </div>
        </GlassPanel>

        {(load !== "ok" || (load === "ok" && shown.length === 0) || (hasProfile && !you) || (d.tilesFailed && !list)) && (
          <GlassPanel strong className="flex flex-col gap-4 p-5">
            {load === "loading" && (
              <div role="status">
                <StatusPill phases={[t("map.loading")]} />
              </div>
            )}
            {load !== "ok" && load !== "loading" && (
              <StateCard
                bare
                title={t(loadMsg[load])}
                action={
                  <Button variant="secondary" className="min-h-11 px-5" onClick={d.retryLoad}>
                    {t("map.retry")}
                  </Button>
                }
              />
            )}
            {load === "ok" && shown.length === 0 && (
              <StateCard bare title={records.length === 0 || filters.similar ? t("map.empty") : t("map.emptyFilters")} />
            )}
            {hasProfile && !you && <StateCard bare>{t("map.noCoords")}</StateCard>}
            {d.tilesFailed && !list && <StateCard bare>{t("map.tilesFailed")}</StateCard>}
          </GlassPanel>
        )}

        <div className="lg:order-last">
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

        {list && shown.length > 0 && (
          <GlassPanel strong className="cs-caption-in p-3">
            <ListView
              records={shown}
              onShowOnMap={d.focusOnMap}
            />
          </GlassPanel>
        )}
      </div>

      {/* Clear Day page dim behind the list sheet (desktop, where the map stays visible). */}
      {list && <div aria-hidden="true" className="cs-dim cs-fade absolute inset-0 z-[5] hidden lg:block" />}

      {/* Map stays mounted so switching views keeps its position. */}
      <div
        className={
          "relative overflow-hidden rounded-card shadow-card lg:absolute lg:inset-0 lg:z-0 lg:h-auto lg:min-h-0 lg:rounded-none lg:shadow-none " +
          (list ? "invisible h-0 lg:visible" : "h-[62vh] min-h-[420px]")
        }
      >
        <MapView
          records={shown}
          you={you}
          ready={load !== "loading"}
          onReady={d.onMapReady}
          onTilesFailed={d.onTilesFailed}
        />
      </div>

      {/* Right: the first alert, then the side panel. */}
      <div className="relative z-10 flex flex-col gap-5 lg:absolute lg:top-5 lg:right-5 lg:bottom-5 lg:w-[420px] lg:overflow-y-auto lg:p-1">
        {hasProfile && restored && !emailConfirmed && (
          // Calm, not a warning: alerts are simply off until the owner adds an email (Clear Day "Landing action" pair).
          <GlassPanel strong className="cs-pop flex flex-col gap-3 px-6 py-5">
            <p className="flex items-center gap-3 text-body font-medium text-ink">
              <span aria-hidden="true" className="size-2.5 flex-none rounded-full bg-older" />
              {t("map.confirmEmail")}
            </p>
            <a
              href="#/"
              className="cs-gel cs-focus-glow inline-flex min-h-11 items-center self-start rounded-full bg-ink px-5 text-chip font-medium text-card no-underline"
            >
              {t("map.confirmEmailLink")}
            </a>
          </GlassPanel>
        )}
        {d.inboxOpen && <SourceThreads near={near} profile={profile} canShow={d.canShow} onShowRecord={d.showRecord} onClose={d.closeInbox} />}
        <SidePanel
          signedIn={hasProfile}
          refreshKey={d.refreshKey}
          near={near}
          canShow={d.canShow}
          onShowRecord={d.showRecord}
          onFilterIssue={d.filterIssue}
        />
      </div>
    </div>
  );
}
