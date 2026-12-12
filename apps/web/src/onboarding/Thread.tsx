// A fine glowing thread from a profile tile back to the phrase it came from, drawn while the
// tile is hovered or focused. Decorative (aria-hidden): the tile's own "From what you said"
// chip carries the same information as text.
import { useEffect, useState } from "react";
import { quoteRects } from "./SourceText";

type Geo = { d: string; a: [number, number]; b: [number, number] };

export function Thread({ source, quoteKey, tile }: { source: HTMLElement | null; quoteKey: string; tile: HTMLElement | undefined }) {
  const [geo, setGeo] = useState<Geo | null>(null);

  useEffect(() => {
    if (!source || !tile) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const rects = quoteRects(source, quoteKey);
      const t = tile.getBoundingClientRect();
      if (!rects.length) return setGeo(null);
      const vis = (r: DOMRect) => r.bottom > 0 && r.top < innerHeight;
      if (!vis(t)) return setGeo(null);
      const sideBySide = t.left > Math.max(...rects.map((r) => r.right)) - 4;
      let a: [number, number];
      let b: [number, number];
      if (sideBySide) {
        const q = rects.reduce((m, r) => (r.right > m.right ? r : m));
        a = [q.right + 3, q.top + q.height / 2];
        b = [t.left - 3, t.top + 30];
        const mx = (a[0] + b[0]) / 2;
        setGeo({ d: `M${a[0]},${a[1]} C${mx},${a[1]} ${mx},${b[1]} ${b[0]},${b[1]}`, a, b });
      } else {
        const q = rects[rects.length - 1];
        a = [q.left + Math.min(q.width / 2, 60), q.bottom + 3];
        b = [t.left + 32, t.top - 3];
        if (!vis(q)) return setGeo(null);
        const my = (a[1] + b[1]) / 2;
        setGeo({ d: `M${a[0]},${a[1]} C${a[0]},${my} ${b[0]},${my} ${b[0]},${b[1]}`, a, b });
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    addEventListener("scroll", schedule, { passive: true, capture: true });
    addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("scroll", schedule, { capture: true });
      removeEventListener("resize", schedule);
    };
  }, [source, quoteKey, tile]);

  if (!geo) return null;
  return (
    <svg aria-hidden="true" className="cs-thread pointer-events-none fixed inset-0 z-40 h-full w-full overflow-visible">
      <path d={geo.d} pathLength={1} className="cs-thread-glow" />
      <path d={geo.d} pathLength={1} className="cs-thread-core" />
      <circle cx={geo.a[0]} cy={geo.a[1]} r={3} className="cs-thread-end" />
      <circle cx={geo.b[0]} cy={geo.b[1]} r={3} className="cs-thread-end" />
    </svg>
  );
}
