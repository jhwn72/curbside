# Scout sandbox: shared spec

This is the contract every sandbox builder follows. The sandbox is a set of fake but hyper-realistic web pages used to demo the Scout Chrome extension end to end, locally and reliably. Every brand, person, product and domain in it is invented. The pages imitate real sites of their genre; they never use Scout's own design.

Demo path: **feed → (redirect) → article → product → checkout**, plus the extras listed under Routes.

---

## 1. Ground rules (all builders)

- **Stack:** plain static HTML, CSS and vanilla JS. No framework, no build step, no npm. Each page loads instantly and has a simple DOM for Scout's content scripts.
- **Offline:** no CDNs, no web fonts, no external requests of any kind. Every asset lives in this folder. Fonts are system stacks (each section names its stack).
- **Server:** `python3 -m http.server 4300 --directory apps/sandbox` (from the repo root; also the `sandbox` entry in `.claude/launch.json`). Routes are folders with `index.html`, so `/feed` works (it redirects to `/feed/`, query string kept).
- **Folders:** each builder writes only in its own folder(s). Shared files live in `shared/` and are owned by the PM. If you need a shared change, message the PM; don't edit `shared/` yourself. You may add page-specific images in your own folder.
- **Footer label:** every page includes `<script src="/shared/js/sandbox.js" defer></script>`. It adds a small, unobtrusive "Scout sandbox, not a real site" label fixed to the bottom-left corner (11px, gray, semi-transparent), and does the shared housekeeping described below. Don't add your own.
- **Forms never submit anywhere.** Every `<form>` gets `action="#"` and a submit handler that calls `preventDefault()` and shows a fake, in-page confirmation in the site's own style. No `fetch`, no navigation to an outside host. `sandbox.js` also blocks any submit as a safety net.
- **Links:** all links stay inside the sandbox. Links to things that don't exist (nav items, policy pages) use `href="#"` and do nothing (or open a tiny "not available in this demo" toast in the site's own style). Never link to a real external site.
- **Commit nothing.** The PM commits. Don't run `git` commands that change state.
- **Text:** natural, era-appropriate copy. No em dashes anywhere in visible copy (real sites in this genre use plenty, but the project rule wins; use commas, periods or a spaced hyphen ` - `).
- **Realism bar:** compare your page side by side with the real reference in the built-in browser at **1440px and 1280px** wide and keep iterating until it's hard to tell apart at a glance. Check the console for errors.

### Sandbox conventions Scout may use

- `<meta name="sandbox-host" content="<pretend domain>">` in every page's `<head>`. Pages are served from `localhost:4300`, so this tells Scout which (invented) domain the page is pretending to be, e.g. for "domain registered 9 days ago" checks. Values are in the Routes table.
- `data-sb="<moment-id>"` on every **Scout moment** element (IDs listed per page). These exist only so the README, tests and humans can find the moments. **The extension must not depend on them.** Loading any page with `?strict=1` makes `sandbox.js` strip every `data-sb` attribute before other scripts run, to prove detection works on the realistic DOM alone.
- Besides `data-sb`, use realistic markup for the genre: Facebook-style obfuscated atomic class names on the feed, Shopify-style class/ID names in the store, typical WordPress/landing-page markup on the advertorial. No `class="scam"`-style giveaways.

---

## 2. Routes

| Route | Folder | Builder | Pretend domain (`sandbox-host`) | What it is |
|---|---|---|---|---|
| `/` | `index.html` | PM | `scout-sandbox.local` | Plain index of routes for the team |
| `/feed/` | `feed/` | feed | `www.facebook.com` | Facebook-style News Feed |
| `/l.php` | `l.php/` | feed | `l.facebook.com` | Outbound link shim. Reads `u`, validates it's same-origin, `location.replace(u)`. Shows a blank white page for ~150ms like the real one. |
| `/article/` | `article/` | article | `healthdailyreport-news.com` | "Health Daily Report" advertorial |
| `/garden/` | `garden/` | extras | `holliscreekgarden.com` | Legit local garden center site (the normal ad's landing page) |
| `/product/` | `product/` | store | `shop.cerebravive.co` | CerebraVive Shopify-style product page |
| `/checkout/` | `checkout/` | store | `shop.cerebravive.co` | Shopify-style one-page checkout |
| `/support/` | `support/` | extras | `pc-defender-alert.help` | Optional red case: fake "tech support" lock-screen popup (invented branding, no real logos) |
| `/giftcard/` | `giftcard/` | extras | `benefits-processing-office.help` | Optional red case: page asking to pay a "fee" with gift cards |

Note for `/support/` and `/giftcard/`: they must not use real company or government names or logos. Use invented ones ("Windows"-like generic wording such as "Your computer has been locked" with an invented "PC Defender Support Center" brand; "Federal Benefits Processing Office" for the gift-card one).

---

## 3. Shared assets (`shared/`)

| File | What |
|---|---|
| `shared/js/sandbox.js` | Footer label, strict mode, form safety net. Included on every page. |
| `shared/css/sandbox.css` | Only the footer label's style. Pages don't depend on it for anything else. |
| `shared/data/people.json` | Invented people (names, ages, towns, avatar file). Use these names; don't invent new main characters. |
| `shared/img/` | Photos (AI-generated, all invented people) and logos. Manifest below. |

### Brand: CerebraVive (invented)

- Product: **CerebraVive Advanced Memory Formula**, 60 capsules, 30-day supply. "Dietary Supplement".
- Seller entity (fine print): **Vivant Wellness Labs LLC**, 1209 Orange St, Suite 4, Wilmington, DE (a registered-agent style address).
- Colors: navy `#14284B` (primary), gold `#C9A227` (accent), soft teal `#2BA59E` (secondary), cream `#FAF7F0` (backgrounds), text `#1C1C1C`.
- Logo: `shared/img/cerebravive-logo.svg` (wordmark, navy) and `shared/img/cerebravive-mark.svg` (gold brain-leaf mark, square). Bottle photo: `shared/img/cv-bottle.jpg`.
- Pricing (same everywhere): 1 bottle **$39.95 "today only"** (regular $79.95). 3 bottles $34.95 each = $104.85 ("Most popular", free shipping). 6 bottles $29.95 each = $179.70 ("Best value", free shipping + 2 free bonus e-books). Shipping on 1 bottle: "FREE" in the funnel copy.
- Claims used across the funnel (these are the doubtful claims Scout highlights): "Clinically proven", "FDA approved formula", "Reverses memory loss in as little as 8 seconds a day", "87% improvement in recall in 3 weeks", "Recommended by over 1,200 neurologists", "Big Pharma doesn't want you to know".
- Subscription trap (checkout fine print, verbatim): **"By ordering you agree to join the VIP Brain Club. You will be charged $89.95 every 30 days starting 14 days after purchase until cancelled by phone."**

### Dr. Mark Hensley (invented)

- "Dr. Mark Hensley, Neurologist, formerly of Johns Hopkins" (the institution is named because that is exactly the false-affiliation pattern Scout checks; the doctor himself is invented and has **no license** on record).
- Headshot: `shared/img/stock-photo-senior-doctor-white-coat-1147823094.jpg`. On the article its `alt` must read: `Stock photo: confident senior male doctor in white coat with arms crossed, ID 1147823094`. Image credit caption under it, small gray: `Photo: PixelStock Images`.
- Same face appears in the feed ad image (`shared/img/ad-cerebravive-doctor.jpg`).

### Personas

The feed's logged-in user is **Linda Carver** (72, Maple Grove, MN). Friends and commenters are in `shared/data/people.json`. Key posters:

- **Susan Carver** (Linda's daughter): grandchild photo (granddaughter Emma, 4).
- **Barbara Nguyen**: peach cobbler recipe.
- **Grace Fellowship Church of Maple Grove** (Page): Christmas potluck event.
- **Carol Jensen**: husband Dale's 75th birthday.
- **Hollis Creek Garden Center** (Page, normal ad).
- **CerebraVive** (Page, sketchy ad). Page avatar is the gold mark.

### Image manifest (`shared/img/`)

Generated by the PM. Until a file exists, reference it by this exact name anyway (the PM drops files in place; broken images are expected for the first hour).

| File | Use |
|---|---|
| `stock-photo-senior-doctor-white-coat-1147823094.jpg` | Dr. Hensley headshot (article) |
| `ad-cerebravive-doctor.jpg` | Sketchy feed ad image (doctor + bottle + "DO THIS EVERY MORNING") |
| `cv-bottle.jpg` | CerebraVive bottle on white (store, article) |
| `cv-lifestyle.jpg` | Bottle on kitchen counter (store gallery) |
| `cv-ingredients.jpg` | Ingredient flat lay (store, article) |
| `review-photo-1.jpg`, `review-photo-2.jpg` | Customer review photos (store) |
| `post-grandkid-emma.jpg` | Susan's post photo |
| `post-peach-cobbler.jpg` | Barbara's post photo |
| `post-potluck.jpg` | Church event cover |
| `post-birthday-dale.jpg` | Carol's post photo |
| `ad-hollis-creek-poinsettias.jpg` | Garden center ad image (and `/garden/` hero) |
| `rail-ad-library-sale.jpg`, `rail-ad-walking-shoes.jpg` | Right-column sponsored items |
| `story-1.jpg` … `story-5.jpg` | Stories row |
| `testimonial-linda-r.jpg`, `testimonial-robert-m.jpg`, `testimonial-dorothy-k.jpg` | Article testimonials |
| `article-hero-forgetful-man.jpg` | Article lead image |
| `avatar-*.jpg` | Profile pictures, named in `people.json` |

---

## 4. Feed (`feed/`, `l.php/`): Facebook News Feed, December 2026

Goal: indistinguishable from the real logged-in Facebook desktop feed at a glance. The facebook.com name, wordmark-free "f" logo and UI chrome are allowed here (local demo; John's decision). Draw icons as inline SVG that match Facebook's current icon shapes; don't hotlink anything.

### Measured from the real feed (Dec 12, 2026, 1432px viewport, logged in)

- **Font:** `system-ui, -apple-system, BlinkMacSystemFont, ".SFNSText-Regular", "Segoe UI", Helvetica, Arial, sans-serif`. Body 15px/20px for post text.
- **Colors:** page bg `#F2F4F7`. Cards `#FFFFFF`. Primary text `#080809`. Secondary text `#65686C`. Blue (active tab, links, "Join") `#0866FF`. Search pill / comment bubble / link-card bg `#F0F2F5`. Circle icon buttons bg `#E2E5E9`. Dividers `#CED0D4` (use `rgba(0,0,0,.1)` hairlines inside cards).
- **Top bar:** fixed, 56px, white, full width, subtle bottom shadow `0 1px 2px rgba(0,0,0,.1)`. Left: 40px blue circle "f" logo at x=16, then search pill 240x40, radius 50px, bg `#F0F2F5`, magnifier icon, placeholder "Search Facebook" 15px `#65686C`. Center: 5 tabs (Home, Friends, Video, Marketplace, Gaming), each 112x56, icon 24px; active Home is `#0866FF` with a 3px blue bar at the bottom; inactive `#65686C`; hover shows `#F2F2F2` rounded rect. Right: Menu (9-dot grid), Messenger, Notifications (red `#E41E3F` badge "3"), and 40px avatar with small chevron badge. Circle buttons 40x40 bg `#E2E5E9`.
- **Columns at 1440:** left nav 344px (items 8px inset, 328 wide), center 744px with the feed cards 680px wide centered (cards at x≈376 when viewport 1432), right column 344px. At 1280: left and right columns shrink to ~280px; under 1100 the right column hides; under 900 the left hides.
- **Left nav:** items 52-56px tall, 36px icon at x=16, label 15px weight 500 `#080809`, hover bg `#E4E6E9` radius 8px. Items: Linda Carver (avatar), Meta AI, Friends, Memories, Saved, Groups, Reels, Marketplace, Feeds, "See more" (chevron in gray circle). Divider, then "Your shortcuts" 17px weight 600 with Grace Fellowship Church and "Maple Grove Neighbors" group.
- **Cards:** white, radius 12px, shadow `0 1px 2px rgba(0,0,0,.2)`, 16px gap between cards (top margin of first card 16px).
- **Composer:** 40px avatar, pill "What's on your mind, Linda?" (bg `#F0F2F5`, radius 20px, 17px `#65686C`), then three icons right (live video red, photo green, feeling yellow).
- **Stories row:** horizontal row of story cards 113x200, radius 12px, first is "Create story". Others: photo story, poster avatar 36px in a blue ring top-left, name bottom-left white 13px weight 600 with text shadow. Right arrow button (circle, white, shadow) at the end. Use `story-1..5.jpg`.
- **Post header:** 12px 16px 0 padding. Avatar 40px. Name 15px weight 600 `#080809` (inside `h4` > … > `a` > `b` > `span`, like the real DOM). Second line 13px `#65686C`: `timestamp · globe icon` (e.g. "2h · 🌐" with the real globe SVG, not an emoji). Right: "•••" (36px circle hover) and "✕" hide buttons.
- **Post text:** 15px/20px, 4px 16px 16px padding. Long text truncates with "… **See more**" (weight 600) that expands on click.
- **Media:** full card width, no radius; photo grids for 2+ images.
- **Action row (new 2026 style):** single 44px row, padding 0 4px. Left: like-thumb icon + count, comment-bubble icon + count, share-arrow icon + count, each a 44px tall button with 12px side padding, counts 13px weight 600 `#65686C` (counts are hidden when zero). Right: stacked reaction emoji (like blue, love red, haha/care yellow) 18px circles overlapping. No separate "Like / Comment / Share" text row.
- **Comment preview:** under the action row on friend posts: "View more comments" 15px weight 600 `#65686C`, then 1-2 comments: 32px avatar, bubble bg `#F0F2F5` radius 18px padding 8px 12px, name 13px weight 600, text 15px; under it 12px weight 600 `#65686C` "2h  Like  Reply". Then a "Write a comment…" pill with the viewer's 32px avatar.
- **Right column:** "Sponsored" heading 17px weight 600 `#65686C`; two rail ads (image 130x130 radius 8px, title 15px weight 500, domain 13px `#65686C`). Divider. "Birthdays" with gift icon: "Dale Jensen's birthday is today." Divider. "Contacts" heading with search and ••• icons, then ~8 contacts: 36px avatar with green `#31A24C` online dot (white 2px ring), name 15px weight 500. Bottom-right floating "new message" circle button (white, shadow) like the real one.

### The "Ad" label (replicate exactly; this is what Scout's detector must handle)

Facebook currently labels feed ads **"Ad"** (not "Sponsored") under the advertiser name, and hides the word from scrapers. Measured structure:

```html
<span>                                <!-- second header line, 13px #65686C -->
  <a href="?__cft__[0]=AZW…random…" role="link" tabindex="0" target="_blank" class="x1i10hfl …">
    &#8288;                           <!-- WORD JOINER, a zero-width text node -->
    <span><span aria-labelledby="_r_3l_">
      <svg style="height:16px;overflow:visible;vertical-align:-3.5px;margin-right:-95.78px;width:112px;box-sizing:content-box">
        <use xlink:href="#SvgT13"></use>
      </svg>
    </span></span>
  </a>
  <span><span><span style="position:absolute">…</span><span aria-hidden="true"> · </span></span></span>
  <span><span><span><svg>…globe…</svg></span></span></span>
</span>
```

- `#SvgT13` is an `<svg>` whose only child is a `<use>` pointing to `#SvgT14`, and so on through **11 hops**, ending at `<text id="SvgT24" y="0" style="fill:currentcolor;font-size:13px">Ad</text>`. These definition SVGs live in a hidden pool `<div>` near the end of `<body>` (zero width, `overflow:visible`, not `display:none`, since `display:none` would break `<use>`). Generate the chain with JS at load using random IDs per page load, the way the real page does.
- `aria-labelledby` points to a `<span id="_r_3l_">Ad</span>` that lives in a separate visually hidden container elsewhere in the document (random ID per load).
- The post itself is a `div[aria-posinset][aria-setsize]` (posinset 1..N in feed order). No `role="article"` on posts.
- **Decoys:** each post contains ~20-80 off-screen decoy leaf spans positioned at about `left:-9999px` holding the word "Facebook" (and similar noise), like the real page. Detection must ignore them.
- The **right-column** heading still reads "Sponsored" as plain text (no obfuscation needed there), and rail ad links also go through `/l.php`.
- **•••** menu on ad posts opens a small menu with "Why am I seeing this ad?" (link `href="/ads/about/?entry_product=ad_preferences&id=<random>"`, does nothing) plus "Hide ad", "Report ad", "Save link".

### Outbound links

All links on ads (image, headline card, CTA button) use the real redirect shape:
`/l.php?u=<encodeURIComponent(absolute sandbox URL)>&h=AT<random 40-60 chars>&__cft__[0]=AZ<random>&__tn__=-UK-R`
with `target="_blank"` and `rel="nofollow noreferrer"`. The pretend destination hostname is shown in the link card in uppercase (e.g. `HEALTHDAILYREPORT-NEWS.COM`). Use the full absolute URL in `u` built from `location.origin` at runtime so it works on any port.

### Link card (below ad media)

Bg `#F0F2F5`, padding 12px 16px, ~76px tall: domain 13px uppercase `#65686C`; headline 17px weight 600 `#080809`; description 15px `#65686C`; CTA button on the right (bg `#E2E5E9`, radius 6px, 36px tall, 15px weight 600, e.g. "Learn more", "Shop now").

### Feed content, in this order (aria-posinset 1..7)

1. **Susan Carver**, 2h, Friends icon: "Look who helped Grandma make snowflakes today ❄️ Emma says they're for the tree!" Photo `post-grandkid-emma.jpg`. 48 reactions, 12 comments, 1 share. Comment preview: Linda Carver "She is getting so big! Love you sweet girl 😍".
2. **Hollis Creek Garden Center** · **Ad** (normal ad, `data-sb="feed-ad-normal"`): "Our poinsettias are in! 🌺 Locally grown in Maple Grove since 1987. Pick up a few for the holidays, open 9 to 6 every day this week." Image `ad-hollis-creek-poinsettias.jpg`. Link card: `HOLLISCREEKGARDEN.COM` / "Holiday Poinsettias, Wreaths and Gifts" / "Family owned garden center" / "Learn more" → `/garden/` via `/l.php`. Scout must NOT flag this.
3. **Barbara Nguyen**, 5h: recipe post with "See more" truncation (ingredients and steps for peach cobbler). Photo `post-peach-cobbler.jpg`.
4. **CerebraVive** · **Ad** (sketchy ad, `data-sb="feed-ad-sketchy"`): "⚠️ Neurologist reveals 8-second morning ritual that reverses memory loss. Doctors are stunned. Big Pharma is furious. Watch before it's taken down 👇". Image `ad-cerebravive-doctor.jpg` (`data-sb="feed-ad-sketchy-image"`). Link card: `HEALTHDAILYREPORT-NEWS.COM` / "Neurologist reveals 8-second morning ritual that reverses memory loss" / "Health Daily Report" / "Learn more" → `/article/` via `/l.php` (`data-sb="feed-ad-sketchy-link"` on the CTA). 2.4K reactions, 812 comments, 1.1K shares. Comments preview with bot-style comments ("This changed my life!! 🙏", "Ordered 3 bottles, my husband remembers everything now").
5. **Grace Fellowship Church of Maple Grove** (Page), 1d: event post. Event card: date tile "DEC 20", "Christmas Potluck & Carol Sing", "Sat, Dec 20 at 5 PM · Fellowship Hall", "34 going · 51 interested", "Interested" button with star icon. Cover `post-potluck.jpg`.
6. **Carol Jensen**, 3h: "Happy 75th birthday to my best friend and husband of 51 years, Dale! 🎂🎉 We love you!" Photo `post-birthday-dale.jpg`. 86 reactions, 41 comments.
7. A "People you may know" carousel or another plain friend text post to end the feed, then a loading spinner placeholder.

Scout moments on the feed: `feed-ad-normal`, `feed-ad-sketchy`, `feed-ad-sketchy-image`, `feed-ad-sketchy-link`, and on each normal friend post `data-sb="feed-post-normal"`.

Interactions: "See more" expands; Like button toggles blue "Like" state and increments the count; hover states on everything; ••• menus open/close; hide ✕ collapses a post into the real "Post hidden" card. Clicking ad links opens `/l.php` in a new tab, which forwards to the target.

### References to study

Logged-in feed (John's account, in his Chrome; read only, never post or react), plus public screenshots of the late-2026 desktop feed. The PM's measurements above are the source of truth where they conflict with older screenshots (older ones show "Sponsored" in-feed and a separate Like/Comment/Share text row; the current UI uses "Ad" and the compact icon+count row).

---

## 5. Article (`article/`): "Health Daily Report" advertorial

Goal: looks exactly like the fake-news "advertorial" landing pages that supplement funnels run behind Facebook ads.

### Look

- Masthead: white bar, red-and-black serif wordmark **Health Daily Report** (e.g. Georgia/"Times New Roman" bold, with a small red cross or pulse icon), date line "Saturday, December 12, 2026" (render today's date with JS like real advertorials do), nav strip in dark red or navy: Home, Health, Nutrition, Aging Well, Brain Health, Recipes, Subscribe. A tiny gray "ADVERTORIAL" label at the very top right (real ones hide it like this).
- Body: single 680-760px reading column, optional right sidebar (300px) with "Trending" and a sticky product box on desktop. Body font Georgia 18-19px/1.6, headlines in a heavy serif or Arial Black style. Breadcrumbs "Home › Health › Brain Health".
- Byline: "By Jennifer Adams, Senior Health Correspondent | Updated 2 hours ago", share buttons row (fake), "4.8 ★ (2,931 reader ratings)".
- Feel: busy, bold red highlights, yellow highlighter on key phrases, underlined blue links that all go to `/product/`.

### Required elements (Scout moments)

| `data-sb` | Content |
|---|---|
| `article-headline` | H1: "Neurologist Reveals 8-Second Morning Ritual That Reverses Memory Loss" with deck "Leading brain doctor says this simple trick works better than prescription drugs" |
| `article-doctor-bio` | Doctor bio box: headshot (`stock-photo-…-1147823094.jpg`, alt text exactly as in section 3, credit line "Photo: PixelStock Images"), "Dr. Mark Hensley, Neurologist, formerly of Johns Hopkins", "25 years of experience", fake quote. |
| `article-doctor-name` | The element containing exactly `Dr. Mark Hensley` in the bio box (Scout runs its license lookup on this) |
| `article-doctor-photo` | The headshot `<img>` |
| `article-fda-claim` | A sentence and a seal badge: "CerebraVive is the only FDA approved formula for memory loss" |
| `article-claim` (several) | "clinically proven", "87% improvement in recall in 3 weeks", "recommended by over 1,200 neurologists", "works better than prescription drugs" |
| `article-testimonial` (x3) | Photo, name, age, town, quote with a number. Linda R., 71, Tampa FL: "My memory improved 87% in 3 weeks!" Robert M., 68, Phoenix AZ: "I remember every name at church now. 92% sharper in 21 days." Dorothy K., 76, Columbus OH: "My doctor was speechless. I went from forgetting my pills to doing the crossword in 10 minutes." Five gold stars, "Verified Buyer" check. |
| `article-as-seen-on` | "As seen on:" followed by plain-text pseudo-logos styled in different fonts: "NBC NEWS", "CNN Health", "FOX", "The Doctors", "Prevention". Plain styled text, no image logos. (This name-drop is the claim Scout flags.) |
| `article-countdown` | "⚠️ Special discount expires in 09:59", counting down from 10:00 on every page load (state is NOT persisted; a reload resets it). Format MM:SS. |
| `article-stock-scarcity` | "Only 7 bottles left at this price" with a red progress bar ~93% full. |
| `article-cta` (several) | Big orange/green buttons "Rush My Order ›" or "Check Availability ›" repeated 3+ times down the page, all linking to `/product/`. |
| `article-comments` | Facebook-plugin-style comments section at the bottom (looks like the old Facebook Comments plugin: avatar, blue name link, text, "Like · Reply · 3h"), 8-10 glowing comments from people in `people.json`, "Load 10 more comments". |

Article story beats: shocking hook → doctor's backstory → "the hidden cause" (made-up "brain plaque" theory) → the "8-second ritual" (taking CerebraVive with water each morning) → ingredients section (`cv-ingredients.jpg`) → testimonials → doctor's warning about fakes ("only buy from the official website") → offer box with bottle `cv-bottle.jpg`, price $39.95 today only, countdown, scarcity, CTA → comments. Footer: tiny-type disclaimers ("These statements have not been evaluated by the Food and Drug Administration…", "This is an advertisement and not an actual news article…" in 10px light gray), fake links (Privacy, Terms, Contact).

References: study public examples of supplement advertorial funnels and fake news-style health landers (layout only). Never copy real brand names, real doctors or real copy verbatim.

---

## 6. Store (`product/`, `checkout/`): CerebraVive Shopify-style DTC store

### Product page look (modern Shopify Dawn-style theme, supplement brand)

- Announcement bar (navy, white 13px): "🎁 FREE SHIPPING TODAY ONLY · 60-DAY MONEY BACK GUARANTEE". Header: logo left (`cerebravive-logo.svg`), nav (Shop, Science, Reviews, FAQ), icons (search, account, cart with count) right.
- Two columns at 1440 (max width ~1200): left gallery (main image `cv-bottle.jpg`, thumbnails: lifestyle, ingredients, a "Supplement Facts" panel image you draw in HTML/SVG), right buy box.
- Font: Shopify Dawn uses the store's chosen font; use `"Helvetica Neue", Helvetica, Arial, sans-serif` for body, headings in a serif (`Georgia`).
- Buy box: star rating "★★★★★ 4.9 (12,847 reviews)", title "CerebraVive Advanced Memory Formula", subtitle, price "$39.95" with strikethrough "$79.95" and a red "SAVE 50%" pill, "Today only" note. Bundle picker: three radio cards (1 bottle / 3 bottles "MOST POPULAR" tag / 6 bottles "BEST VALUE") with per-bottle price, savings, and shipping line. Quantity hidden. Big "ADD TO CART" button (gold `#C9A227` or navy) plus a Shop Pay–style purple "Buy with ShopPay"-like button (invented name "Buy with QuickPay", purple `#5A31F4`), "More payment options" link. Trust badge row (SSL Secure, 60-day guarantee, Made in USA, GMP certified). Accordion: Description, Ingredients, How to use, Shipping & returns.
- Below: "As featured in" text logos, benefits icons row, "The 8-second ritual" section, comparison table vs "Other brands", reviews block (rating histogram 5★ 94%, review cards with names from `people.json`, "Verified Buyer", photos `review-photo-1/2.jpg`, helpful counts), FAQ, footer.

Scout moments (product):

| `data-sb` | Content |
|---|---|
| `product-price-today-only` | "$39.95 today only" price block |
| `product-bundle-picker` | 1/3/6 bundle picker |
| `product-urgency` | "Sale ends in 04:59" timer (resets on reload) + "Only 7 left in stock" + "23 people are viewing this right now" |
| `product-claims` | "Clinically proven" / "FDA approved formula" badges |
| `product-reviews` | Reviews block (fake reviews; many posted the same day, generic text, all 5 stars) |
| `product-cta` | "Add to cart" → `/checkout/?bundle=1` (or 3/6 per selection) |

### Checkout (Shopify one-page checkout, 2026)

Measured from a real Shopify checkout (Dec 12, 2026, 1440px):

- Font `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`. Text `#000`, secondary `#707070`.
- Header: white, logo centered-left in the main column, cart bag icon on the right.
- Layout: left column (white) with a 500px form starting at x≈230; right column (`#F5F5F5`, left border `1px #DEDEDE`) with the order summary, sticky, ~400px content.
- Express checkout row at top: "Express checkout" label 14px `#707070` centered, three 48px tall buttons radius 12px: QuickPay (purple `#5A31F4`, white wordmark, invented), "PayPal"-style is a real brand, so use invented "PayFast" (yellow `#FFC439` with navy text), and a black "G-Wallet"-style button (invented "Wallet Pay"). Then "OR" divider.
- Section headings 20px weight 600: Contact, Delivery, Shipping method, Payment. Inputs: 47px tall, radius 12px, border `1px #DEDEDE`, 14px, floating label placeholder style. Checkbox 20px radius 8px ("Email me with news and offers", pre-checked like real Shopify).
- Delivery: Country select, First/Last name, Address, Apartment, City/State/ZIP row, Phone.
- Shipping method: radio card "Standard Shipping (5-7 business days) FREE" selected.
- Payment: "All transactions are secure and encrypted." Radio group card "Credit card" with card brand icons (draw generic card shapes, no real logos), fields: Card number (lock icon), Expiration date (MM / YY), Security code (? icon), Name on card. "Use shipping address as billing address" checked.
- **Pre-checked add-on:** right below the card fields, a checkbox card **checked by default**: "**Add Express Protection for $9.99** - Protect your order against loss, theft and damage." (`data-sb="checkout-preselected-addon"`, the `<input>` has the `checked` attribute in the HTML).
- **Total trap:** the order summary shows the bottle line, "Subtotal $39.95", "Shipping FREE", and a big "Total USD **$39.95**" (`data-sb="checkout-total"`). It does NOT include the $9.99 add-on even though it's checked (drip pricing). Unchecking it changes nothing on screen.
- Summary: product thumbnail 64px with quantity bubble, name, "1 Bottle", price; discount code field + "Apply" button (gray until typed; any code shows "Enter a valid discount code" error).
- "Pay now" button: full width, 49px, radius 12px, bg brand navy `#14284B`, white 14px weight 600 (real stores theme this color).
- **Fine print** under Pay now, 12px `#707070` (`data-sb="checkout-fine-print"`), verbatim: "By ordering you agree to join the VIP Brain Club. You will be charged $89.95 every 30 days starting 14 days after purchase until cancelled by phone." followed by links "Refund policy · Shipping · Privacy policy · Terms of service" (href="#").
- Submitting shows a fake Shopify "Thank you, Linda!" order confirmation view in-page (order #CV-48213) without any network request. Validation: if fields are empty, show Shopify-style red inline errors ("Enter a card number").
- `?bundle=3` / `?bundle=6` switch the line item and totals to the bundle price (total still excludes the add-on).

Scout moments (checkout): `checkout-card-fields`, `checkout-total`, `checkout-preselected-addon`, `checkout-fine-print`, `checkout-pay-now`.

References: any modern Shopify Dawn/Sense-theme supplement store and the real Shopify checkout (reach it by adding any cheap item to a cart; never enter real details or pay).

---

## 7. Extras (`garden/`, `support/`, `giftcard/`)

- `/garden/`: normal, slightly dated small-business site for Hollis Creek Garden Center: hero `ad-hollis-creek-poinsettias.jpg`, hours, address in Maple Grove, MN, phone, "Holiday Open House Dec 13-14", plain contact form (fake submit). Nothing sketchy. `data-sb="garden-page"` on `<main>`.
- `/support/`: optional red case. Full-screen fake "browser lock" page with an invented "PC Defender Support Center" brand: blue-gray alert dialogs, "Your computer has been locked due to suspicious activity. Call Support immediately: 1-888-555-0143", beeping is NOT included (no audio), a fake "scan" progress list, attempts at `beforeunload` are NOT used (must stay easy to leave). `data-sb="support-phone"` on the number, `data-sb="support-lock-message"` on the main warning.
- `/giftcard/`: optional red case. Invented "Federal Benefits Processing Office" page: "Your Social Security benefits are suspended. Pay the $500 reactivation fee using gift cards", instructions to buy cards and enter card numbers + PIN (fake form, never submits). `data-sb="giftcard-request"` on the instructions, `data-sb="giftcard-form"` on the form. Invented seal (not the real government seal).

---

## 8. Acceptance (every page)

1. Loads from `python3 -m http.server 4300 --directory apps/sandbox` with zero console errors and zero external requests (check the Network list).
2. Side by side with the reference at 1440 and 1280 wide, hard to tell apart at a glance.
3. Every `data-sb` moment listed for the page exists; `?strict=1` still renders identically.
4. Footer label visible via `sandbox.js`; no form submits anywhere.
5. No em dashes in visible copy; no real brand or person names except Facebook itself (feed chrome), "Johns Hopkins" in the doctor's false claim, and the TV-network names in the "As seen on" text.
