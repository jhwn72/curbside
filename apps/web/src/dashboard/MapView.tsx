// MapLibre map of Orange County: recency-weighted heat layer, clustered pins when zoomed in,
// dashed outlines for city-precision records, the owner's business as a teal pin, and a
// ~2 s fly-to that lands where their block and the nearest pins are visible.
//
// Tiles: OpenFreeMap "positron" recolored to the Curbside palette (mapStyle.ts); attribution
// "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" is shown by the attribution control.
// Zoom is a Liquid Glass button group over the map (DESIGN.md 5). `decorative` renders the same
// map as the still, aria-hidden backdrop of onboarding.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import maplibregl, { type GeoJSONSource, type Map as MLMap } from "maplibre-gl";
import { useI18n } from "@/i18n";
import { useReducedMotion } from "@/components/ui";
import { GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass";
import { curbsideStyle, TILE_STYLE } from "./mapStyle";
import { circlePolygon, isRecent, milesBetween, recencyWeight, type MapRecord } from "./lawsuits";
import { RecordDetails } from "./RecordDetails";

export { TILE_STYLE };
const OC_CENTER: [number, number] = [-117.83, 33.7];
const OC_ZOOM = 9.4;
const HEAT_MAX_ZOOM = 12;
const PINS_MIN_ZOOM = 10;

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const flyMs = () => parseInt(css("--cs-flyto"), 10) || 2000;

export type MapHandle = { focus: (r: MapRecord) => void };

export function MapView({
  records,
  you,
  ready = true,
  onReady,
  onTilesFailed,
  decorative = false,
}: {
  records: MapRecord[];
  you?: [number, number];
  /** False while records are still loading: the fly-to waits so it can frame the nearest pins. */
  ready?: boolean;
  onReady?: (h: MapHandle) => void;
  onTilesFailed?: () => void;
  /** Still backdrop (onboarding): no gestures, no controls, hidden from assistive tech. */
  decorative?: boolean;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const [loaded, setLoaded] = useState(false);
  const byId = useRef(new Map<string, MapRecord>());
  const popup = useRef<maplibregl.Popup | null>(null);
  const popupNode = useRef<HTMLDivElement>(document.createElement("div"));
  const [popupRecord, setPopupRecord] = useState<MapRecord | null>(null);
  const youMarker = useRef<maplibregl.Marker | null>(null);
  const flownTo = useRef<string | null>(null);

  // ---------- Create the map once ----------
  useEffect(() => {
    let dead = false;
    let created: MLMap | null = null;
    void curbsideStyle().then((style) => {
      if (dead || !el.current) return;
      created = create(el.current, style);
    });
    return () => {
      dead = true;
      created?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = (container: HTMLDivElement, style: Awaited<ReturnType<typeof curbsideStyle>>) => {
    const m = new maplibregl.Map({
      container,
      style,
      center: OC_CENTER,
      zoom: decorative ? OC_ZOOM - 0.2 : OC_ZOOM,
      attributionControl: { compact: decorative },
      cooperativeGestures: false,
      interactive: !decorative,
      fadeDuration: 0,
    });
    if (!decorative) {
      // On wide screens the glass panels float over the map's sides: center the map in the open middle.
      const wide = matchMedia("(min-width: 1024px)");
      const pad = () => m.setPadding(wide.matches ? { left: 580, right: 460, top: 0, bottom: 0 } : { left: 0, right: 0, top: 0, bottom: 0 });
      pad();
      wide.addEventListener("change", pad);
      m.on("remove", () => wide.removeEventListener("change", pad));
    }
    m.on("error", (e) => {
      // Tile/style failures: the list view keeps working; tell the user.
      const msg = String((e as { error?: Error }).error?.message ?? "");
      if (/style|tiles|Failed to fetch|NetworkError/i.test(msg)) onTilesFailed?.();
    });
    m.on("load", () => {
      const ink = css("--cs-ink");
      const card = css("--cs-card");
      const recent = css("--cs-recent");
      const recentText = css("--cs-recent-text");
      const older = css("--cs-older");

      m.addSource("heat", { type: "geojson", data: empty() });
      m.addSource("pins", { type: "geojson", data: empty(), cluster: true, clusterMaxZoom: 14, clusterRadius: 48 });
      m.addSource("approx", { type: "geojson", data: empty() });

      m.addLayer({
        id: "heat",
        type: "heatmap",
        source: "heat",
        maxzoom: HEAT_MAX_ZOOM,
        paint: {
          "heatmap-weight": ["get", "w"],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 8, 0.8, 12, 1.6],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 8, 18, 12, 36],
          // Amber ramp only: transparent → amber tint → amber → amber text tone. No red.
          "heatmap-color": [
            "interpolate", ["linear"], ["heatmap-density"],
            0, withAlpha(recent, 0),
            0.2, withAlpha(recent, 0.25),
            0.5, withAlpha(recent, 0.55),
            0.8, recent,
            1, recentText,
          ],
          "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 10, 0.85, HEAT_MAX_ZOOM, 0],
        },
      });

      m.addLayer({
        id: "approx-outline",
        type: "line",
        source: "approx",
        minzoom: PINS_MIN_ZOOM - 1,
        paint: { "line-color": ink, "line-width": 1.5, "line-dasharray": [3, 2.5], "line-opacity": 0.6 },
      });

      m.addLayer({
        id: "clusters",
        type: "circle",
        source: "pins",
        minzoom: PINS_MIN_ZOOM,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": ink,
          "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26],
          "circle-stroke-color": card,
          "circle-stroke-width": 3,
        },
      });
      m.addLayer({
        id: "cluster-count",
        type: "symbol",
        source: "pins",
        minzoom: PINS_MIN_ZOOM,
        filter: ["has", "point_count"],
        layout: { "text-field": ["get", "point_count_abbreviated"], "text-size": 15, "text-font": ["Noto Sans Bold"] },
        paint: { "text-color": card },
      });
      m.addLayer({
        id: "pins",
        type: "circle",
        source: "pins",
        minzoom: PINS_MIN_ZOOM,
        filter: ["!", ["has", "point_count"]],
        paint: {
          // City-precision pins are hollow (approximate); exact ones are filled.
          "circle-color": ["case", ["get", "approx"], card, ["get", "recent"], recent, older],
          "circle-radius": 9,
          "circle-stroke-color": ["case", ["get", "approx"], ["case", ["get", "recent"], recentText, older], ink],
          "circle-stroke-width": ["case", ["get", "approx"], 3, 2],
        },
      });

      m.on("click", "clusters", async (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const src = m.getSource("pins") as GeoJSONSource;
        const zoom = await src.getClusterExpansionZoom(f.properties.cluster_id as number);
        m.easeTo({ center: (f.geometry as { coordinates: [number, number] }).coordinates, zoom, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 500 });
      });
      m.on("click", "pins", (e) => {
        const f = e.features?.[0];
        const r = f && byId.current.get(f.properties.id as string);
        if (r) openPopup(r);
      });
      for (const layer of ["clusters", "pins"]) {
        m.on("mouseenter", layer, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", layer, () => (m.getCanvas().style.cursor = ""));
      }
      setLoaded(true);
    });
    map.current = m;
    return m;
  };

  const openPopup = (r: MapRecord) => {
    const m = map.current;
    if (!m || !r.coords) return;
    popup.current?.remove();
    setPopupRecord(r);
    // Leave room above the pin for the popup card.
    m.easeTo({ center: r.coords, offset: [0, Math.min(180, m.getContainer().clientHeight / 3)], duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 400 });
    popup.current = new maplibregl.Popup({ maxWidth: "400px", focusAfterOpen: true, closeButton: true, className: "cs-popup", offset: 14 })
      .setLngLat(r.coords)
      .setDOMContent(popupNode.current)
      .addTo(m);
    popup.current.on("close", () => setPopupRecord(null));
  };

  // ---------- Feed records into the sources ----------
  useEffect(() => {
    const m = map.current;
    if (!m || !loaded) return;
    byId.current = new Map(records.map((r) => [r.id, r]));
    const pts = records.filter((r) => r.coords);
    const features = pts.map((r) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: r.coords! },
      properties: { id: r.id, w: recencyWeight(r), recent: isRecent(r), approx: r.location_precision === "city" },
    }));
    (m.getSource("heat") as GeoJSONSource).setData({ type: "FeatureCollection", features });
    (m.getSource("pins") as GeoJSONSource).setData({ type: "FeatureCollection", features });
    // One dashed outline per city centroid (several records can share one).
    const centroids = new Map<string, [number, number]>();
    for (const r of pts) if (r.location_precision === "city") centroids.set(r.coords!.join(","), r.coords!);
    (m.getSource("approx") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [...centroids.values()].map((c) => ({
        type: "Feature" as const,
        geometry: { type: "LineString" as const, coordinates: circlePolygon(c, 0.6) },
        properties: {},
      })),
    });
  }, [records, loaded]);

  // ---------- The owner's pin + fly-to ----------
  useEffect(() => {
    const m = map.current;
    if (!m || !loaded) return;
    youMarker.current?.remove();
    youMarker.current = null;
    if (!you || decorative) return;
    const node = document.createElement("div");
    node.className = "cs-you-pin" + (flownTo.current === you.join(",") || reduced ? "" : " is-arriving");
    node.setAttribute("role", "img");
    node.setAttribute("aria-label", t("map.you"));
    node.innerHTML = `<span aria-hidden="true">${escapeHtml(t("map.you"))}</span>`;
    youMarker.current = new maplibregl.Marker({ element: node, anchor: "bottom" }).setLngLat(you).addTo(m);

    const key = you.join(",");
    if (flownTo.current === key || !ready) return;
    flownTo.current = key;
    // Land where the block and the nearest pins are visible.
    const nearest = records
      .filter((r) => r.coords)
      .map((r) => ({ r, d: milesBetween(you, r.coords!) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3)
      .filter((x) => x.d < 3);
    const duration = reduced ? 0 : flyMs();
    if (nearest.length) {
      const b = new maplibregl.LngLatBounds(you, you);
      nearest.forEach((x) => b.extend(x.r.coords!));
      m.fitBounds(b, { padding: 90, maxZoom: 16, duration, essential: false });
    } else {
      m.flyTo({ center: you, zoom: 15, duration, essential: false });
    }
  }, [you?.[0], you?.[1], loaded, records, ready, reduced, t]);

  useEffect(() => {
    onReady?.({
      focus: (r) => {
        const m = map.current;
        if (!m || !r.coords) return;
        m.flyTo({ center: r.coords, zoom: Math.max(m.getZoom(), 15), duration: reduced ? 0 : 1200 });
        m.once("moveend", () => openPopup(r));
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  return (
    <>
      <div
        ref={el}
        className="h-full w-full"
        {...(decorative ? { "aria-hidden": true, inert: true } : { role: "region", "aria-label": t("map.region") })}
      />
      {!decorative && (
        <div className="absolute top-4 right-4 z-10 hidden sm:block lg:top-auto lg:right-[464px] lg:bottom-10">
          <GlassButtonGroup aria-label={t("map.zoom")} orientation="vertical" size="lg" material="clear">
            <GlassButtonGroupItem aria-label={t("map.zoomIn")} onClick={() => map.current?.zoomIn({ duration: reduced ? 0 : 300 })}>
              <ZoomIcon plus />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem aria-label={t("map.zoomOut")} onClick={() => map.current?.zoomOut({ duration: reduced ? 0 : 300 })}>
              <ZoomIcon />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>
      )}
      {popupRecord &&
        createPortal(
          <div className="cs-pop max-h-[min(60vh,560px)] overflow-y-auto p-6 pt-5">
            <RecordDetails r={popupRecord} headingLevel={3} />
          </div>,
          popupNode.current,
        )}
    </>
  );
}

/** "#F5A524" + alpha → rgba(), so heat colors come from the amber token. */
const withAlpha = (hex: string, a: number) => {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
function ZoomIcon({ plus }: { plus?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M5 12h14" />
      {plus && <path d="M12 5v14" />}
    </svg>
  );
}
const empty = () => ({ type: "FeatureCollection" as const, features: [] });
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
