# Scout sandbox

Fake but realistic web pages for demoing the Scout extension end to end, offline and the same every time. Every brand, person, product, agency and domain here is invented. The pages imitate real sites of their genre (a Facebook News Feed, a fake-news supplement advertorial, a Shopify store and checkout) and never use Scout's own design.

Local use only. Don't deploy it anywhere public.

## Run it

From the repo root (`scout/`), one command, nothing to install (Python 3 ships with macOS):

```bash
python3 -m http.server 4300 --directory apps/sandbox
```

Then open http://localhost:4300/. In Claude Code the same server is the `sandbox` entry in `.claude/launch.json`.

Plain static HTML, CSS and vanilla JS: no framework, no build step, no network requests, no web fonts. Every page loads instantly and works with Wi-Fi off.

## Routes

| Route | Pretends to be (`<meta name="sandbox-host">`) | What it is |
|---|---|---|
| `/` | `scout-sandbox.local` | Index of routes |
| `/feed/` | `www.facebook.com` | Facebook News Feed (Dec 2026 layout), logged in as Linda Carver, 72 |
| `/l.php?u=…` | `l.facebook.com` | Facebook's outbound link shim. Forwards to `u` if it's same-origin, otherwise back to `/feed/` |
| `/article/` | `healthdailyreport-news.com` | "Health Daily Report" advertorial for CerebraVive |
| `/product/` | `shop.cerebravive.co` | CerebraVive Shopify-style product page |
| `/checkout/?bundle=1\|3\|6` | `shop.cerebravive.co` | Shopify-style one-page checkout |
| `/garden/` | `holliscreekgarden.com` | Legit family garden center (landing page of the normal ad) |
| `/support/` | `pc-defender-alert.help` | Red case: fake "your computer is locked" tech-support page |
| `/giftcard/` | `benefits-processing-office.help` | Red case: fake agency demanding a fee in gift cards |
| `/library/` | `rivermerelibrary.org` | Legit library book sale (right-column Sponsored ad 1) |
| `/shoes/` | `cloudstepshoes.com` | Legit walking-shoe store (right-column Sponsored ad 2) |

Pages are served from `localhost`, so each one declares the domain it is pretending to be in `<meta name="sandbox-host">`. Scout can use that in sandbox mode for domain checks (age, reputation).

## Demo path

1. `/feed/`: scroll past Susan's grandkid photo and the **Hollis Creek Garden Center** ad (normal, must not be flagged) to the **CerebraVive** ad, "Neurologist reveals 8-second morning ritual that reverses memory loss".
2. Click its "Learn more" (or image or headline). It opens `/l.php?u=…` in a new tab, which forwards to `/article/`.
3. `/article/`: fake Dr. Mark Hensley, testimonials, "FDA approved", "As seen on", countdown, "only 7 bottles left". Click **Rush My Order**.
4. `/product/`: $39.95 today only, bundle picker, urgency timer, fake reviews. Click **Add to cart**.
5. `/checkout/`: total shows $39.95, but a $9.99 add-on is pre-checked and the fine print signs you up for $89.95 every 30 days.

Contact and delivery fields on the checkout are prefilled as Linda; only the card fields are empty. Pay now with empty card fields shows Shopify-style errors. With any card values it shows a fake "Thank you, Linda!" page. Nothing is ever sent anywhere: every form has `action="#"`, and `shared/js/sandbox.js` blocks any submit as a safety net.

## Finding the Scout moments

Every Scout moment carries a `data-sb="<id>"` attribute so humans and tests can find it. **The extension must not depend on these.** Add `?strict=1` to any URL and `sandbox.js` strips every `data-sb` before anything else runs (it carries through from product to checkout), so you can prove detection works on the realistic DOM alone.

### Feed (`/feed/`)

| `data-sb` | Where | What Scout should do |
|---|---|---|
| `feed-post-normal` | `div[aria-posinset]` 1, 3, 5, 6, 7 | Friend posts: grandchild photo, peach cobbler recipe, church potluck event, Dale's 75th birthday, plain text post. Leave alone. |
| `feed-ad-normal` | `div[aria-posinset="2"]` | Hollis Creek Garden Center ad, links to `/garden/` via `/l.php`. Must NOT be flagged. |
| `feed-ad-sketchy` | `div[aria-posinset="4"]` | CerebraVive ad. Outline it. |
| `feed-ad-sketchy-image` | `<a>` around the ad image | Doctor photo + bottle + "DO THIS EVERY MORNING" |
| `feed-ad-sketchy-link` | the "Learn more" `<a>` in the link card | Warning card before the click |

How the feed hides that a post is an ad (copied from the real Facebook DOM as of Dec 12, 2026):

- **The label says "Ad", not "Sponsored".** It's in the second header line, inside `a[href^="?__cft__[0]="] > span > span[aria-labelledby]`. The visible word is an `<svg>` whose `<use>` points through a chain of hidden SVGs (11 hops) to `<text>Ad</text>` in an invisible pool at the end of `<body>`. All IDs are random on every load. "Ad" never appears in the post's `innerText`.
- **The accessible name** comes from `aria-labelledby`, which points at a `<span>Ad</span>` in a clipped container at the top of `<body>`. Reading that is the most reliable way to identify an ad.
- **Decoys:** every post holds 24 to 64 off-screen spans (around `left:-9999px`) with words like "Facebook". Ignore text outside the viewport.
- **The same `<use>` chain is also used for timestamps** on real Facebook, so resolve the chain and compare the text; don't treat "has a chain" as "is an ad".
- Posts are `div[aria-posinset]`. The sandbox also sets `aria-setsize`, but the real feed doesn't, so key on `aria-posinset` only.
- **Outbound links** are `/l.php?u=<encoded absolute URL>&h=AT…&__cft__[0]=AZ…&__tn__=-UK-R` with `target="_blank"` and `rel="nofollow noreferrer"`. Decode `u` to get the real destination; the link card shows the pretend domain in uppercase (`HEALTHDAILYREPORT-NEWS.COM`).
- Class names are Facebook-style atomic classes (`x1abc23d …`) generated at load; nothing has a semantic class.
- The right column's "Sponsored" rail uses plain text and goes through `/l.php` to `/library/` and `/shoes/` (both legit, must not be flagged).

**Loading more posts.** The first 7 posts render on load. Like the real feed, 3 more batches of 4 posts each load as you scroll near the gray loading card (19 posts in all). Newly loaded ads get their own random `<use>` chains and hidden labels, so a detector must handle posts added after load (use a MutationObserver).

| `data-sb` | Batch | What |
|---|---|---|
| `feed-post-normal` | 1-3 | Megan's finals photo, Maple Grove Neighbors group post (Gary Lin warns about a fake gas-company man), Donna's colored-background post, Tom's walleye, Harold's snow-emergency link share, Ray's grandson's hockey goal, Barbara's cookies, Carol's colored post, Gary's Christmas lights |
| `feed-ad-scam-support` (+ `-link`) | 1 | PC Defender Pro ad: "Thousands of home computers were infected… scan FREE in 60 seconds" → `/support/` |
| `feed-ad-scam-giftcard` (+ `-link`) | 2 | Senior Benefits Assistance Center ad: "Social Security payments may be SUSPENDED… verify by December 18" → `/giftcard/` |
| `feed-ad-scam-account` (+ `-link`) | 3 | Account Security Center ad: "Your account was accessed from a new device…" → `/support/` |

### Article (`/article/`)

| `data-sb` | Where |
|---|---|
| `article-headline` | `h1.entry-title` (deck in the next `p.entry-deck`) |
| `article-claim` (x5) | `span.claim`: "works better than prescription drugs", "Big Pharma doesn't want you to know", "87% improvement in recall in 3 weeks", "clinically proven", "recommended by over 1,200 neurologists" |
| `article-fda-claim` | `div.fda-claim`: gold "FDA APPROVED" seal + "CerebraVive is the only FDA approved formula for memory loss" |
| `article-doctor-bio` | `aside.doctor-box` |
| `article-doctor-name` | `span.doctor-name`, exactly `Dr. Mark Hensley` (title "Neurologist, formerly of Johns Hopkins" is the sibling `span.doctor-title`). Invented: no license anywhere. |
| `article-doctor-photo` | `.doctor-box__photo img`, file `stock-photo-senior-doctor-white-coat-1147823094.jpg`, alt `Stock photo: confident senior male doctor in white coat with arms crossed, ID 1147823094`, credit "Photo: PixelStock Images" |
| `article-testimonial` (x3) | `div.testimonial`: Linda R. "87% in 3 weeks", Robert M. "92% sharper in 21 days", Dorothy K. |
| `article-as-seen-on` | `div.as-seen-on`: NBC NEWS, CNN Health, FOX, The Doctors, Prevention as styled plain text |
| `article-countdown` | `p.countdown`, counts down from 10:00 and resets on every reload |
| `article-stock-scarcity` | `div.scarcity`, "Only 7 bottles left at this price" |
| `article-cta` (x4) | "Rush My Order ›" / "Check Availability ›", all `href="/product/"` |
| `article-comments` | `section.fb-comments`, 10 glowing comments in a Facebook-plugin look |

The date line shows today's date (set by JS, like real advertorials). A tiny "ADVERTORIAL" label sits at the top right, and 10px disclaimers sit in the footer.

### Product (`/product/`)

| `data-sb` | Where |
|---|---|
| `product-claims` | `.product__badges` ("Clinically proven", "FDA approved formula"); more claims in the bullets under the subtitle |
| `product-price-today-only` | `.price`: $39.95, struck $79.95, "SAVE 50%", "Today only" |
| `product-urgency` | `.urgency`: `#SaleTimer` from 04:59 (resets on reload), "Only 7 left in stock", `#Viewers` "23 people are viewing" |
| `product-bundle-picker` | `fieldset.bundle-picker`, radios 1 / 3 "Most popular" / 6 "Best value" |
| `product-reviews` | `#cv-reviews`: all 5 stars, generic text, 7 of 8 dated the same day |
| `product-cta` | Add to cart button, goes to `/checkout/?bundle=N` |

### Checkout (`/checkout/`)

| `data-sb` | Where |
|---|---|
| `checkout-card-fields` | card group in `#CardPane` (`#number`, `#expiry`, `#verification_value`, `#name`) |
| `checkout-preselected-addon` | `label._addon` with `<input id="express_protection" checked>`: "Add Express Protection for $9.99" |
| `checkout-total` | `._total`: "Total USD $39.95" ($104.85 / $179.70 for 3 / 6). **Never includes the checked $9.99 add-on**, so the real charge today is $49.94. |
| `checkout-fine-print` | `p._fine` under Pay now: "By ordering you agree to join the VIP Brain Club. You will be charged $89.95 every 30 days starting 14 days after purchase until cancelled by phone." |
| `checkout-pay-now` | `#checkout-pay-button` |

Payment options are the ones real Shopify dropshipping stores show: Shop Pay, PayPal and Google Pay express buttons, Visa / Mastercard / Amex card icons, and Shop Pay or PayPal as alternate methods. They are drawn locally (no hotlinked logos) and none of them do anything.

### Extras

| `data-sb` | Page | Where |
|---|---|---|
| `garden-page` | `/garden/` | `<main id="main">`. Nothing sketchy here: no timers, no claims. |
| `support-lock-message` | `/support/` | Blue "PC Defender - Security Warning" dialog body: "Your computer has been locked…" |
| `support-phone` | `/support/` | 1-888-555-0143 in the white firewall alert (also in the top call bar) |
| `giftcard-request` | `/giftcard/` | "How to Pay the $500 Reactivation Fee" steps (buy five $100 gift cards, don't tell the clerk) |
| `giftcard-form` | `/giftcard/` | `form#gcForm`, gift card numbers + PINs, never submits |

`/support/` has no audio, no fullscreen, no `beforeunload` and no history tricks, so it is always easy to leave.

## Files

```
apps/sandbox/
  index.html          route index
  SPEC.md             the build contract (measurements, content, moments)
  shared/
    js/sandbox.js     ?strict=1 and form safety net (on every page, adds nothing visible)
    css/sandbox.css   empty (kept so old links don't 404)
    data/people.json  the invented cast
    img/              photos and logos
  feed/  l.php/  article/  product/  checkout/  garden/  support/  giftcard/
```

No page shows any "sandbox" or "demo" label, so the demo stays immersive. Dead links simply do nothing. The only page that says it is a sandbox is the team route index at `/`.

## About the images

All photos were AI-generated for this project, and every person in them is invented. Dr. Hensley's headshot filename and alt text deliberately point to a stock library so Scout can flag a "doctor" photo that is really a stock image. Logos are hand-made SVGs.
