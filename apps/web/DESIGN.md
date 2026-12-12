# Curbside design system (v0.1)

The Scout "Clear Day" system (`archive/scout/design/`) re-colored for Curbside. Structure, type-scale approach, radii, glass, shadows and motion curves are Scout's. Colors and a few motion patterns are new, from brief section 7 and the motion reference John picked. If something isn't covered here, ask before inventing it, then add the answer here.

- **Values:** [`src/design/tokens.css`](src/design/tokens.css) (CSS variables) and [`src/design/theme.css`](src/design/theme.css) (the same values as Tailwind v4 utilities: `bg-ground`, `text-ink-soft`, `bg-you`, `rounded-card`, `ease-calm`…). Never hard-code a color, size or timing in a component.
- **Motion:** [`src/design/motion.css`](src/design/motion.css).
- **Components:** [`src/components/ui.tsx`](src/components/ui.tsx): Button, LoadingButton, TextArea, Input, Select, Field, Chip, Card, Switch, Segmented, Toast, Notice.

## 1. Feel

Brief 7: trustworthy and local, like a good neighborhood association newsletter, not a legal-tech product. Calm, not scary: no red alarms, practical lists. Plain language at about a 6th-grade level.

## 2. Color

| Token | Hex | Use | Contrast (on card / ground) |
|---|---|---|---|
| `--cs-ground` | #F3EEE6 | Page background (Scout's warm paper) | |
| `--cs-card` | #FFFBF5 | Cards, popups | |
| `--cs-ink` | #14233C | Deep navy: titles, body, primary buttons, focus ring | 15.3 / 13.6 |
| `--cs-ink-soft` | #3B4A61 | Secondary text | 8.7 / 7.8 |
| `--cs-ink-muted` | #536178 | Captions, eyebrows, "Not sure" | 6.1 / 5.4 |
| `--cs-you` | #0F766E | Teal, **only for "you"**: the owner's pin, the done state of their profile, the listening mic, the "Similar to you" switch | white on it 5.5 |
| `--cs-you-text` | #0B5F59 | Teal text on light | 7.3 / 6.5 |
| `--cs-recent` | #F5A524 | Amber, **only for recent suits**: heat layer, recent pins. Fills and outlines only, always with a navy or dark-amber edge | |
| `--cs-recent-text` | #8A5300 | Amber text (recent filing dates) | 6.1 / 5.5 |
| `--cs-older` | #8C95A3 | Older suits on the map: neutral gray, not a warning color | |

No red anywhere. Scout's severity colors (`serious`, `stop`) are gone. Shadows stay warm brown, never gray-blue. Status is never shown by color alone: dates, words and chips carry it too.

Placeholder choices (not in the brief, change freely): "recent" = filed in the last 12 months; the focus ring is navy (Scout used its amber accent, but amber now means "recent suit").

## 3. Type

System font stack only (`--cs-font`), no web fonts (Scout rule). Brief: body 17px or more.

| Token | Size / weight | Where |
|---|---|---|
| `--cs-hero` | 44 / 400 (34 on phones) | Onboarding headline |
| `--cs-title` | 28 / 400 | Card titles, dashboard title |
| `--cs-lede` | 20 / 400, line 1.5 | Onboarding prompt and text box |
| `--cs-body` | 17 / 400, line 1.55 | Body |
| `--cs-button` | 18 / 500 | Buttons |
| `--cs-chip` | 17 / 500 | Chips, labels, nav |
| `--cs-eyebrow` | 15 / 600, uppercase, .12em | Group labels in the profile card |

`--cs-text-scale` multiplies the scale for a future larger-text setting (Scout pattern).

## 4. Shape, space, depth

Scout's: dialog 38 · card 28 · banner 24 · toast 22 · sheet 18 · field 16 · buttons and chips are pills. 4px spacing base. Tap targets 44px minimum; main buttons 56px. Glass (`.cs-glass`) only over something real (the sticky header over the page).

## 5. Components

| Piece | Spec |
|---|---|
| Button | Pill, 56px. Primary: navy fill, card-colored text. Secondary: card with hairline. Quiet: underlined text. Gel swell on hover, squash on press |
| LoadingButton | Label → spinner + "Reading what you wrote" → teal pill with a check that draws itself |
| Field | Label above, 16px radius, 3:1 border, hint wired to `aria-describedby` |
| Chip | 36px+ pill, 17/500. Neutral for issues; amber or teal tint only for recent / you |
| Card | Radius 28, warm card shadow |
| Switch | `role="switch"`, teal when on, knob lands on the gel curve |
| Segmented | Radio group (arrow keys), navy highlight slides under the choice |
| Toast | Strong glass, radius 22, `role="status"`, closes itself after 6 s or with a 44px close button |
| Notice | Honest status line (loading, server down, not connected, empty) |

## 6. Map

- **Tiles:** [OpenFreeMap](https://openfreemap.org) "positron" style. Free, no API key, no usage limits, commercial use allowed. Attribution required and shown by the map's attribution control: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap", plus a line in the page footer. Data is © OpenStreetMap contributors (ODbL).
- **Heat layer:** recency-weighted (1 today → 0.15 at 24 months), amber ramp only, fades out between zoom 10 and 12.
- **Pins:** clustered (navy circles with counts) from zoom 10. Recent = amber fill, older = gray, navy edge.
- **City-precision records:** hollow pin plus a dashed navy outline around the city centroid, and the line "Exact address not in source." in the popup and list.
- **You:** a teal "You" pill marker.
- **Popup:** business name, type, city, filed date, court, case number, plaintiff, firm, outcome (or "Outcome not reported"), issue chips, source links. Unknown fields say "Not in source".
- **List view:** the same records and the same details as cards with a disclosure, for keyboard and screen-reader users.

## 7. Motion

Every animation explains what is happening. With `prefers-reduced-motion`, everything becomes a 300ms fade or nothing, and the map fly-to jumps instead of flying.

| Moment | Spec | Source |
|---|---|---|
| Profile field arrives | Rises 10px and sharpens from a 6px blur, 480ms on the spring curve; fields arriving in the same chunk stagger 70ms | [Streaming reply](https://designbookmark.com/motion/streaming-reply): "each word rises and sharpens on its own spring" |
| Waiting for Claude | Shimmering "Reading what you wrote…" text, skeleton bars before the first field | [Streaming reply](https://designbookmark.com/motion/streaming-reply) "Thinking" pill; Scout skeleton |
| Submit | Label → spinner → teal pill with self-drawing check | [Loading to success](https://designbookmark.com/motion/loading-success) |
| Map / List switch | Highlight slides under the choice on the spring curve; list cards rise in | [Segmented control](https://designbookmark.com/motion/segmented-control) (without the squash) |
| "Similar to you" switch | Knob slides on the gel curve | [Toggle switch](https://designbookmark.com/motion/toggle-switch) (without the stretch) |
| Map fly-to | ~2 s (`--cs-flyto`) `fitBounds` to the owner and up to 3 pins within 3 miles, else zoom 15 on their block | Brief 7 |
| Inbox preview | `.cs-slide-in`: slides 48px in from the right on the spring curve (class ready for the inbox preview) | Brief 7, Scout spring |
| Popups, toasts | Grow 8% and rise in on the spring curve | Scout dialog pop, scaled down |
| Buttons | Swell 1.03 on hover, squash .96/.92 on press | Scout gel |
| Mic listening | Soft teal pulse ring | |

Considered and kept for later: [Checkbox list](https://designbookmark.com/motion/checkbox-list) (tick draws, line strikes through) for "I checked this" once the checklist has real items; [Odometer](https://designbookmark.com/motion/odometer) for header stats once `/v1/stats` exists. We take the patterns and timings, not the site's code.

## 8. Words

Brief section 2 rules apply to every string: calm, plain, never "shakedown", "scam", "extortion" or "serial plaintiff"; information, not legal advice. Unknown means "Not sure" or "Not in source", never a guess. Empty states use the brief's copy ("Looking for suits near you…", "No suits like yours nearby in the last year. We'll keep watching.").

UI strings live in `src/i18n/` (en, vi, es, ko, zh-Hans, zh-Hant). English is the source; TypeScript checks every locale has every key. The non-English files are AI-drafted and need a native-speaker pass, especially the outcome words (`outcome.*`) and long chips like Vietnamese `is.website`.

## 9. Accessibility (WCAG 2.1 AA)

Skip link, landmarks, one h1 per screen, visible 3px navy focus ring, 44px targets, labels on every control, live regions for streaming and status, list view for the map, contrast numbers above. Run axe in dev: open the app with `?axe` and call `window.__runAxe()` in the console.
