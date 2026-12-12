// Dashboard state and behavior (brief 3.2), kept apart from the markup in Dashboard.tsx:
// lawsuits for the map, filters and their defaults, near-me and header stats (on the onboarding
// session cookie), the stat-to-filter mapping, "show on map", and the first-alert inbox on arrival.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IssueCategory } from "@curbside/shared";
import { useEndpoint } from "@/lib/useEndpoint";
import type { PartialProfile } from "@/onboarding/extract";
import { applyFilters, fetchLawsuits, youCoords, type Filters, type MapRecord } from "./lawsuits";
import type { MapHandle } from "./MapView";
import type { MapFilter, NearMe, Stats } from "./feed";

export type Load = "loading" | "ok" | "api_down" | "not_built" | "error";

const RADII = [1, 3, 5, 10] as const;
const SINCE = [90, 365, 730] as const;

/** The stat's map filter as dashboard filters (nearest offered radius and window at or above it). */
export function filtersForStat(f: MapFilter, days: number): Filters {
  return {
    type: f.type?.[0] ?? "all",
    issue: "all",
    sinceDays: SINCE.find((d) => d >= days) ?? 730,
    radiusMiles: f.near ? (RADII.find((r) => r >= f.near!.miles) ?? 10) : 0,
    party: "",
    similar: false,
  };
}

export function useDashboard(profile: PartialProfile, { welcome = false, onWelcomed }: { welcome?: boolean; onWelcomed?: () => void } = {}) {
  const you = youCoords(profile);
  const hasProfile = !!profile.business_type;
  const [view, setView] = useState<"map" | "list">("map");
  const [records, setRecords] = useState<MapRecord[]>([]);
  const [load, setLoad] = useState<Load>("loading");
  const [tilesFailed, setTilesFailed] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const handle = useRef<MapHandle | null>(null);

  const defaults = useCallback(
    (): Filters => ({
      type: profile.business_type ?? "all",
      issue: "all",
      sinceDays: 730,
      radiusMiles: you ? 5 : 0,
      party: "",
      similar: false,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile.business_type, !!you],
  );
  const [filters, setFilters] = useState<Filters>(defaults);
  // A profile restored after the first render (magic-link arrival) sets the default filters once.
  const defaultsFor = useRef(profile.id);
  useEffect(() => {
    if (profile.id && defaultsFor.current !== profile.id) {
      defaultsFor.current = profile.id;
      setFilters(defaults());
    }
  }, [profile.id, defaults]);

  // The session cookie names the business; the key refetches when the saved profile changes.
  const refreshKey = useMemo(() => JSON.stringify(profile), [profile]);
  const [near] = useEndpoint<NearMe>(hasProfile ? "/v1/feed/near-me" : null, refreshKey);
  const [stats] = useEndpoint<Stats>(hasProfile ? "/v1/stats" : null, refreshKey);

  useEffect(() => {
    if (welcome && hasProfile) {
      setInboxOpen(true);
      onWelcomed?.();
    }
  }, [welcome, hasProfile, onWelcomed]);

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
  const byId = useMemo(() => new Map(records.map((r) => [r.id, r])), [records]);
  const canShow = useCallback((id: string) => byId.has(id), [byId]);

  const focusOnMap = (r: MapRecord) => {
    setView("map");
    requestAnimationFrame(() => requestAnimationFrame(() => handle.current?.focus(r)));
  };
  const showRecord = (id: string) => {
    const r = byId.get(id);
    if (!r) return;
    // Make sure the record isn't hidden by the current filters, then open it on the map.
    if (!shown.some((x) => x.id === id)) setFilters({ ...defaults(), type: "all", radiusMiles: 0 });
    focusOnMap(r);
  };
  const filterIssue = (issue: IssueCategory) => setFilters((f) => ({ ...f, issue, similar: false }));
  const pickStat = (f: MapFilter, days: number) => setFilters(filtersForStat(f, days));

  return {
    you,
    hasProfile,
    view,
    setView,
    records,
    shown,
    load,
    retryLoad: fetchAll,
    tilesFailed,
    onTilesFailed: () => setTilesFailed(true),
    filters,
    setFilters,
    near,
    stats,
    refreshKey,
    inboxOpen,
    closeInbox: () => setInboxOpen(false),
    onMapReady: (h: MapHandle) => (handle.current = h),
    canShow,
    showRecord,
    focusOnMap,
    filterIssue,
    pickStat,
  };
}
