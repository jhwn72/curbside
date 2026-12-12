// Motion helpers. Curves and timings are the app's own (src/design/tokens.css, DESIGN.md 7),
// scaled up only where video needs a longer read.
import { Easing, interpolate } from "remotion";

export const FPS = 30;
export const STYLE_TEST_SECONDS = 46;

/** --cs-spring, --cs-ease, --cs-gel */
export const spring = Easing.bezier(0.34, 1.4, 0.64, 1);
export const ease = Easing.bezier(0.2, 0.6, 0.2, 1);
export const gel = Easing.bezier(0.34, 1.6, 0.64, 1);

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 0..1 progress from second a to second b on a curve. */
export function prog(t: number, a: number, b: number, curve = ease) {
  return interpolate(t, [a, b], [0, 1], { ...clamp, easing: curve });
}

/** "Rise and sharpen" (Streaming reply): rises `dist` px and sharpens from a 6px blur, on the spring. */
export function rise(t: number, at: number, opts: { dur?: number; dist?: number; blur?: number; out?: number } = {}) {
  const { dur = 0.48, dist = 10, blur = 6, out } = opts;
  const p = prog(t, at, at + dur, spring);
  const f = prog(t, at, at + dur * 0.7, ease);
  let opacity = f;
  if (out !== undefined) opacity *= 1 - prog(t, out, out + 0.3, ease);
  return {
    opacity,
    transform: `translateY(${(1 - p) * dist}px)`,
    filter: `blur(${(1 - f) * blur}px)`,
  } as const;
}

/** Visible between a and b with short fades. */
export function window(t: number, a: number, b: number, fade = 0.25) {
  return Math.min(prog(t, a, a + fade), 1 - prog(t, b - fade, b));
}
