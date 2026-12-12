// Landing hero: "The Radar". A night map of Orange County; a slow sweep turns from the owner's
// address (or, before onboarding, a real example location) and lights each REAL lawsuit from
// /v1/map/lawsuits as it passes; the counter ticks to the real number in range. A notification
// built from the newest record's own fields slides in. Scrolling (or "See the street") dives the
// camera into the block with the tiles' own buildings extruded; the CTA warms night into dawn and
// hands over to onboarding.
//
// Performance: one WebGL map + one 2D canvas, no per-pin DOM; text is moved with direct style
// writes in a rAF, not React renders. Low-power/phones get a lighter pass (fewer slices, lower
// pixel ratio, no idle drift). Reduced motion: still map, pins lit, counter at its final value.
import "./landing.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { type Map as MLMap, type GeoJSONSource } from "maplibre-gl";
import { BRAND } from "@curbside/shared";
import { formatDate, useI18n } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { useReducedMotion } from "@/components/ui";
import { GlassCounter } from "@/components/liquid-glass";
import { fetchLawsuits, type MapRecord } from "@/dashboard/lawsuits";
import type { PartialProfile } from "@/onboarding/extract";
import { nightStyle } from "./nightStyle";
import { Radar, bearingTo, miles, type Blip, type LngLat } from "./radar";
import { landingT } from "./strings";

/** Westminster Civic Center, 8200 Westminster Blvd: the example center before onboarding. */
const EXAMPLE_CENTER: LngLat = [-117.9937, 33.7513];
const PERIOD_MS = 7000;
const EARTH = 40075016.686;

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpAngle = (a: number, b: number, k: number) => a + ((((b - a) % 360) + 540) % 360 - 180) * k;

function isLowPower() {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (
    innerWidth < 768 ||
    (nav.hardwareConcurrency ?? 8) <= 4 ||
    (nav.deviceMemory ?? 8) <= 4 ||
    nav.connection?.saveData === true
  );
}
function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
/** Resolves a CSS color (incl. color-mix and var()) to rgb() the 2D canvas can use. */
function resolveColor(root: HTMLElement, value: string) {
  const el = document.createElement("span");
  el.style.color = value;
  el.style.display = "none";
  root.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return c;
}

type Footprint = { type: "Polygon"; coordinates: number[][][] };
function inRing(pt: LngLat, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** The one polygon of a (multi)polygon that contains the point, or null. */
function footprintAt(g: { type: string; coordinates?: unknown }, pt: LngLat): Footprint | null {
  const polys = g.type === "Polygon" ? [g.coordinates as number[][][]] : g.type === "MultiPolygon" ? (g.coordinates as number[][][][]) : [];
  const hit = polys.find((p) => p[0] && inRing(pt, p[0]));
  return hit ? { type: "Polygon", coordinates: hit } : null;
}

type Props = {
  profile: PartialProfile;
  /** Called when the dawn has covered the screen: go to onboarding. */
  onEnter: () => void;
};

export default function Landing({ profile, onEnter }: Props) {
  const { t: tApp, locale } = useI18n();
  const t = useMemo(() => landingT(locale), [locale]);
  const reduced = useReducedMotion();
  const [lite] = useState(isLowPower);
  const [webgl] = useState(hasWebGL);

  const [records, setRecords] = useState<MapRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [lit, setLit] = useState(0);
  const [turned, setTurned] = useState(false);
  const [dawn, setDawn] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const mapEl = useRef<HTMLDivElement>(null);
  const canvasEl = useRef<HTMLCanvasElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const blockRef = useRef<HTMLDivElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  const owner = typeof profile.lat === "number" && typeof profile.lng === "number";
  const center: LngLat = owner ? [profile.lng!, profile.lat!] : EXAMPLE_CENTER;
  const place = owner ? t("placeYou") : t("placeExample");

  useEffect(() => {
    let live = true;
    fetchLawsuits(365).then((r) => {
      if (!live) return;
      if (r.state === "ok") setRecords(r.data.filter((x) => x.coords));
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, []);

  // Everything about the records relative to the center, computed once.
  const scene = useMemo(() => {
    if (!records) return null;
    const withDist = records.map((r) => ({ r, d: miles(center, r.coords as LngLat) }));
    const far = Math.max(5, ...withDist.map((x) => x.d));
    const range = Math.min(40, Math.ceil(far / 5) * 5);
    const inRange = withDist.filter((x) => x.d <= range);
    const newest = [...inRange].sort((a, b) => (b.r.filed_date ?? "").localeCompare(a.r.filed_date ?? ""))[0];
    const exact = inRange.filter((x) => x.r.location_precision !== "city").sort((a, b) => a.d - b.d);
    const nearest = exact[0];
    const withinMile = exact.filter((x) => x.d <= 1).length;
    return { inRange, range, newest, nearest, withinMile };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, center[0], center[1]]);

  const fmtMiles = (d: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(d);
  const typeLabel = (r: MapRecord) => tApp(`bt.${r.business_type}` as MessageKey);

  // ---- Map, radar and the scroll-driven dive --------------------------------------------------
  useEffect(() => {
    if (!scene || !webgl || !mapEl.current || !canvasEl.current || !rootRef.current) return;
    const root = rootRef.current;
    let disposed = false;
    let map: MLMap | null = null;
    let radar: Radar | null = null;
    let raf = 0;

    const wide = () => innerWidth >= 900;
    const minDim = () => (wide() ? Math.min(innerWidth * 0.58, innerHeight) : Math.min(innerWidth, innerHeight * 0.6));
    // Keep the radar in the open part of the screen: right of the headline on wide screens,
    // between the headline and the counter on phones.
    const countyPad = () =>
      wide()
        ? { left: innerWidth * 0.42, top: innerHeight * 0.06, right: 0, bottom: 0 }
        : { top: innerHeight * 0.4, bottom: innerHeight * 0.3, left: 0, right: 0 };
    const blockPad = () =>
      wide()
        ? { left: innerWidth * 0.3, top: 0, right: 0, bottom: innerHeight * 0.08 }
        : { top: 0, bottom: innerHeight * 0.36, left: 0, right: 0 };
    const mixPad = (e: number) => {
      const a = countyPad();
      const b = blockPad();
      return { left: lerp(a.left, b.left, e), right: 0, top: lerp(a.top, b.top, e), bottom: lerp(a.bottom, b.bottom, e) };
    };
    // Zoom that fits the radar's range in the view (512 px tiles).
    const countyZoom = () => {
      const mpp0 = (EARTH * Math.cos((center[1] * Math.PI) / 180)) / 512;
      const rangePx = (scene.range * 1609.34) / mpp0;
      return Math.log2((minDim() * 0.6) / rangePx);
    };
    const n = scene.nearest;
    const toward = n && n.d <= 1.5 ? (n.r.coords as LngLat) : null;
    const county = { center, zoom: countyZoom(), pitch: lite ? 38 : 52, bearing: -12 };
    const block = {
      center: toward ? ([lerp(center[0], toward[0], 0.45), lerp(center[1], toward[1], 0.45)] as LngLat) : center,
      zoom: innerWidth < 768 ? 15 : 15.6,
      pitch: lite ? 55 : 64,
      bearing: toward ? (bearingTo(center, toward) * 180) / Math.PI : 20,
    };

    nightStyle(root).then((style) => {
      if (disposed || !mapEl.current) return;
      map = new maplibregl.Map({
        container: mapEl.current,
        style,
        center: county.center,
        zoom: county.zoom,
        pitch: county.pitch,
        bearing: county.bearing,
        interactive: false,
        attributionControl: { compact: true },
        pixelRatio: Math.min(devicePixelRatio || 1, lite ? 1.25 : 2),
        fadeDuration: 0,
        maxPitch: 70,
      });
      const m = map;
      const pal = {
        you: resolveColor(root, "var(--cs-you)"),
        youGlow: resolveColor(root, "var(--cs-you-glow)"),
        recent: resolveColor(root, "var(--cs-recent-glow)"),
        beam: resolveColor(root, "var(--cs-you-glow)"),
        ring: resolveColor(root, "var(--cs-night-line)"),
        ringLabel: resolveColor(root, "var(--cs-night-ink-muted)"),
        text: resolveColor(root, "var(--cs-night-text)"),
        textSoft: resolveColor(root, "var(--cs-night-text-soft)"),
      };
      const blips: Blip[] = scene.inRange.map(({ r, d }) => ({
        id: r.id,
        at: r.coords as LngLat,
        miles: d,
        bearing: bearingTo(center, r.coords as LngLat),
        approximate: r.location_precision === "city",
        hitAt: -Infinity,
        litAt: -Infinity,
        label: [r.business_name, t("sued", { date: formatDate(r.filed_date, locale) ?? "" })],
      }));

      m.on("load", () => {
        if (disposed || !canvasEl.current) return;
        radar = new Radar({
          map: m,
          canvas: canvasEl.current,
          center,
          rangeMiles: scene.range,
          blips,
          palette: pal,
          periodMs: PERIOD_MS,
          lite,
          centerLabel: owner ? t("you") : t("youExample"),
          onIgnite: setLit,
          onFirstTurn: () => setTurned(true),
        });
        radar.still = reduced;
        radar.run();
        m.on("render", () => radar?.still && radar.draw());
        m.addSource("cs-lit", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        m.addLayer({
          id: "cs-lit",
          type: "fill-extrusion",
          source: "cs-lit",
          paint: {
            "fill-extrusion-color": pal.recent,
            "fill-extrusion-height": ["+", ["coalesce", ["get", "render_height"], 8], 0.6],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-opacity": 0.9,
          },
        });
        loop(performance.now());
      });

      // Light the actual building at each sued address once we're down in the block.
      let litDone = false;
      const lightBuildings = () => {
        if (litDone || !m.getLayer("cs-buildings")) return;
        const feats: { type: "Feature"; geometry: Footprint; properties: Record<string, unknown> }[] = [];
        for (const b of blips) {
          if (b.approximate) continue;
          const p = m.project(b.at);
          if (p.x < 0 || p.y < 0 || p.x > innerWidth || p.y > innerHeight) continue;
          const hit = m.queryRenderedFeatures([p.x, p.y], { layers: ["cs-buildings"] })[0];
          // Tiles can carry many buildings in one multipolygon: keep only the footprint at the address.
          const poly = hit && footprintAt(hit.geometry, b.at);
          if (poly) feats.push({ type: "Feature", geometry: poly, properties: hit.properties });
        }
        if (feats.length) {
          (m.getSource("cs-lit") as GeoJSONSource).setData({ type: "FeatureCollection", features: feats } as Parameters<GeoJSONSource["setData"]>[0]);
          litDone = true;
        }
      };

      // Scroll progress → camera. Smoothed so wheel steps glide.
      let target = 0;
      let shown = -1;
      const readScroll = () => {
        const tr = trackRef.current;
        if (!tr) return;
        const r = tr.getBoundingClientRect();
        target = clamp01(-r.top / Math.max(1, r.height - innerHeight));
      };
      readScroll();
      addEventListener("scroll", readScroll, { passive: true });
      const onResize = () => {
        county.zoom = countyZoom();
        radar?.resize();
        shown = -1;
      };
      addEventListener("resize", onResize);

      const t0 = performance.now();
      const loop = (now: number) => {
        if (disposed) return;
        const p = reduced ? (target > 0.5 ? 1 : 0) : shown < 0 ? target : lerp(shown, target, 0.09);
        const moving = Math.abs(p - shown) > 0.0005;
        const drift = reduced || lite ? 0 : 5 * Math.sin((now - t0) / 9000) * (1 - p);
        if (moving || drift) {
          shown = p;
          const e = ease(p);
          m.jumpTo({
            center: [lerp(county.center[0], block.center[0], e), lerp(county.center[1], block.center[1], e)],
            zoom: lerp(county.zoom, block.zoom, e),
            pitch: lerp(county.pitch, block.pitch, e),
            bearing: lerpAngle(county.bearing + drift, block.bearing, e),
            padding: mixPad(e),
          });
          if (radar) radar.dive = e;
          if (heroRef.current) {
            const k = clamp01(1 - p * 2.6);
            heroRef.current.style.opacity = String(k);
            heroRef.current.style.transform = `translateY(${-40 * (1 - k)}px)`;
            heroRef.current.style.filter = k < 1 ? `blur(${(1 - k) * 8}px)` : "";
            heroRef.current.style.visibility = k <= 0.01 ? "hidden" : "visible";
          }
          if (alertRef.current) alertRef.current.style.opacity = String(clamp01(1 - p * 3));
          if (blockRef.current) {
            const k = clamp01((p - 0.7) / 0.25);
            blockRef.current.style.opacity = String(k);
            blockRef.current.style.transform = `translateY(${24 * (1 - k)}px)`;
            blockRef.current.style.visibility = k <= 0.01 ? "hidden" : "visible";
          }
          if (e > 0.97) m.once("idle", lightBuildings);
        }
        raf = requestAnimationFrame(loop);
      };

      cleanupFns.push(() => {
        removeEventListener("scroll", readScroll);
        removeEventListener("resize", onResize);
      });
    });

    const cleanupFns: (() => void)[] = [];
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      radar?.stop();
      cleanupFns.forEach((f) => f());
      map?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, webgl, lite, reduced, owner, locale]);

  const enter = () => {
    if (dawn) return;
    setDawn(true);
    // Hand over once the paper ground covers the screen (--cs-dawn-dur, or the calm 400 ms fade).
    const ms = reduced ? 400 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--cs-dawn-dur")) || 1600;
    setTimeout(onEnter, ms);
  };
  const toStreet = () => {
    const tr = trackRef.current;
    if (!tr) return;
    scrollTo({ top: tr.offsetTop + tr.offsetHeight - innerHeight, behavior: reduced ? "auto" : "smooth" });
  };

  const total = scene?.inRange.length ?? 0;
  const newest = scene?.newest?.r;
  const blockLine = !scene
    ? ""
    : scene.withinMile > 1
      ? t("blockNear", { n: scene.withinMile, place })
      : scene.withinMile === 1
        ? t("blockNearOne", { place })
        : scene.nearest
          ? t("blockFar", { place, d: fmtMiles(scene.nearest.d) })
          : "";

  return (
    <div ref={rootRef} className="cs-night">
      <div ref={trackRef} style={{ height: webgl && !failed ? "260svh" : "100svh" }}>
        <div className="sticky top-0 h-[100svh] overflow-hidden">
          {/* The map and the radar are pictures; the same facts are in the text. */}
          <div aria-hidden="true" className="absolute inset-0">
            {/* Inline position: maplibre-gl.css sets .maplibregl-map to relative. */}
            <div ref={mapEl} style={{ position: "absolute", inset: 0 }} />
            <canvas ref={canvasEl} className="pointer-events-none absolute inset-0 h-full w-full" />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(120% 80% at 60% 50%, transparent 40%, color-mix(in oklab, var(--cs-night) 80%, transparent) 100%), linear-gradient(90deg, color-mix(in oklab, var(--cs-night) 82%, transparent) 0%, color-mix(in oklab, var(--cs-night) 50%, transparent) 34%, transparent 55%), linear-gradient(180deg, color-mix(in oklab, var(--cs-night) 80%, transparent) 0%, transparent 24%, transparent 72%, color-mix(in oklab, var(--cs-night) 80%, transparent) 100%)",
              }}
            />
          </div>
          <p className="sr-only">{t("mapLabel")}</p>

          <header className="relative z-10 flex items-center gap-4 px-5 pt-5 sm:px-8 sm:pt-6">
            <span className="mr-auto text-[20px] font-medium tracking-tight" style={{ color: "var(--cs-night-text)" }}>
              {BRAND.name}
            </span>
          </header>

          {/* Hero */}
          <div ref={heroRef} className="relative z-10 flex h-[calc(100%-72px)] flex-col justify-between px-5 pb-6 sm:px-8 sm:pb-10">
            <div className="max-w-[46rem] pt-[7vh] sm:pt-[10vh]">
              <p className="cs-night-eyebrow cs-night-in" style={{ ["--i" as string]: 0 }}>
                {t("eyebrow")}
              </p>
              <h1 className="cs-night-title cs-night-in mt-4" style={{ ["--i" as string]: 1 }}>
                {t("title")}
              </h1>
              <p className="cs-night-lede cs-night-in mt-5 hidden sm:block" style={{ ["--i" as string]: 2 }}>
                {t("lede")}
              </p>
              <div className="cs-night-in mt-7 flex flex-wrap items-center gap-x-6 gap-y-2" style={{ ["--i" as string]: 3 }}>
                <button type="button" className="cs-night-cta" onClick={enter}>
                  {t("cta")}
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </button>
                {webgl && !failed && (
                  <button type="button" className="cs-night-link" onClick={toStreet}>
                    {t("scroll")}
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <path d="M12 5v14M6 13l6 6 6-6" />
                    </svg>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col-reverse items-start gap-5 sm:flex-row sm:items-end sm:justify-between">
              {/* Notification from the newest real record */}
              <div ref={alertRef} className="w-full sm:w-auto">
                {newest && turned && scene?.newest && (
                  <div className="cs-night-card cs-night-alert w-full p-4 sm:max-w-[26rem] sm:p-5" role="status">
                    <p className="flex items-center gap-2 text-[13px] font-medium uppercase tracking-[.12em]" style={{ color: "var(--cs-recent-glow)" }}>
                      <span className="cs-night-dot" style={{ background: "var(--cs-recent-glow)", boxShadow: "0 0 12px var(--cs-recent-glow)" }} />
                      {t("alertEyebrow", { d: fmtMiles(scene.newest.d) })}
                    </p>
                    <p className="mt-2 text-[17px] leading-snug sm:text-[18px]" style={{ color: "var(--cs-night-text)" }}>
                      {t("alertLine", { type: typeLabel(newest), city: newest.city, date: formatDate(newest.filed_date, locale) ?? "" })}
                    </p>
                    <p className="mt-1 text-[15px]" style={{ color: "var(--cs-night-text-soft)" }}>
                      {newest.business_name}
                      {newest.court && newest.case_number ? (
                        <span className="hidden sm:inline"> · {t("alertCase", { court: newest.court, case: newest.case_number })}</span>
                      ) : null}
                    </p>
                    {newest.issues.length > 0 && (
                      <p className="mt-3 flex flex-wrap gap-1.5">
                        {newest.issues.map((i) => (
                          <span key={i} className="cs-night-chip">
                            {tApp(`is.${i}` as MessageKey)}
                          </span>
                        ))}
                      </p>
                    )}
                    {newest.sources?.[0]?.url && (
                      <a
                        href={newest.sources[0].url}
                        target="_blank"
                        rel="noreferrer"
                        className="cs-night-link mt-1 text-[15px]"
                      >
                        {t("alertSource")} · {newest.sources[0].publisher}
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* Counter: ticks up as the beam lights each real suit */}
              <div className="flex items-center gap-4 sm:block sm:text-right">
                {scene ? (
                  <>
                    <p className="cs-night-figure tabular-nums" aria-hidden="true">
                      <GlassCounter value={lit} locales={locale} />
                    </p>
                    <p className="max-w-[19rem] text-[15px] leading-snug sm:mt-2 sm:ml-auto" style={{ color: "var(--cs-night-text-soft)" }} aria-hidden="true">
                      {t("countLabel", { r: scene.range, place })}
                    </p>
                    <p className="sr-only">{t("countSr", { n: total, r: scene.range, place })}</p>
                  </>
                ) : (
                  <p className="text-[15px]" style={{ color: "var(--cs-night-text-soft)" }} role="status">
                    {failed ? t("apiDown") : t("loading")}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Down in the block */}
          <div
            ref={blockRef}
            className="absolute inset-x-0 bottom-0 z-10 px-5 pb-8 sm:px-8 sm:pb-12"
            style={{ opacity: 0, visibility: "hidden" }}
          >
            <div className="cs-night-card max-w-[30rem] p-5 sm:p-6">
              <h2 className="text-[28px] font-light tracking-tight sm:text-[34px]" style={{ color: "var(--cs-night-text)" }}>
                {t("blockTitle")}
              </h2>
              {blockLine && (
                <p className="mt-2 text-[17px] leading-relaxed" style={{ color: "var(--cs-night-text-soft)" }}>
                  {blockLine}
                </p>
              )}
              <ul className="mt-4 flex flex-col gap-2 text-[15px]" style={{ color: "var(--cs-night-text-soft)" }}>
                <li className="flex items-center gap-2.5">
                  <span className="cs-night-dot" style={{ background: "var(--cs-you-glow)", boxShadow: "0 0 10px var(--cs-you-glow)" }} />
                  {owner ? t("you") : `${t("youExample")}: ${t("placeExample")}`}
                </li>
                <li className="flex items-center gap-2.5">
                  <span className="cs-night-dot" style={{ background: "var(--cs-recent-glow)", boxShadow: "0 0 10px var(--cs-recent-glow)" }} />
                  {t("legendRecent")}
                </li>
              </ul>
              <button type="button" className="cs-night-cta mt-5" onClick={enter}>
                {t("cta")}
              </button>
            </div>
          </div>
        </div>
      </div>
      {dawn && <div className="cs-dawn" aria-hidden="true" />}
    </div>
  );
}
