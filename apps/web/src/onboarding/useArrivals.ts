// The hero moment, orchestrated: each field Claude found, in order, lights its phrase in the
// owner's text, lifts it, flies it into its tile, and the tile springs in. Fields that arrive
// together in one streamed chunk still land one after another (STEP apart), so the eye can
// follow each one. Nothing is shown that the stream didn't send.
//
// Reduced motion: no flight. Phrases light and tiles fade in, in the same order, quickly.
import { useCallback, useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/design/motion";
import type { PartialProfile } from "./extract";
import { FIELDS, isHidden, isUnknownValue, quoteFor, quoteKeyFor, readPath } from "./fields";
import { quoteRects } from "./SourceText";

const STEP = 300; // ms between landings
const STEP_CALM = 90;
const FLIGHT = 760; // ms, phrase to tile
const LAND_AT = 0.7; // the tile springs in when the phrase is this far along

export type Arrivals = {
  shown: Set<string>;
  /** Tiles mounted (so they can be measured) but still invisible while their phrase flies in. */
  landing: Set<string>;
  /** source_quotes keys whose phrase is lit in the owner's text. */
  lit: Set<string>;
  /** Everything that arrived has landed. */
  idle: boolean;
  /** Fields landed so far, in order (for the status steps). */
  landed: string[];
  register: (path: string, el: HTMLElement | null) => void;
  tileFor: (path: string) => HTMLElement | undefined;
};

export function useArrivals({
  profile,
  phase,
  enabled,
  source,
  onLand,
}: {
  profile: PartialProfile;
  phase: "empty" | "streaming" | "final";
  /** Only for a read in this visit; a restored profile shows at once. */
  enabled: boolean;
  source: React.RefObject<HTMLElement | null>;
  onLand?: (path: string) => void;
}): Arrivals {
  const [shown, setShown] = useState<Set<string>>(() => new Set());
  const [landing, setLanding] = useState<Set<string>>(() => new Set());
  const [lit, setLit] = useState<Set<string>>(() => new Set());
  const [landed, setLanded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const queue = useRef<string[]>([]);
  const queued = useRef(new Set<string>());
  const tiles = useRef(new Map<string, HTMLElement>());
  const timer = useRef<number | undefined>(undefined);
  const flights = useRef(new Set<HTMLElement>());
  const live = useRef(profile);
  live.current = profile;
  const onLandRef = useRef(onLand);
  onLandRef.current = onLand;

  const add = (set: React.Dispatch<React.SetStateAction<Set<string>>>, v: string) =>
    set((s) => (s.has(v) ? s : new Set(s).add(v)));
  const drop = (set: React.Dispatch<React.SetStateAction<Set<string>>>, v: string) =>
    set((s) => {
      if (!s.has(v)) return s;
      const n = new Set(s);
      n.delete(v);
      return n;
    });

  const reset = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    flights.current.forEach((f) => f.remove());
    flights.current.clear();
    queue.current = [];
    queued.current = new Set();
    setShown(new Set());
    setLanding(new Set());
    setLit(new Set());
    setLanded([]);
    setBusy(false);
  }, []);

  // A new read starts with an empty profile.
  useEffect(() => {
    if (phase === "streaming" && Object.keys(profile).length === 0) reset();
  }, [phase, profile, reset]);

  useEffect(() => () => reset(), [reset]);

  const land = (path: string) => {
    drop(setLanding, path);
    setLanded((l) => [...l, path]);
    onLandRef.current?.(path);
  };

  const fly = (path: string, key: string | undefined) => {
    const tile = tiles.current.get(path);
    const quote = quoteFor(live.current, path);
    const rects = key ? quoteRects(source.current, key) : [];
    const from = rects[0];
    const to = tile?.getBoundingClientRect();
    const onScreen = (r: DOMRect) => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    if (!quote || !from || !to || !onScreen(from) || !onScreen(to)) return land(path);

    const el = document.createElement("div");
    el.className = "cs-flight";
    el.setAttribute("aria-hidden", "true");
    el.lang = source.current?.lang ?? "";
    el.textContent = quote;
    el.style.left = `${from.left - 8}px`;
    el.style.top = `${from.top - 4}px`;
    document.body.appendChild(el);
    flights.current.add(el);
    const dx = to.left + 14 - (from.left - 8);
    const dy = to.top + 10 - (from.top - 4);
    const anim = el.animate(
      [
        { transform: "translate(0,0) scale(1)", opacity: 0 },
        { transform: "translate(0,-12px) scale(1.06)", opacity: 1, offset: 0.16 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 56}px) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx}px, ${dy}px) scale(.72)`, opacity: 0 },
      ],
      { duration: FLIGHT, easing: "cubic-bezier(.45,0,.2,1)" },
    );
    const done = () => {
      el.remove();
      flights.current.delete(el);
    };
    anim.onfinish = done;
    anim.oncancel = done;
    window.setTimeout(() => land(path), FLIGHT * LAND_AT);
  };

  const step = useCallback(() => {
    const path = queue.current.shift();
    if (!path) {
      timer.current = undefined;
      // The last flight lands LAND_AT into its flight; idle after it.
      window.setTimeout(() => setBusy(false), prefersReducedMotion() ? 0 : FLIGHT);
      return;
    }
    const calm = prefersReducedMotion();
    const key = quoteKeyFor(live.current, path);
    if (key) add(setLit, key);
    add(setShown, path);
    if (calm) {
      land(path);
    } else {
      add(setLanding, path);
      // Two frames: React mounts the (invisible) tile, then it can be measured.
      requestAnimationFrame(() => requestAnimationFrame(() => fly(path, key)));
    }
    timer.current = window.setTimeout(step, calm ? STEP_CALM : STEP);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Queue every field that now has a real value, in the card's order.
  useEffect(() => {
    if (!enabled || phase === "empty") return;
    let added = false;
    for (const f of FIELDS) {
      if (queued.current.has(f.path)) continue;
      const present = phase === "final" || readPath(profile, f.path) !== undefined;
      if (!present || isHidden(profile, f.path) || isUnknownValue(readPath(profile, f.path))) continue;
      queued.current.add(f.path);
      queue.current.push(f.path);
      added = true;
    }
    if (added) {
      setBusy(true);
      if (timer.current === undefined) step();
    }
  }, [profile, phase, enabled, step]);

  const register = useCallback((path: string, el: HTMLElement | null) => {
    if (el) tiles.current.set(path, el);
    else tiles.current.delete(path);
  }, []);
  const tileFor = useCallback((path: string) => tiles.current.get(path), []);

  return { shown, landing, lit, idle: !busy && landing.size === 0, landed, register, tileFor };
}
