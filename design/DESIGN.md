# Scout design system: Clear Day v1.0

The shared design for Scout. John builds the extension with it, Jerry builds the landing page with it. If something isn't covered here, ask before inventing it, then add the answer here so we stay in sync.

- **Values:** [`tokens.css`](tokens.css) (CSS variables, the ring, motion helpers) and [`theme.css`](theme.css) (the same values as Tailwind v4 utilities). Never hard-code a color, size or timing.
- **See it moving:** the "Scout design directions" canvas in Claude, page **Handoff (v1.0)**. The **Clear Day (chosen)** page has the four playable flows (click warning, feed badge, page scan, checkout).

## 1. What Scout feels like

Scout keeps older adults informed about scams. It **informs and never blocks**, gives **a source for every reason**, and talks in **plain 6th-grade language**. The look is warm paper and frosted glass with one amber light, calm like a trusted grandchild, not an alarm system.

Three ingredients:

| From | We take | We leave |
|---|---|---|
| Q (John's earlier app) | The glass ring with one moving light, calm easing, Apple system font, restraint | Its dark background |
| Liquid Glass UI | Frosted glass surfaces, springy dialogs that grow from what you tapped, gel buttons | Cold blue tints |
| affectUI | AI patterns: thinking loader, cited answers with numbered sources, streaming reasons | Purple AI gradients |

## 2. Setup (both of us)

React 19, Tailwind v4 and the `@/` import alias.

```bash
npx shadcn@4.24.1 add https://liquidglass.onemorethink.dev/r/liquid-glass.json
```

```bash
npx skills add bilalgursen/liquid-glass
```

```bash
npx shadcn@latest add https://www.affectui.com/r/thinking-loader.json
```

The second command installs the Liquid Glass skill so Claude Code builds with the components correctly. affectUI's Cited Answer, Thinking State and Response Stream are Pro ($249): we copy the patterns, not the code.

In your main CSS:

```css
@import "tailwindcss";
@import "../design/tokens.css";
@import "../design/theme.css";
```

Liquid Glass settings: tint 0.6 to 0.85 on our warm card color, radii from the table below.

## 3. Color

| Token | Hex | Use |
|---|---|---|
| `--scout-ground` | #F3EEE6 | Landing page background |
| `--scout-card` | #FFFBF5 | Cards. As glass: 86% opacity, blur 28, saturate 1.8 |
| `--scout-ink` | #1F2933 | Titles and body (14.3:1) |
| `--scout-ink-soft` | #46515B | Secondary text (7.9:1) |
| `--scout-ink-muted` | #5B6670 | Captions, eyebrow labels (5.7:1) |
| `--scout-look` | #F5A524 | Amber: "worth a closer look", the ring light, focus ring. **Fills and outlines only** |
| `--scout-look-text` | #8A5300 | Amber text on light (6.1:1) |
| `--scout-serious` | #D9480F | "Be careful". Fills only |
| `--scout-serious-text` | #B8400D | Orange text on light (5.4:1) |
| `--scout-stop` | #B42318 | "Stop". **Only** for gift cards, remote access, or someone asking for an SSN |

That's the whole palette. No other accents, no gradients except the ring, no blue links. Shadows are warm brown (`rgba(60,40,20,…)`), never gray-blue.

Severity always shows **an icon and a word**, never color alone.

## 4. Type

Apple system font only (`--scout-font`). No web fonts.

| Where | Size / weight | Notes |
|---|---|---|
| Landing hero | 72 / 300 | Light weight is fine at 56px and up |
| Landing section title | 44 / 400 | |
| Landing lede | 22 / 400, line 1.5 | |
| Landing body | 20 / 400, line 1.55 | |
| Extension card title | 32 / 400 | |
| Extension body | 20 / 400, line 1.55 | Key fact in each sentence at 600: "created **9 days ago**" |
| Chips and labels | 16 / 500 | |
| Buttons | 20 / 500 | |
| Eyebrow | 15 / 600 | Uppercase, 0.12em tracking, muted ink |

Keep lines under about 60 characters. The extension's larger-text setting sets `--scout-text-scale: 1.25`.

## 5. Shape, space, depth

- **Radii:** dialog 38 · card 28 · banner 24 · toast 22 · sheet 18 · buttons and chips are pills.
- **Spacing:** 4px base: 4, 8, 12, 16, 20, 24, 32, 40, 56, 72.
- **Glass needs something behind it.** Put glass over a real page or screenshot, never over flat color.
- **Page dim behind a dialog:** warm brown at 40% with an 8px blur, plus one amber halo pulse when the card opens. This is what keeps the card from blending into white pages.

## 6. Components

| Piece | Built from | Spec |
|---|---|---|
| Choice buttons | GlassButton | Pill, 60px tall, 20/500. **Always an equal pair** ("Go back" / "Continue anyway"): same size, same color, same weight |
| Primary action (landing only) | GlassButton | Ink fill #1F2933, card-colored text, 48 to 60px tall |
| Source chip | Cited Answer pattern | Pill, 44px tall, white with raised shadow, number + publisher's full name. Hover lights up the reason it backs |
| Severity pill | GlassBadge | 34px, tinted fill, colored text, icon + word |
| Card | GlassCard | Radius 28, card shadow |
| Dialog (warning, checkout summary) | GlassDialog | Radius 38, dialog shadow, grows out of the clicked link |
| Banner (page scan) | Accordion | Radius 24, collapsed shows counts: "Scout checked 6 claims: 3 not supported" |
| Toast | GlassToast | Radius 22, strong glass, "Scout let Sarah know" |
| Loader | affectUI Thinking Loader + ring | Text shimmers while checking, then becomes "Checked 4 sources in 3 seconds" |
| Read aloud | Own build | Equalizer bars while speaking, current sentence highlighted |
| The ring | `.scout-ring` | Logo mark, badge icon, toolbar dot, loader. One moving light, prism colors only at its edges |
| Settings | GlassSwitch, Select | Options page and onboarding |

## 7. Motion

| Moment | Spec |
|---|---|
| Fades | `--scout-ease` cubic-bezier(.2,.6,.2,1), 300ms |
| Content rising in | 14px up, 360ms, same ease |
| Dialog opening | 520ms spring cubic-bezier(.34,1.4,.64,1), grows from the link that was clicked |
| Reasons | Arrive one at a time as each check finishes, skeleton shimmer until then |
| Buttons | Swell to 1.03 on hover, squash to .96/.92 on press (gel) |
| Ring | One lap every 6.5s at **constant speed**. While checking, the glow brightens; the speed never changes (changing it made Q's ring jump) |
| Feed outline | Draws itself around the ad once, then rests |
| Reduced motion | Everything becomes a 300ms fade; the ring stops |

Motion explains what Scout is doing. Never animate for decoration.

## 8. Words

- 6th-grade reading level, short sentences, no jargon.
- Describe, don't accuse: "This site was created **9 days ago**", not "This is a scam".
- Never write "SCAM", "FAKE", "DANGER" or use all-caps alerts.
- Every reason gets a source chip.
- The person always decides. Scout never blocks a page or a purchase.

## 9. For the landing page (Jerry)

This is the system, not a layout: design the page however you think works best, within these rules.

- Background `--scout-ground`; content on glass cards.
- Show the real product: screenshots or recordings of Scout running on the sandbox (`apps/sandbox`, run it with `python3 -m http.server 4300 --directory apps/sandbox`). Glass cards over those screenshots look right; over flat color they don't.
- The ring is the logo. Use it once big (hero) and small in the nav, nowhere as decoration.
- One primary button style (ink fill). Secondary actions are text links in ink with an underline.
- Same words rules: calm, plain, no scare tactics. The audience is older adults and the family members who install it for them.
- FAQ uses the Accordion.
- Check it at 1440, 1280 and phone width, with the larger text setting at 125% browser zoom.

## 10. Do and don't

**Do:** pull every value from `tokens.css` · put glass over something real · keep one card style per surface · test with reduced motion on · keep tap targets at 44px or more.

**Don't:** add fonts, emoji in UI, gradient washes or extra accent colors · use red for anything but the Stop cases · make one choice button bigger or brighter than the other · use a flat rainbow ring (color only at the edge of the light) · change the ring's speed.

---

v1.0, December 12, 2026. Changes go through John and Jerry together, then into this file and `tokens.css` in the same commit.
