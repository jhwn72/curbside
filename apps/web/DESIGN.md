# Curbside design system v1.0

Curbside is built on **Clear Day**, the approved Scout system (`archive/scout/design/`: `DESIGN.md`, `tokens.css`, `theme.css`, and the boards in `canvas/`), recolored for Curbside by brief section 7. Nothing here is a new style: every surface, component and motion below names the board or reference it comes from. Where a reference did not decide something, the line says **placeholder** so John can change it.

References, in order of authority:

1. **Clear Day boards** (`archive/scout/design/canvas/`): `Handoff.dc.html` (v1.0 system), `BWarning` (glass dialog over a dimmed real page, reasons with numbered source chips, loader pill, equal gel pair), `BFeed` (badge that grows into a card), `BPage` (banner accordion with counts, tinted notes), `BCheckout` (fact tiles, tinted notice row, glass toast, toolbar popup), `BChanges` (the refinements list).
2. **Liquid Glass UI** (`src/components/liquid-glass/`, installed with `npx shadcn@4.24.1 add https://liquidglass.onemorethink.dev/r/liquid-glass.json`, used per the `bilalgursen/liquid-glass` skill). Files are verbatim; we customise only with props, classes and `--glass-tint`.
3. **affectUI** Thinking Loader (`src/components/ui/thinking-loader.tsx`, free registry item). Cited Answer / Thinking State / Response Stream are Pro: we copy the patterns (numbered sources, streaming reasons), not code.
4. **Motion**: [designbookmark.com/motion](https://designbookmark.com/motion). Patterns and timings only, not code.

**Pictures** of all of this live in [`docs/design/`](../../docs/design/README.md), so a session that can't open the boards can still see them: every Clear Day board in `docs/design/boards/` (for example [Handoff](../../docs/design/boards/Handoff.png), [BWarning open](../../docs/design/boards/BWarning-open.png)) and every Curbside screen and state at 1440 and 390 in `docs/design/screens/` (for example [pin card](../../docs/design/screens/07-dashboard-pin-card-1440.png), [first alert](../../docs/design/screens/06-dashboard-arrival-first-alert-1440.png)). The app is Clear Day light (warm off-white); only the landing hero is night, then a dawn transition into the app. Glow and motion rules: [MOTION.md](MOTION.md).

Values: [`src/design/tokens.css`](src/design/tokens.css) (variables), [`src/design/theme.css`](src/design/theme.css) (Tailwind utilities), [`src/design/motion.css`](src/design/motion.css), [`src/design/surfaces.css`](src/design/surfaces.css) (glass, chips, tiles, map). Never hard-code a color, size or timing in a component.

## 1. Feel

Brief 7: a good neighborhood association newsletter, not legal tech. Clear Day's warm paper and frosted glass, calm and plain. Motion only explains what Curbside is doing (Clear Day 7).

## 2. Color (Clear Day surfaces, brief 7 accents)

| Token | Hex | Clear Day origin | Use |
|---|---|---|---|
| `--cs-ground` | #F3EEE6 | `--scout-ground` | Page, map land |
| `--cs-card` | #FFFBF5 | `--scout-card` | Cards; glass at 86% / blur 28 / saturate 1.8 |
| `--cs-ink` | #14233C | replaces `--scout-ink` (brief: deep navy) | Text, primary buttons, focus ring, clusters |
| `--cs-ink-soft` / `--cs-ink-muted` | #3B4A61 / #536178 | ink-soft / ink-muted | Secondary text, captions, eyebrows |
| `--cs-you` | #0F766E | replaces Scout's amber "look" role for the owner (brief: one teal accent for "you") | Owner pin and halo, profile done check, listening mic, "Similar to you", edited badge |
| `--cs-recent` | #F5A524 | `--scout-look` (same hex) | Recent suits only: heat, pins, filed date. Fills and outlines only |
| `--cs-recent-text` | #8A5300 | `--scout-look-text` | Amber text |
| `--cs-older` | #8C95A3 | new, neutral | Older suits on the map |

Removed: `serious` and `stop` (brief: red is not used). Shadows stay warm brown. Status is never color alone: dates, words and chips carry it.

**Map basemap (placeholder values, derived from the palette):** OpenFreeMap "positron" vector style, recolored at load in [`src/dashboard/mapStyle.ts`](src/dashboard/mapStyle.ts): land = ground, roads = card on a warm hairline casing, water = navy at 14% on paper, parks and buildings = a deeper paper tone, labels = ink-muted with a ground halo. No blue, green or gray-blue. Attribution kept ("OpenFreeMap © OpenMapTiles Data from OpenStreetMap").

## 3. Type (Clear Day 4, brief 17px floor)

System font only, no web fonts.

| Token | Size / weight | Clear Day origin | Where |
|---|---|---|---|
| `--cs-display` | 56 / 300 (36 / 400 on phones) | Landing hero 72/300 ("300 is fine at 56px and up") | Onboarding headline |
| `--cs-title-lg` | 32 / 400 | Extension card title | Dialog and card titles (profile, inbox preview, lookup) |
| `--cs-title` | 28 / 400 | | Dashboard heading, popup title |
| `--cs-figure` | 44 / 300 | Landing section 44 | Header stat figures |
| `--cs-lede` | 20 / 400, 1.5 | Extension body 20 | Prompt and field values |
| `--cs-body` | 17 / 400, 1.55 | brief floor | Body |
| `--cs-chip` | 16 / 500 | Chips and labels | Source chips, filter pills |
| `--cs-eyebrow` | 15 / 600, caps, .12em | Eyebrow | Group labels |

Key facts inside a sentence are 600 ("filed **Oct 19, 2026**"), from Clear Day's reason rows.

## 4. Shape and depth (Clear Day 5)

Radii: dialog 38 · card 28 · banner 24 · toast 22 · sheet 18 · field 16 · pills. 4px spacing. Glass only over something real: in Curbside that is always **the real map of Orange County** (onboarding backdrop and dashboard), never flat color. Page dim behind a dialog: warm brown 40% with 8px blur, plus one halo pulse when it opens (BWarning).

## 5. Screens

### Onboarding (`src/onboarding/`)

| Piece | From |
|---|---|
| Backdrop: the real OC map with the real 24-month heat layer, still and `aria-hidden` | Clear Day "glass over a real page" (BWarning, Handoff 5) |
| Composer: glass dialog (radius 38, dialog shadow) holding eyebrow, 56/300 headline, lede, the prompt field | BWarning dialog; Landing hero type |
| Prompt field: one inset field with its toolbar inside (mic, speech language, submit) that grows on focus | designbookmark **Prompt box** |
| Mic: Liquid Glass `GlassButton` (gel press, pull), teal fill and pulse while listening | Liquid Glass "Press"; Clear Day gel |
| Submit: ink pill, label → spinner → teal check | Clear Day primary; designbookmark **Loading to success** |
| "Reading what you wrote" | affectUI **Thinking Loader** (phases walk while Claude streams, then "Read in Ns" with a check) |
| Profile card: glass card, fields as **fact tiles** in groups, each rising and sharpening as it streams in | BCheckout fact tiles; designbookmark **Streaming reply** |
| Source quotes as **citation chips** under each value ("from: …") | affectUI Cited Answer pattern via Clear Day source chip |
| Unknown fields collapse into one **"Not sure yet"** banner with a count; opening it shows them as chips you can tap to fill in | BPage banner accordion ("collapsed shows counts") |
| Follow-up question as a conversational moment: Curbside's line in a glass bubble, your answer in a small prompt box | Clear Day reasons; Prompt box |
| "Is this you?" lookup as a cited card: the suggested value, numbered source chips, an equal pair of gel buttons | BWarning reasons + equal choice pair |

### Dashboard (`src/dashboard/`)

| Piece | From |
|---|---|
| Full-bleed warm map; panels float over it on glass | Clear Day glass over real page |
| Header figures roll in digit by digit; each filters the map | Liquid Glass `GlassCounter`; designbookmark **Odometer / Stat card** |
| Filter bar: a row of glass pills (native selects inside for keyboard and phones), "Similar to you" as Liquid Glass `Switch` in teal | Clear Day chips; Liquid Glass "Flip" |
| Map / List: Liquid Glass `GlassTabs` lens over the map | Liquid Glass "Travel"; designbookmark **Segmented control** |
| Zoom: Liquid Glass `GlassButtonGroup` (map controls), at the map's lower edge beside the side panel on wide screens | Liquid Glass "Share" |
| Wide screens: the map is centered in the open middle between the panels (map padding), so fly-to and popups never land under glass | Clear Day glass over real page |
| Phones: everything stacks (figures, filters, Map/List, map, side panel); the filter pills fold into one banner with the shown count | BPage banner accordion ("collapsed shows counts") |
| Heat: amber ramp only. Pins: recent amber, older gray, navy edge; clusters navy; city-precision hollow with a dashed outline | brief 3.2, Clear Day palette |
| Owner pin: teal "You" pill with one halo pulse on arrival, then a soft resting ring | Clear Day halo (BWarning 350 ms) recolored to teal |
| Fly-to: ~2 s to the block and nearest pins | brief 7 |
| Pin popup: a Clear Day cited card that springs out of the pin: eyebrow (type · city), name, "Filed **date**", fact tiles (court, case, plaintiff, firm, outcome), issue chips, numbered source chips | BWarning dialog + reasons; BCheckout tiles |
| List view: the same card per record on a glass sheet over the dimmed map | Clear Day page dim + card |
| Side panel: one glass column, sections with eyebrows; near-me items as reason rows with source chips; checklist as a tick list | BWarning reasons; designbookmark **Checkbox list** |

### First alert

Inbox preview grows out of the page like the warning dialog (spring 520 ms, page dim, one halo pulse), framed as a mail client: sender row, subject, time, then the real email. BWarning; brief 7 "inbox preview slides in". (Wired by the e2e-flow work; the frame is `MailFrame` in `src/components/clearday.tsx`.)

### States

Loading: Thinking Loader pill with honest phases, skeleton tiles (Clear Day skeleton shimmer). Empty and error: a calm card with an eyebrow, one plain sentence that says what is true ("No suits like yours nearby in the last year. We'll keep watching."), and, for errors, one Retry pill. Never a bare text box, never invented content (BCheckout toolbar popup "Nothing to worry about here" layout).

## 6. Components (`src/components/`)

`ui.tsx` keeps the base set (Button, LoadingButton, fields, Chip, Card, Switch, Segmented, Toast, Notice) restyled to Clear Day. `clearday.tsx` adds: `GlassPanel`, `Eyebrow`, `SourceChip`, `QuoteChip`, `FactTile`, `StatusPill` (wraps the Thinking Loader), `StateCard`, `ChoicePair`, `MailFrame`. Liquid Glass and affectUI files are untouched.

Liquid Glass ships a blue focus ring; `surfaces.css` swaps it for our navy 3px ring so focus looks the same everywhere.

## 7. Motion (Clear Day 7 + designbookmark)

| Moment | Spec | Source |
|---|---|---|
| Fades / rises | 300 ms `--cs-ease`; rise 14px in 360 ms | Clear Day |
| Profile field arrives | rises 10px and sharpens from 6px blur, 480 ms spring, 70 ms stagger | Streaming reply |
| Dialog, popup, inbox preview | 520 ms spring, grows from what was tapped; one halo pulse | Clear Day dialog, Liquid Glass "Rise" |
| Buttons | swell 1.03, squash .96/.92 | Clear Day gel |
| Stats | digits roll on drums | GlassCounter / Odometer |
| Map / List | glass lens travels | GlassTabs / Segmented control |
| Submit | label → spinner → drawn check | Loading to success |
| Fly-to | ~2 s | brief 7 |
| Reduced motion | everything becomes a 300 ms fade or nothing; fly-to jumps; Liquid Glass freezes its own glass | Clear Day |

## 8. Words

Brief section 2 rules for every string. Unknown is "Not sure" or "Not in source". Empty states use the brief's copy. Strings live in `src/i18n/` (six languages; non-English drafted by AI, need native review).

## 9. Accessibility (WCAG 2.1 AA)

Contrast numbers in section 2 (all text on glass is checked against the glass at its 86% card tint). Visible 3px navy focus ring, 44px targets, one h1 per screen, landmarks, live regions for streaming and status, list view for the map. The map backdrop on onboarding is `aria-hidden` and inert. Run axe in dev with `?axe` and `window.__runAxe()`.

---

v1.0, December 12, 2026. Supersedes v0.1.
