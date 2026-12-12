/**
 * Curbside motion system (v1.1). One library: `motion` (motion/react).
 * Import presets from here; don't hand-write springs or durations in components.
 * Reduced motion: wrap the app in <MotionRoot> (done in main.tsx); every motion/react
 * transform then becomes an instant change, and opacity fades stay. CSS classes in
 * motion.css handle their own @media rule. See apps/web/MOTION.md.
 */
import type { Transition, Variants } from "motion/react";
import { MotionConfig } from "motion/react";
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";

/** Springs. Names say what moves, not how. Scout's cubic-bezier(.34,1.4,.64,1) is `pop`. */
export const spring = {
  /** Dialogs, popups, cards growing from where they were opened. Slight overshoot. */
  pop: { type: "spring", stiffness: 420, damping: 30, mass: 0.9 },
  /** Panels and sheets sliding over the map. Settled, no wobble. */
  panel: { type: "spring", stiffness: 260, damping: 32 },
  /** Gel buttons and switches: quick swell. */
  gel: { type: "spring", stiffness: 600, damping: 22 },
  /** Shared elements moving between screens (layoutId). */
  shared: { type: "spring", stiffness: 180, damping: 26, mass: 1 },
  /** Large slow moves: camera dives, the dawn. */
  drift: { type: "spring", stiffness: 60, damping: 20, mass: 1.2 },
} as const satisfies Record<string, Transition>;

/** Tweens for opacity and color, Scout's calm ease. */
export const ease = [0.2, 0.6, 0.2, 1] as const;
export const tween = {
  fade: { duration: 0.3, ease },
  rise: { duration: 0.36, ease },
  route: { duration: 0.9, ease },
  dawn: { duration: 1.6, ease: [0.4, 0, 0.2, 1] },
} as const satisfies Record<string, Transition>;

/** Gap between siblings arriving together (fields, list rows, reasons). */
export const STAGGER = 0.07;

/** Standard variants. Use with initial="hidden" animate="show". */
export const variants = {
  rise: { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: spring.panel } },
  /** designbookmark "rise and sharpen": streaming content arriving. */
  sharpen: {
    hidden: { opacity: 0, y: 10, filter: "blur(6px)" },
    show: { opacity: 1, y: 0, filter: "blur(0px)", transition: { ...spring.panel, filter: tween.rise } },
  },
  pop: { hidden: { opacity: 0, scale: 0.92, y: 8 }, show: { opacity: 1, scale: 1, y: 0, transition: spring.pop } },
  /** Parent that staggers its children. */
  stagger: { hidden: {}, show: { transition: { staggerChildren: STAGGER } } },
} as const satisfies Record<string, Variants>;

/** App root: honors prefers-reduced-motion for every motion/react component. */
export function MotionRoot({ children }: { children: ReactNode }) {
  return createElement(MotionConfig, { reducedMotion: "user", transition: spring.panel }, children);
}

export const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Route change with the View Transitions API where available (cross-fade + any
 * `view-transition-name` shared elements). Falls back to an immediate update.
 */
export function startRoute(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (!doc.startViewTransition || prefersReducedMotion()) return update();
  doc.startViewTransition(() => flushSync(update));
}
