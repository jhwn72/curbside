// The radar overlay: one 2D canvas over the WebGL map, redrawn each frame from geographic
// coordinates projected through the map's own camera, so the sweep, range rings and glows tilt
// with the 3D map. No DOM per pin. Every pin is a real record from /v1/map/lawsuits.
import type { Map as MLMap } from "maplibre-gl";

export type LngLat = [number, number];
export type Blip = {
  id: string;
  at: LngLat;
  miles: number;
  bearing: number; // radians clockwise from north
  approximate: boolean;
  hitAt: number; // last time the beam passed (ms), -Infinity before the first pass
  litAt: number; // first ignition time (ms)
  /** Two lines shown beside the glow down at street level (real record fields). */
  label?: [string, string];
};

const TAU = Math.PI * 2;
const toRad = (d: number) => (d * Math.PI) / 180;

/** Point `miles` from `c` along `bearing` (radians from north). Flat-earth is fine at county scale. */
export function offset(c: LngLat, bearing: number, miles: number): LngLat {
  const dLat = (miles / 69.0) * Math.cos(bearing);
  const dLng = (miles / (69.0 * Math.cos(toRad(c[1])))) * Math.sin(bearing);
  return [c[0] + dLng, c[1] + dLat];
}
export function bearingTo(c: LngLat, p: LngLat): number {
  const x = (p[0] - c[0]) * Math.cos(toRad(c[1]));
  const y = p[1] - c[1];
  return (Math.atan2(x, y) + TAU) % TAU;
}
export function miles(c: LngLat, p: LngLat): number {
  const x = (p[0] - c[0]) * 69.0 * Math.cos(toRad(c[1]));
  const y = (p[1] - c[1]) * 69.0;
  return Math.hypot(x, y);
}

export type Palette = { you: string; youGlow: string; recent: string; beam: string; ring: string; ringLabel: string; text: string; textSoft: string };

export type RadarOptions = {
  map: MLMap;
  canvas: HTMLCanvasElement;
  center: LngLat;
  rangeMiles: number;
  blips: Blip[];
  palette: Palette;
  periodMs: number;
  lite: boolean;
  centerLabel: string;
  /** Fired once per blip on its first ignition, in sweep order. */
  onIgnite: (count: number) => void;
  onFirstTurn: () => void;
};

export class Radar {
  private o: RadarOptions;
  private ctx: CanvasRenderingContext2D;
  private start = performance.now();
  private prevAngle = 0;
  private lit = 0;
  private turned = false;
  private raf = 0;
  private dpr = 1;
  /** 0 on the county, 1 down in the block: dims the beam and grows the glows. */
  dive = 0;
  /** When true: no sweep, every pin lit, nothing moves (prefers-reduced-motion). */
  still = false;

  constructor(o: RadarOptions) {
    this.o = o;
    this.ctx = o.canvas.getContext("2d")!;
    this.resize();
  }

  resize() {
    const { canvas } = this.o;
    this.dpr = Math.min(devicePixelRatio || 1, this.o.lite ? 1.5 : 2);
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.round(r.width * this.dpr);
    canvas.height = Math.round(r.height * this.dpr);
  }

  run() {
    if (this.still) {
      for (const b of this.o.blips) b.litAt = b.hitAt = -1e9;
      this.lit = this.o.blips.filter((b) => b.miles <= this.o.rangeMiles).length;
      this.o.onIgnite(this.lit);
      this.o.onFirstTurn();
    }
    const tick = (now: number) => {
      this.frame(now);
      if (!this.still) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  /** Redraw once (the map moved while still). */
  draw() {
    this.frame(performance.now());
  }
  stop() {
    cancelAnimationFrame(this.raf);
  }

  private frame(now: number) {
    const { o, ctx } = this;
    const t = now - this.start;
    const angle = this.still ? 0 : ((t / o.periodMs) * TAU) % TAU;
    const firstTurnDone = this.still || t >= o.periodMs;

    // Ignite: the beam crossed a blip's bearing since the last frame.
    if (!this.still) {
      const a0 = this.prevAngle;
      const crossed = (b: number) => (angle >= a0 ? b > a0 && b <= angle : b > a0 || b <= angle);
      for (const b of o.blips) {
        if (b.miles > o.rangeMiles) continue;
        // Down in the block every suit in range is shown, whether or not the beam reached it yet.
        if (crossed(b.bearing) || (this.dive > 0.3 && b.litAt === -Infinity)) {
          b.hitAt = now;
          if (b.litAt === -Infinity) {
            b.litAt = now;
            this.lit++;
            o.onIgnite(this.lit);
          }
        }
      }
      this.prevAngle = angle;
      if (firstTurnDone && !this.turned) {
        this.turned = true;
        o.onFirstTurn();
      }
    }

    const W = o.canvas.width;
    const H = o.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const P = (p: LngLat) => {
      const q = o.map.project(p);
      return [q.x, q.y] as const;
    };
    const c = P(o.center);
    const R = o.rangeMiles;
    const beamAlpha = 1 - 0.75 * this.dive;

    // Range rings: thin hairlines, one label each at the top.
    ctx.lineWidth = 1;
    const rings = this.dive > 0.5 ? [0.25, 0.5, 1] : [5, 10, 20, R].filter((v, i, a) => v <= R && a.indexOf(v) === i);
    for (const ring of rings) {
      ctx.beginPath();
      const steps = o.lite ? 48 : 96;
      for (let i = 0; i <= steps; i++) {
        const [x, y] = P(offset(o.center, (i / steps) * TAU, ring));
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.strokeStyle = o.palette.ring;
      ctx.stroke();
      const [lx, ly] = P(offset(o.center, 0, ring));
      ctx.fillStyle = o.palette.ringLabel;
      ctx.font = "500 11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${ring} mi`, lx, ly - 6);
    }

    // Beam: a leading edge and a trail of thin slices fading behind it.
    if (!this.still) {
      const reach = this.dive > 0.5 ? 1.2 : R;
      const trail = toRad(48);
      const slices = o.lite ? 14 : 28;
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < slices; i++) {
        const a1 = angle - (i / slices) * trail;
        const a2 = angle - ((i + 1) / slices) * trail;
        const k = 1 - i / slices;
        ctx.beginPath();
        ctx.moveTo(c[0], c[1]);
        for (let s = 0; s <= 3; s++) {
          const [x, y] = P(offset(o.center, a1 + ((a2 - a1) * s) / 3, reach));
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.globalAlpha = 0.2 * k * k * beamAlpha;
        ctx.fillStyle = o.palette.beam;
        ctx.fill();
      }
      const [ex, ey] = P(offset(o.center, angle, reach));
      const g = ctx.createLinearGradient(c[0], c[1], ex, ey);
      g.addColorStop(0, o.palette.youGlow);
      g.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.85 * beamAlpha;
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(c[0], c[1]);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Blips: amber glow on ignition that settles to a resting light; a thin ring ripples out.
    ctx.globalCompositeOperation = "lighter";
    const grow = 1 + this.dive * 1.6;
    for (const b of o.blips) {
      if (b.litAt === -Infinity) continue;
      const [x, y] = P(b.at);
      if (x < -80 || y < -80 || x > W / this.dpr + 80 || y > H / this.dpr + 80) continue;
      const since = this.still ? 1e9 : now - b.hitAt;
      const flash = Math.exp(-since / 900);
      const glowR = (14 + 22 * flash) * grow;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, glowR);
      grad.addColorStop(0, o.palette.recent);
      grad.addColorStop(1, "transparent");
      ctx.globalAlpha = (b.approximate ? 0.35 : 0.55) + 0.45 * flash;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, glowR, 0, TAU);
      ctx.fill();
      // Ripple: one ring per pass, 1.6 s.
      if (since < 1600) {
        const k = since / 1600;
        ctx.globalAlpha = (1 - k) * 0.8;
        ctx.strokeStyle = o.palette.recent;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, (6 + 46 * (1 - (1 - k) ** 3)) * grow, 0, TAU);
        ctx.stroke();
      }
      // Core: filled for an address, hollow for a city-level record (exact address not in source).
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(x, y, 3.2 * (1 + this.dive * 0.6), 0, TAU);
      if (b.approximate) {
        ctx.strokeStyle = o.palette.recent;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        ctx.fillStyle = o.palette.recent;
        ctx.fill();
      }
      if (b.label && this.dive > 0.55) {
        ctx.globalAlpha = Math.min(1, (this.dive - 0.55) / 0.3);
        ctx.textAlign = "left";
        ctx.font = "500 14px -apple-system, BlinkMacSystemFont, system-ui, sans-serif";
        ctx.fillStyle = o.palette.text;
        ctx.fillText(b.label[0], x + 16, y - 4);
        ctx.font = "400 12px -apple-system, BlinkMacSystemFont, system-ui, sans-serif";
        ctx.fillStyle = o.palette.recent;
        ctx.fillText(b.label[1], x + 16, y + 13);
        ctx.globalAlpha = 1;
      }
      ctx.globalCompositeOperation = "lighter";
    }

    // The center: the one teal ring, glowing (Q's single bright ring, in Curbside's "you" color).
    const breathe = this.still ? 0.5 : 0.5 + 0.5 * Math.sin(t / 900);
    const halo = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], 46 * grow);
    halo.addColorStop(0, o.palette.youGlow);
    halo.addColorStop(1, "transparent");
    ctx.globalAlpha = 0.35 + 0.2 * breathe;
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(c[0], c[1], 46 * grow, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.lineWidth = 2;
    ctx.strokeStyle = o.palette.youGlow;
    ctx.beginPath();
    ctx.arc(c[0], c[1], 9 * (1 + this.dive * 0.4), 0, TAU);
    ctx.stroke();
    ctx.fillStyle = o.palette.you;
    ctx.beginPath();
    ctx.arc(c[0], c[1], 4, 0, TAU);
    ctx.fill();
    ctx.font = "500 13px -apple-system, BlinkMacSystemFont, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = o.palette.youGlow;
    ctx.fillText(o.centerLabel, c[0], c[1] + 28 + 18 * this.dive);
    ctx.globalAlpha = 1;
  }
}
