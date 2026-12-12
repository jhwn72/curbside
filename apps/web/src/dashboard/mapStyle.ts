// The basemap: OpenFreeMap "positron" (https://openfreemap.org: free, no key, no usage limits,
// commercial use allowed), recolored to the Curbside palette at load (DESIGN.md 2). Only paint
// colors change; layers, sources and the attribution ("OpenFreeMap © OpenMapTiles Data from
// OpenStreetMap") stay as the provider ships them. If the fetch fails, the caller falls back to the URL.
import type { StyleSpecification } from "maplibre-gl";

export const TILE_STYLE = "https://tiles.openfreemap.org/styles/positron";

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

let cached: Promise<StyleSpecification | string> | null = null;

/** The recolored style, fetched once per page. Resolves to the plain URL if anything goes wrong. */
export function curbsideStyle(): Promise<StyleSpecification | string> {
  cached ??= fetch(TILE_STYLE)
    .then((r) => (r.ok ? (r.json() as Promise<StyleSpecification>) : Promise.reject(new Error(String(r.status)))))
    .then(recolor)
    .catch(() => TILE_STYLE);
  return cached;
}

function recolor(style: StyleSpecification): StyleSpecification {
  const land = css("--cs-map-land");
  const deep = css("--cs-map-land-deep");
  const water = css("--cs-map-water");
  const road = css("--cs-map-road");
  const casing = css("--cs-map-road-casing");
  const label = css("--cs-map-label");
  const ink = css("--cs-ink-soft");

  const paint = (id: string) => {
    const l = style.layers.find((x) => x.id === id) as { paint?: Record<string, unknown> } | undefined;
    if (l) l.paint ??= {};
    return l?.paint;
  };
  const set = (pred: (id: string, type: string) => boolean, key: string, value: unknown) => {
    for (const l of style.layers as { id: string; type: string; paint?: Record<string, unknown> }[]) {
      if (pred(l.id, l.type)) {
        l.paint ??= {};
        l.paint[key] = value;
      }
    }
  };

  const bg = paint("background");
  if (bg) bg["background-color"] = land;
  set((id) => id === "park" || id === "landcover_wood", "fill-color", deep);
  set((id) => id === "landuse_residential", "fill-color", land);
  set((id) => id === "water", "fill-color", water);
  set((id) => id === "waterway", "line-color", water);
  set((id) => id === "building", "fill-color", deep);
  set((id) => id === "building", "fill-outline-color", casing);
  set((id) => id === "road_area_pier", "fill-color", land);
  set((id) => id === "road_pier", "line-color", land);
  // Roads: card-colored on a warm casing; minor roads and rails in the casing tone.
  set((id, t) => t === "line" && /casing/.test(id), "line-color", casing);
  set((id, t) => t === "line" && /(major|motorway)_(inner|bridge_inner)$|motorway_bridge_inner|aeroway-runway$/.test(id), "line-color", road);
  set((id, t) => t === "line" && /subtle|highway_minor|highway_path|taxiway|tunnel_motorway_inner/.test(id), "line-color", casing);
  set((id, t) => t === "line" && /^railway/.test(id) && !/dashline/.test(id), "line-color", casing);
  set((id, t) => t === "line" && /dashline/.test(id), "line-color", land);
  set((id, t) => t === "line" && /^boundary/.test(id), "line-color", casing);
  // Labels: muted navy with a paper halo. Place names a step darker so cities read first.
  set((_, t) => t === "symbol", "text-color", label);
  set((_, t) => t === "symbol", "text-halo-color", land);
  set((id) => /^label_(city|town)/.test(id), "text-color", ink);
  return style;
}
