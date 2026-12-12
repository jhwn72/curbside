// A single glowing line that answers the owner: it swells with the real mic level while they
// talk, and ripples with their typing. Still and flat when nothing is happening.
// Canvas + rAF; the loop sleeps when the line is flat. Reduced motion: a still line.
import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "@/design/motion";
import type { VoiceLevel } from "./useVoiceLevel";

export function Waveform({ level, listening, className }: { level: VoiceLevel; listening: boolean; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const listeningRef = useRef(listening);
  listeningRef.current = listening;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const g = el.getContext("2d");
    if (!g) return;
    const css = getComputedStyle(el);
    const core = css.getPropertyValue("--cs-you").trim() || "#0F766E";
    const glow = css.getPropertyValue("--cs-you-glow").trim() || "#2DD4BF";
    const calm = prefersReducedMotion();

    let raf = 0;
    let running = false;
    let t = 0;
    let amp = 0; // what is drawn, eased toward the target
    let w = 0;
    let h = 0;

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = el.clientWidth;
      h = el.clientHeight;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = () => {
      g.clearRect(0, 0, w, h);
      const mid = h / 2;
      const lines = [
        { a: 1, f: 1.6, s: 1, width: 2, alpha: 1 },
        { a: 0.6, f: 2.3, s: -1.3, width: 1.25, alpha: 0.55 },
        { a: 0.35, f: 3.1, s: 1.7, width: 1, alpha: 0.35 },
      ];
      for (const [i, ln] of lines.entries()) {
        if (i > 0 && amp < 0.02) break; // flat: one hairline
        g.beginPath();
        for (let x = 0; x <= w; x += 3) {
          const u = x / w;
          const env = Math.pow(Math.sin(Math.PI * u), 2); // calm at the ends, full in the middle
          const y = mid + Math.sin(u * Math.PI * 2 * ln.f + t * ln.s * 3) * env * amp * ln.a * (h * 0.42);
          if (x === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.globalAlpha = (amp < 0.02 ? 0.55 : 1) * ln.alpha;
        g.lineWidth = ln.width;
        g.strokeStyle = i === 0 ? core : glow;
        g.shadowColor = glow;
        g.shadowBlur = i === 0 ? 6 + amp * 14 : 0;
        g.stroke();
      }
      g.globalAlpha = 1;
    };

    const frame = () => {
      const lv = level;
      lv.typing.current *= 0.94;
      const target = Math.max(lv.mic.current, lv.typing.current * 0.7, listeningRef.current ? 0.06 : 0);
      amp += (target - amp) * 0.18;
      t += 0.016 * (1 + amp * 2.5);
      draw();
      if (amp < 0.004 && lv.typing.current < 0.004 && !listeningRef.current && !lv.live.current) {
        amp = 0;
        draw();
        running = false;
        return;
      }
      raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (calm) return; // reduced motion: the still line only
      if (running) return;
      running = true;
      raf = requestAnimationFrame(frame);
    };

    size();
    draw();
    const ro = new ResizeObserver(() => {
      size();
      draw();
    });
    ro.observe(el);
    const off = level.onWake(start);
    if (listeningRef.current) start();
    return () => {
      off();
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [level]);

  // Listening changed: wake the loop (it stops by itself when flat).
  useEffect(() => {
    if (listening) level.bump();
  }, [listening, level]);

  return <canvas ref={canvas} aria-hidden="true" className={className} />;
}
