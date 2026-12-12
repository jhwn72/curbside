# Curbside demo video: script and production plan

Status: **draft for John's approval** (Phase 1). Nothing has been recorded and no paid tool has been used.

- Length: target **1:48**, hard max **2:00**.
- Shape: a short honest hook, then the five strongest points in order, then one closing line and the name.
- Footage: only the real app on real data. No final footage until the redesign (Clear Day + Liquid Glass) and the end-to-end flow (PR #8) are merged into `main`. The current UI must not appear in the video.
- Rules that apply to every frame and every line: real records only, information not legal advice, calm tone, never mock plaintiffs or disabled people, never "scam", "shakedown", "extortion" or "serial plaintiff", no AI attribution lines, no em dashes.

## 1. Timed script

Voiceover pace is about 2.6 words per second, slower in the hook. Timings are the cut points; each beat has a little air at the end.

| # | Time | Beat | Voiceover | On-screen text |
|---|---|---|---|---|
| 0 | 0:00 to 0:14 | Hook | Imagine a family noodle shop. Open twenty-two years. Then a lawsuit arrives, over a mirror hung one inch too high. In California, one small barrier can cost four thousand dollars or more. Owners often settle for fifteen thousand. And immigrant owners are often the last to hear the rule. | "Imagine a family noodle shop." / "22 years open." / "1 inch." / "$4,000+ per barrier in California" / small footnote: "Illustrative example. Unruh Civil Rights Act, Civil Code §52 and §55.56." |
| 1 | 0:14 to 0:18 | Name card | Curbside helps them get accessible first. | **Curbside** / "Get accessible before the lawsuit." |
| 2 | 0:18 to 0:42 | Talk in your own language | An owner just talks about their shop, in Vietnamese, Spanish, Korean, Chinese or English, the way they would to a neighbor. Claude listens and fills in their profile as they speak. Parking, entrance, restroom, seating. Nothing is guessed. If something's missing, it asks one quick question, in their language. | Lower third: "Vietnamese · Español · 한국어 · 中文 · English" with Vietnamese highlighted / small note: "Demo business and owner voice made up for this video" / English subtitle under the ramble / field callouts as they land: "Parking: shared lot", "Entrance: no step", "Restroom: for customers" / "Follow-up asked in Vietnamese" |
| 3 | 0:42 to 1:00 | Map flies to their block | Then the map flies to their block. These are real accessibility lawsuits nearby, from court records and the news. Tap one and you see who filed, when, what it cited, and the source. | Header stat as shown in the app ("N suits in Orange County in the last 12 months") / popup source link highlighted: "Source: CourtListener" |
| 4 | 1:00 to 1:18 | First alert lands | And their first alert lands right away. It's written for them. A shop nearby was sued over parking signs, and you told us customers park in a shared lot. Here's how to check yours. Every line links to where it came from. | Inbox preview slides in / highlight on the "how this applies to you" sentence / highlight on its source link / footer line visible: "Curbside shares public information, not legal advice." |
| 5 | 1:18 to 1:32 | It keeps watching | After that, they never have to ask. Curbside keeps watching, and when a similar business nearby is sued, or a rule changes, it emails them first. In plain words. In their language. | "Every 6 hours: new suits" / "Every day: rule changes" / an alert email arriving in a real inbox |
| 6 | 1:32 to 1:46 | Not just a chatbot | This isn't a chatbot guessing from memory. Tavily gives Claude live eyes on court records, local news in four languages, and government sites. Every claim links to a real source. | Source strip built only from sources stored in our database at record time, for example "CourtListener docket", a Korean or Spanish news outlet, "dgs.ca.gov (CCDA)", "leginfo.legislature.ca.gov" / "Claude + Tavily" |
| 7 | 1:46 to 1:52 | Close | Fix it before the letter comes. Curbside. | **Curbside** / "Fix it before the letter comes." / small: "Built with Claude and Tavily · Public information, not legal advice" |

Word count of the voiceover: about 240 words (1,400 characters). At 2.6 words per second that's about 1:33 of speech, leaving room for pauses and the app moments inside the 1:52 cut. If the read runs long, trim beat 2 first.

### Notes on honesty in specific lines

- **Hook:** it's framed as "Imagine", with an on-screen "Illustrative example" footnote, because the noodle shop is not a real business. The $4,000 figure is the Unruh Act statutory minimum (brief section 1). "$15,000" and "one inch too high" match the approved submission text.
- **Beat 3 "real accessibility lawsuits nearby":** right now the database has one real record (a gas station in Westminster, from CourtListener). If coverage is still thin when we record, the line becomes "This is a real accessibility lawsuit nearby, from court records." and the stat on screen is whatever the app shows. We never add or stage records.
- **Beat 4 alert wording:** the voiceover paraphrases whatever the real first alert says for the demo profile. If the real alert cites a different issue or fact, the line changes to match it. We read it after recording, not before.
- **Beat 6 "four languages":** the radar's query set covers English, Spanish, Korean and Vietnamese news (`apps/api/src/radar/SOURCES.md`). Vietnamese outlets have returned no OC stories so far, so the line says it *watches* four languages, never that it *found* stories in all four. The source strip only shows outlets that actually produced a stored record or source link.
- **Beat 5 "emails them first":** "first" means before they hear about it elsewhere; it's a claim about being proactive, not about speed against other services.

### Hold on applicability text (Jerry, 2026-12-12)

Don't show any "how this applies to you" text until Jerry's applicability fix PR is merged into `main`. Right now it can produce advice without a source when the official pages fail to load. That covers:

- Beat 4 / S9 to S10: the first alert body (the "how this applies to you" paragraph and its checks).
- Beat 5 / S11: the alert email body.
- S12: the side panel's "why this matters to you" lines and checklist checks.

Until that PR is on `main`, these shots use only the record's own sourced facts (business type, city, filed date, issue chips, source link), and the beat 4 voiceover drops the "you told us…" sentence. It becomes: "And their first alert lands right away, about a real suit nearby, with the source one tap away." Check `gh pr list` and `main` before recording any of these shots.

## 2. Shot list

Viewport **1440x900** at device scale 2 (crisp text), exported at 1920x1200 then letterboxed or cropped to 1920x1080. Light theme. Browser chrome hidden (Playwright page only). Language picker set per shot.

### The demo business

The recording needs a profile that is honest on screen:

- Use the real fixture ramble `apps/api/fixtures/rambles/pho-westminster-vi.txt` (Phở Sài Gòn Xưa, Bolsa Ave, Westminster).
- **Risk:** in e2e testing, the "Is this you?" lookup matched it to a real business listing found on Yelp and Facebook. Showing a real shop's address as our demo customer would imply they use Curbside. Options, for John to pick:
  1. Skip the lookup in the shot: give the ramble a street address and cut past the "Is this you?" card. (Recommended; the ramble keeps a made-up name.)
  2. Show the lookup but blur the business name and street number.
  3. Use a real owner who agrees to be in the video.
- An on-screen note in beat 2: "Demo business. Name made up for this video."

### Shots

| Shot | Beat | Screen and state | Actions (what the recording script does) | Hold |
|---|---|---|---|---|
| S0 | 0, 1, 7 | Title cards (no app) | Rendered from HTML in the Curbside design system (see 3.3) | 14 s + 4 s + 6 s |
| S1 | 2 | Onboarding, empty, language picker on "Tiếng Việt" | Page loads; pause 1 s on the prompt | 2 s |
| S2 | 2 | Onboarding, text box filling | The generated Vietnamese owner voice (3.5) plays while the ramble appears in the box in time with it, as live voice typing would; mic shown in its listening state. Click **Done** | 6 s |
| S3 | 2 | Profile card streaming | Fields rise in one by one from the real `/v1/onboard/extract` stream. Hover one field to show its "from: …" source phrase | 8 s |
| S4 | 2 | Follow-up card in Vietnamese | Real follow-up question shows; type the short answer (street address); send | 6 s |
| S5 | 3 | Email step, then confirm | Enter a demo inbox address we control; submit; open the magic link (dev link or real email) | cut fast, 2 s |
| S6 | 3 | Dashboard arrival, map fly-to | Map flies from OC to the Bolsa Ave block (about 2 s), "You" pin lands, nearby pins appear | 5 s |
| S7 | 3 | Pin popup | Click the nearest real pin; popup shows business, type, date, court, case number, issue chips, source link. Hover the source link | 6 s |
| S8 | 3 | Source page | Click the source link; real CourtListener docket opens in a new tab; hold 2 s; back | 3 s |
| S9 | 4 | Inbox preview slides in | Real first alert in Vietnamese slides in from the right. Slow scroll to the "how this applies to you" paragraph and its source link | 10 s |
| S10 | 4 | Language toggle (optional) | Switch the alert to English for the audience, if the app supports it; else English subtitles over the Vietnamese | 4 s |
| S11 | 5 | Real email in a real inbox | A Curbside alert email arriving in a demo Gmail inbox we own (Resend live), opened to show the same personal paragraph | 8 s |
| S12 | 5 | Side panel | "Near you this month" and "Your checklist" with sourced items, slow scroll | 5 s |
| S13 | 6 | Source strip | Title card built from real `lawsuit_sources` and rule-source rows (titles, publishers, favicons pulled from the stored URLs). No invented logos or headlines | 10 s |
| S14 | 6 | Rule change (if rule radar PR #9 is merged) | Rule-changes panel item with status, effective date and official source | 4 s |

Shots S11 and S14 depend on Jerry's PRs (alerts, rules). If they aren't merged when we record, S11 becomes the `/dev/outbox` view of the real generated email, and S14 is dropped (beat 6 gets 4 more seconds of S13).

## 3. Production plan

### 3.1 Capture

- **Tool:** a reproducible Playwright script, `docs/demo/record.ts` (Phase 2). Chromium, `recordVideo` at 1440x900, device scale 2. One function per shot, each starting from a known state, so any shot can be re-recorded alone (`pnpm tsx docs/demo/record.ts --shot S7`).
- **Data:** a copy of the real database (`sqlite3 .backup`, never committed), API and web running locally on the merged `main`. Real Claude and Tavily calls for onboarding and the first alert, recorded with `CURBSIDE_FIXTURES=record` on the first take so later takes replay the same real responses (fixture mode, brief section 9).
- **Voice typing:** the Web Speech API can't be driven by a script. Decided (John, 2026-12-12): the owner's Vietnamese is a Higgsfield voice reading `pho-westminster-vi.txt`. The recording script types the ramble into the box timed to that audio (word timings from the audio), and the real `/v1/onboard/extract` stream runs on the result. Beat 2 carries the note "Demo business and owner voice made up for this video"
- **Cursor:** Playwright video has no cursor. Inject a small navy cursor dot (`--cs-ink`) that eases to each click target, so viewers can follow. No click ripples or other effects.
- **Pacing:** waits are tied to app events (field arrived, fly-to ended, inbox slid in) plus fixed holds from the shot list, never blind sleeps.
- **Gate before recording:** `gh pr list` shows the redesign PR and PR #8 merged (and Jerry's applicability fix PR, for any shot with applicability text); `main` builds; a full flow run passes; the database has at least one real suit near the demo address with a resolving source link.

### 3.2 Assembly

- **ffmpeg** (free, already standard): trim each shot by timestamps in a `docs/demo/cut.json` edit list, crossfade 8 frames between shots, overlay title cards, burn nothing in (captions ship as a separate track and an optional burned-in copy).
- Remotion is the alternative if we want animated title cards in React that share `tokens.css` directly. It adds a dependency and render time; ffmpeg + HTML-rendered stills is enough for this cut. Recommendation: **ffmpeg**.
- Output: `docs/demo/out/curbside-demo.mp4` (H.264, 1920x1080, 30 fps, AAC 48 kHz, about 30 to 60 MB) and `curbside-demo.srt`. `docs/demo/out/` is gitignored; the MP4 is sent to John, not committed.

### 3.3 Title cards and on-screen text

- Built as small HTML pages that import `apps/web/src/design/tokens.css`, screenshotted by Playwright at 1920x1080. Same system as the app: warm paper ground `--cs-ground`, navy ink `--cs-ink`, system font stack, `--cs-hero` scaled up for video, card radius and warm shadow from the tokens. Amber only for "recent suit", teal only for "you". No red, no new colors, no stock footage, no extra effects.
- Text motion follows DESIGN.md section 7: words rise 10px and sharpen from a 6px blur on the spring curve. That's the only animation on the cards.
- Callouts over app footage: a card-colored pill with navy text and the warm card shadow, placed beside (not over) the thing it names.

### 3.4 Captions

- English `.srt` generated from the final voiceover timings (from the edit list, then checked against the audio).
- Vietnamese ramble and Vietnamese UI get English subtitles in the same file.
- A second burned-in version for platforms that ignore caption tracks. Captions sit in the bottom safe area, system font, navy on card color.

### 3.5 Voiceover options

| Option | Cost | Notes |
|---|---|---|
| John records it himself | Free | Most genuine; a quiet room and a phone or laptop mic is enough. We clean it with ffmpeg (`highpass`, `afftdn`, `loudnorm`). Recommended. |
| ElevenLabs | Paid credits. Roughly 1 credit per character; the voiceover is about 1,400 characters, so about 1,400 credits per full take, more with retakes. The free tier requires attribution, which conflicts with "no AI attribution lines". | **Not used without John's explicit OK**, after we state the exact credit cost and his current balance. |
| macOS `say` | Free | Scratch track only, for timing the cut before the real voice exists. Never in the final video. |

**Decided (John, 2026-12-12):**

- **Narrator:** Higgsfield preset voice **Benji** (`voice_id e6f9b893-51b1-51d3-afe9-9e0482cb7ac1`, `text2speech_v2`, ElevenLabs variant). A full test take of this script: 1:31, 3.9 credits. John: "the voice sounds good".
- **Vietnamese owner:** also a Higgsfield voice, a different preset from the narrator so it reads as a second person, reading the fixture ramble. Labelled on screen as made up for the video.
- Every generation is quoted (credits and balance) and approved by John before it runs.

### 3.6 Music

Optional, low under the voice (about -24 LUFS bed against -16 LUFS voice). A free track from the YouTube Audio Library or Pixabay Music with a license that allows this use, quiet piano or soft acoustic, no drops. Or no music. John picks.

## 4. What John needs to approve

1. The voiceover lines and on-screen text in section 1.
2. The demo business choice in section 2 (recommended: made-up name, skip the real-business lookup).
3. Who voices it (recommended: John).
4. Vietnamese speaker for beat 2, or the typed fallback.
5. Music or none.

Phase 2 (recording and the cut) starts only after this approval **and** the redesign and e2e PRs are merged into `main`.
