// The landing's night basemap: the same OpenFreeMap "positron" style the app uses (no key, free,
// commercial use allowed), recolored to the night tokens in landing.css. Only paint changes, plus
// one fill-extrusion layer that raises the vector tiles' own buildings for the dive into the block.
// Sources and the attribution ("OpenFreeMap © OpenMapTiles Data from OpenStreetMap") stay as shipped.
import type { StyleSpecification, LayerSpecification } from "maplibre-gl";
import { TILE_STYLE } from "@/dashboard/mapStyle";

const css = (el: Element, name: string) => getComputedStyle(el).getPropertyValue(name).trim();

export function nightStyle(root: Element): Promise<StyleSpecification | string> {
  return fetch(TILE_STYLE)
    .then((r) => (r.ok ? (r.json() as Promise<StyleSpecification>) : Promise.reject(new Error(String(r.status)))))
    .then((s) => recolor(s, root))
    .catch(() => TILE_STYLE);
}

function recolor(style: StyleSpecification, root: Element): StyleSpecification {
  const v = (n: string) => css(root, `--cs-night-${n}`);
  const land = v("land");
  const water = v("water");
  const road = v("road");
  const major = v("road-major");
  const label = v("label");
  const building = v("building");

  type L = { id: string; type: string; paint?: Record<string, unknown>; layout?: Record<string, unknown> };
  const layers = style.layers as unknown as L[];
  const set = (pred: (id: string, type: string) => boolean, key: string, value: unknown) => {
    for (const l of layers) if (pred(l.id, l.type)) (l.paint ??= {})[key] = value;
  };

  set((id) => id === "background", "background-color", land);
  set((_, t) => t === "fill", "fill-color", land);
  set((id) => /park|wood|landcover/.test(id), "fill-color", land);
  set((id) => id === "water", "fill-color", water);
  set((id) => id === "waterway", "line-color", water);
  set((id) => id === "building", "fill-color", building);
  set((id) => id === "building", "fill-outline-color", building);
  set((_, t) => t === "line", "line-color", road);
  set((id, t) => t === "line" && /(major|motorway|trunk|primary)/.test(id) && !/casing/.test(id), "line-color", major);
  set((id, t) => t === "line" && /casing/.test(id), "line-color", land);
  set((id, t) => t === "line" && /^boundary/.test(id), "line-color", road);
  // Labels: quiet. Street names and POIs are hidden at county scale; city names stay faint.
  set((_, t) => t === "symbol", "text-color", label);
  set((_, t) => t === "symbol", "text-halo-color", land);
  set((_, t) => t === "symbol", "text-halo-width", 1.2);
  for (const l of layers) {
    if (l.type === "symbol" && /poi|housenumber|highway-shield|road_shield|airport|transit|rail|village|suburb|other|state|country|continent|water_name/.test(l.id)) {
      (l.layout ??= {}).visibility = "none";
    }
  }

  // 3D buildings from the same vector tiles (OpenMapTiles "building": render_height / render_min_height).
  const extrude: LayerSpecification = {
    id: "cs-buildings",
    type: "fill-extrusion",
    source: "openmaptiles",
    "source-layer": "building",
    minzoom: 13.5,
    paint: {
      "fill-extrusion-color": building,
      "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
      "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
      "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 13.5, 0, 15, 0.92],
      "fill-extrusion-vertical-gradient": true,
    },
  };
  const firstSymbol = layers.findIndex((l) => l.type === "symbol");
  (style.layers as LayerSpecification[]).splice(firstSymbol < 0 ? style.layers.length : firstSymbol, 0, extrude);
  return style;
}
