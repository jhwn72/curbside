# Curbside motion and glow (v1.1)

Read with [DESIGN.md](DESIGN.md). This is the shared system for the hero sessions (landing-radar, voice-profile, source-threads) and everything else. Values live in `src/design/tokens.css`; motion presets in `src/design/motion.ts`; CSS patterns in `src/design/motion.css`. Don't hand-write springs, durations, glows or colors in components: use these, or add a token here first.

## Direction

- **Night landing, then dawn.** The landing hero is night (`--cs-night`, thin light type, Q-style restraint). Teal (`--cs-you-glow`) for "you" and amber (`--cs-recent-glow`) for suits are the only light sources. Entering the product is a **dawn** transition into the light Clear Day app (`--cs-dawn`, `tween.dawn`, `--cs-dawn-dur`).
- **The app stays light warm glass**, with glow accents that each mean one thing:
  - teal halo = you (`.cs-glow-you`, live: `.cs-breathe-you`)
  - amber pulse = a recent suit (`.cs-glow-recent`, new: `.cs-pulse-recent`, three pulses then still)
  - soft light edge on glass (`.cs-glow-edge`)
  - animated focus: navy ring kept for AA, teal light around it (`.cs-focus-glow`)
- **Never:** rainbow or iridescent gradients in the light app, purple "AI" glow, random particles, red, glow as decoration, more than one looping glow on screen at a time (plus loaders).

## Library

`motion` (motion/react), v12. Import from `motion/react`, presets from `@/design/motion`.

```tsx
import { motion, AnimatePresence } from "motion/react";
import { spring, tween, variants, STAGGER, startRoute } from "@/design/motion";

<motion.ul variants={variants.stagger} initial="hidden" animate="show">
  {items.map((it) => <motion.li key={it.id} variants={variants.sharpen} />)}
</motion.ul>

<motion.div layoutId={`record-${id}`} transition={spring.shared} />   // shared element
startRoute(() => setRoute("map"));                                     // view transition
```

| Preset | Use |
|---|---|
| `spring.pop` | Dialogs, popups, cards growing from their trigger (Clear Day dialog: grows from the clicked link) |
| `spring.panel` | Panels and sheets over the map; default for everything |
| `spring.gel` | Gel buttons, switches (Liquid Glass) |
| `spring.shared` | Shared elements across screens (`layoutId`, `view-transition-name`) |
| `spring.drift` | Large slow camera moves: radar dive, dawn |
| `tween.fade/rise/route/dawn` | Opacity and color; route 0.9s; dawn 1.6s |
| `variants.rise/sharpen/pop/stagger` | Arrivals. `sharpen` is designbookmark "rise and sharpen" for streamed content |
| `STAGGER` | 70ms between siblings arriving together |

## Reduced motion (required)

- `MotionRoot` (in `main.tsx`) sets `reducedMotion="user"`: motion/react drops transforms and keeps fades. You get this for free with `motion.*` components.
- Anything you drive yourself (canvas, WebGL, rAF, MapLibre camera, `animate()` calls): check `prefersReducedMotion()` and jump to the end state.
- CSS animations: add a `@media (prefers-reduced-motion: reduce)` rule next to them, like `motion.css` does.
- Loops (radar sweep, waveforms, breathing halos) stop under reduced motion and show their final, still state.

## Accessibility with glow

- Glow never carries meaning alone: teal also says "You", amber also says the date.
- Text on night uses `--cs-night-ink` / `-soft` / `-muted` (all AA). Glow text (`.cs-night-glow-you`) only for 24px+.
- Focus stays a visible navy (or `--cs-night-ink` on night) ring; the glow is extra.

## Who owns what (redesign)

| Piece | Folder | Session |
|---|---|---|
| Tokens, motion system, primitives, shell, route transitions, dashboard/map/side panel motion | `src/design/`, `src/components/`, `src/App.tsx`, `src/dashboard/` | lead (john/redesign) |
| Night landing radar, 3D dive, night-to-dawn into onboarding | `src/landing/` | john/landing-radar |
| Voice waveform, words lifting into tiles, threads to quotes | `src/onboarding/` | john/voice-profile |
| First-alert card with sentences tied to sources | `src/dashboard/InboxPreview.tsx` + new files under `src/alert/` | john/source-threads |

Need a new token or preset? Add it in your branch in `src/design/` with a one-line comment and say so in your PR; the lead merges it.
