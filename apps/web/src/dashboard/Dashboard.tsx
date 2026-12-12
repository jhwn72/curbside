// Dashboard (brief 3.2): map pane (left, larger) and side pane (right); stacked on phones.
// On arrival from the magic link (`welcome`), the map flies to the owner's block and the first
// alert slides into the inbox preview (brief 3.1, 7).
// State and data live in ./useDashboard.ts; this file is layout only.
import { useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Button, Notice, Segmented } from "@/components/ui";
import type { PartialProfile } from "@/onboarding/extract";
import { MapView } from "./MapView";
import { ListView } from "./ListView";
import { FiltersPanel } from "./FiltersPanel";
import { SidePanel } from "./SidePanel";
import { StatsBar } from "./StatsBar";
import { InboxPreview } from "./InboxPreview";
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
  const { t } = useI18n();
  const d = useDashboard(profile, { welcome, onWelcomed });
  const { you, hasProfile, view, setView, records, shown, load, filters, setFilters, near, stats } = d;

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
        {restored && <StatsBar res={stats} onPick={d.pickStat} />}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(340px,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <details className="group rounded-card bg-card shadow-card">
            <summary className="flex min-h-[var(--cs-button-h)] cursor-pointer items-center justify-between px-6 text-[20px] font-semibold text-ink">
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

          {hasProfile && restored && !emailConfirmed && (
            <Notice>
              {t("map.confirmEmail")}{" "}
              <a href="#/" className="font-medium underline">
                {t("map.confirmEmailLink")}
              </a>
            </Notice>
          )}
          {hasProfile && !you && <Notice>{t("map.noCoords")}</Notice>}
          {load !== "ok" && (
            <Notice>
              <span className={load === "loading" ? "cs-thinking font-medium" : undefined}>{t(loadMsg[load])}</span>
              {load !== "loading" && (
                <Button variant="secondary" className="mt-3 ml-0 flex min-h-11 px-5" onClick={d.retryLoad}>
                  {t("map.retry")}
                </Button>
              )}
            </Notice>
          )}
          {load === "ok" && shown.length === 0 && (
            <Notice>{records.length === 0 || filters.similar ? t("map.empty") : t("map.emptyFilters")}</Notice>
          )}
          {d.tilesFailed && view === "map" && <Notice>{t("map.tilesFailed")}</Notice>}

          {/* Map stays mounted so switching views keeps its position. */}
          <div
            className={
              view === "map"
                ? "relative h-[62vh] min-h-[420px] overflow-hidden rounded-card shadow-card lg:h-[calc(100vh-260px)]"
                : "invisible h-0 overflow-hidden"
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
          {view === "list" && (
            <div className="cs-caption-in">
              <ListView
                records={shown}
                onShowOnMap={d.focusOnMap}
              />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-5">
          {d.inboxOpen && <InboxPreview near={near} canShow={d.canShow} onShowRecord={d.showRecord} onClose={d.closeInbox} />}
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
    </div>
  );
}
