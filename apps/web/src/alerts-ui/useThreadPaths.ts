// Measures each citation chip and its document card, and returns one SVG path per thread.
// Runs in requestAnimationFrame: for a moment after each change (cards are still landing),
// then only on resize and scroll. State is set only when a path really moved, so it stays at 60fps.
import { useEffect, useRef, useState, type RefObject } from "react";

/** `inner` runs from the chip to the card's edge (drawn only when lit, so idle threads never cross the text). */
export type ThreadPath = { key: string; si: number; n: number; d: string; inner?: string; end: [number, number]; mobile: boolean };

const SETTLE_MS = 1100;

export function useThreadPaths(layout: RefObject<HTMLElement | null>, docs: RefObject<HTMLElement | null>, changeKey: string): ThreadPath[] {
  const [paths, setPaths] = useState<ThreadPath[]>([]);
  const last = useRef("");

  useEffect(() => {
    const root = layout.current;
    if (!root) return;
    let raf = 0;
    let until = performance.now() + SETTLE_MS;

    const measure = () => {
      const base = root.getBoundingClientRect();
      const mobile = base.width < 700;
      const card = root.querySelector<HTMLElement>("[data-thread-exit]")?.getBoundingClientRect();
      const exitX = card ? card.right - base.left - 1 : undefined;
      const next: ThreadPath[] = [];
      for (const chip of root.querySelectorAll<HTMLElement>("[data-cite]")) {
        const [si, n] = chip.dataset.cite!.split(":").map(Number) as [number, number];
        const doc = root.querySelector<HTMLElement>(`[data-doc="${n}"]`);
        if (!doc) continue;
        const a = chip.getBoundingClientRect();
        const b = doc.getBoundingClientRect();
        if (!b.width) continue;
        const ax = a.left - base.left, ay = a.top - base.top, bx = b.left - base.left, by = b.top - base.top;
        let d: string;
        let end: [number, number];
        let inner: string | undefined;
        if (bx >= ax + a.width + 16) {
          // Doc to the right: run straight out of the card from the chip, then curve to the doc's header line.
          const cx = ax + a.width + 2, sy = ay + a.height / 2;
          const sx = exitX !== undefined && exitX > cx && exitX < bx ? exitX : cx;
          if (sx > cx) inner = `M${cx},${sy} H${sx}`;
          end = [bx - 2, by + Math.min(30, b.height / 2)];
          const k = Math.max(40, (end[0] - sx) * 0.55);
          d = `M${sx},${sy} C${sx + k},${sy} ${end[0] - k},${end[1]} ${end[0]},${end[1]}`;
        } else {
          // Doc below (phones): drop down from the chip to the doc's top edge.
          const below = by > ay;
          const sx = ax + a.width / 2, sy = below ? ay + a.height + 2 : ay - 2;
          end = [bx + Math.min(b.width / 2, 40), below ? by - 2 : by + b.height + 2];
          const k = Math.max(30, Math.abs(end[1] - sy) * 0.5) * (below ? 1 : -1);
          d = `M${sx},${sy} C${sx},${sy + k} ${end[0]},${end[1] - k} ${end[0]},${end[1]}`;
        }
        next.push({ key: `${si}-${n}`, si, n, d, inner, end, mobile });
      }
      const sig = next.map((p) => p.d + (p.inner ?? "")).join("|");
      if (sig !== last.current) {
        last.current = sig;
        setPaths(next);
      }
    };

    const loop = () => {
      measure();
      raf = performance.now() < until ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => {
      until = Math.max(until, performance.now() + 120);
      if (!raf) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const ro = new ResizeObserver(kick);
    ro.observe(root);
    const scroller = docs.current;
    scroller?.addEventListener("scroll", kick, { passive: true });
    // Hover lifts a document by a few pixels: follow it while it moves.
    const onTransition = () => {
      until = Math.max(until, performance.now() + 550);
      if (!raf) raf = requestAnimationFrame(loop);
    };
    root.addEventListener("transitionrun", onTransition);
    window.addEventListener("resize", kick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      scroller?.removeEventListener("scroll", kick);
      root.removeEventListener("transitionrun", onTransition);
      window.removeEventListener("resize", kick);
    };
  }, [layout, docs, changeKey]);

  return paths;
}
