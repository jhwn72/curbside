# Design pictures

Screenshots of the Curbside design system, so anyone (or any AI session) can see it without running the app or opening the boards. The rules themselves are in [apps/web/DESIGN.md](../../apps/web/DESIGN.md) and [tokens.css](../../apps/web/src/design/tokens.css). The app is Clear Day light: warm off-white, deep navy text, one teal for "you", amber for recent suits, no red. Only the landing hero is night (see apps/web/MOTION.md).

## boards/: the Clear Day reference (`archive/scout/design/canvas/`)

Rendered from the archived board files with a small stand-in for the canvas runtime. A `-open` image is the same board after pressing its main action.

| Image | What it is | Status |
|---|---|---|
| [Handoff.png](boards/Handoff.png) | v1.0 system board: color, type, components, motion, words, do/don't | Approved, the source of truth |
| [BWarning.png](boards/BWarning.png), [BWarning-open.png](boards/BWarning-open.png) | Glass dialog over a dimmed real page; reasons with numbered source chips, loader pill, equal button pair | Approved flow |
| [BFeed.png](boards/BFeed.png), [BFeed-open.png](boards/BFeed-open.png) | A small badge that grows into a card | Approved flow |
| [BPage.png](boards/BPage.png), [BPage-open.png](boards/BPage-open.png) | Banner accordion with counts, tinted notes | Approved flow |
| [BCheckout.png](boards/BCheckout.png), [BCheckout-open.png](boards/BCheckout-open.png) | Fact tiles, tinted notice row, glass toast, toolbar popup | Approved flow |
| [BChanges.png](boards/BChanges.png) | The refinements list | Approved |
| [Main.png](boards/Main.png) | Overview of the three ingredients | Exploration, history only |
| [OptionA.png](boards/OptionA.png), [OptionB.png](boards/OptionB.png), [OptionC.png](boards/OptionC.png), [Shared.png](boards/Shared.png) | Explored directions | Rejected, history only. Don't copy |

Scout's red and orange severity colors are Scout-only. Curbside maps them per DESIGN.md section 2 and uses no red.

## screens/: Curbside as built (branch john/redesign)

Real data only: a copy of the project database (19 real lawsuit records) plus one test business profile in Westminster. Phone (`-390`) images are full-page where the page scrolls.

| Image | What it is |
|---|---|
| 00-landing | Night landing: radar over Orange County, teal "you" and amber suits as the only lights (dawn transition into the app follows the button) |
| 01-onboarding-empty | First screen: glass prompt box over the real lawsuit map, gel mic, language pill |
| 02-onboarding-profile | Restored profile: fact tiles, quote chips, follow-up question, email step |
| 03-onboarding-not-sure-open | The "Not sure yet" banner opened |
| 04-onboarding-email-sent-dev-link | After sending the confirmation link (dev link shown because email isn't connected locally) |
| 05-dashboard-map | Signed-in dashboard: figures, filter pills, Map/List, side panel |
| 06-dashboard-arrival-first-alert | Arrival after confirming: the first-alert card, each sentence tied by a thread to its numbered source document (docket, filing, rule text). Also at 768 |
| 07-dashboard-pin-card | A lawsuit pin's cited card: fact tiles, issues, numbered source |
| 08-dashboard-list | List view of the same records |
| 09-dashboard-signed-out | Dashboard with no profile |
| 10-dashboard-filters-open (390 only) | Phone filters unfolded from their banner |

Each exists at 1440 (`-1440.png`) and 390 (`-390.png`). Not pictured: the "Is this you?" lookup card (needs a live lookup) and a sent email.
