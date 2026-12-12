// The real basemap the app uses (OpenFreeMap positron, recolored by the app's own mapStyle.ts),
// driven frame by frame: each frame sets the camera and waits until MapLibre has drawn it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { continueRender, delayRender } from "remotion";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { curbsideStyle } from "./mapStyle";

export type Camera = { lng: number; lat: number; zoom: number; bearing?: number; pitch?: number };

export function MapBackdrop({ camera, width, height }: { camera: Camera; width: number; height: number }) {
  const el = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [boot] = useState(() => delayRender("map style + first tiles", { timeoutInMilliseconds: 60000 }));

  useEffect(() => {
    let m: maplibregl.Map | null = null;
    curbsideStyle().then((style) => {
      m = new maplibregl.Map({
        container: el.current!,
        style,
        center: [camera.lng, camera.lat],
        zoom: camera.zoom,
        interactive: false,
        attributionControl: false,
        fadeDuration: 0,
        pixelRatio: 2,
        canvasContextAttributes: { preserveDrawingBuffer: true },
      });
      m.once("idle", () => {
        setMap(m);
        continueRender(boot);
      });
    });
    return () => m?.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (!map) return;
    const h = delayRender("map frame", { timeoutInMilliseconds: 30000 });
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        continueRender(h);
      }
    };
    map.jumpTo({ center: [camera.lng, camera.lat], zoom: camera.zoom, bearing: camera.bearing ?? 0, pitch: camera.pitch ?? 0 });
    if (map.loaded() && !map.isMoving()) {
      map.once("idle", finish);
      map.triggerRepaint();
      setTimeout(() => map.loaded() && finish(), 1500);
    } else {
      map.once("idle", finish);
    }
  }, [map, camera.lng, camera.lat, camera.zoom, camera.bearing, camera.pitch]);

  return <div ref={el} style={{ position: "absolute", inset: 0, width, height }} />;
}
