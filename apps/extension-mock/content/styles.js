/* Scout UI mock: styles injected into every Scout shadow root.
   Token values are copied from design/tokens.css (Clear Day v1.0). Copy, don't link. */
var Scout = (globalThis.Scout = globalThis.Scout || {});

Scout.CSS = String.raw`
:host {
  all: initial;
  /* surfaces */
  --scout-ground: #F3EEE6; --scout-card: #FFFBF5;
  --scout-glass: rgba(255, 251, 245, .86); --scout-glass-strong: rgba(255, 251, 245, .92);
  --scout-glass-blur: blur(28px) saturate(1.8); --scout-glass-blur-sm: blur(20px) saturate(1.6);
  --scout-hairline: rgba(31, 41, 51, .10); --scout-fill-subtle: rgba(31, 41, 51, .06);
  --scout-dim: rgba(48, 36, 24, .40); --scout-dim-blur: blur(8px) saturate(.9);
  /* ink */
  --scout-ink: #1F2933; --scout-ink-soft: #46515B; --scout-ink-muted: #5B6670;
  /* severity */
  --scout-look: #F5A524; --scout-look-text: #8A5300;
  --scout-serious: #D9480F; --scout-serious-text: #B8400D; --scout-serious-tint: rgba(217, 72, 15, .12);
  --scout-stop: #B42318;
  /* type */
  --scout-font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", "Segoe UI", sans-serif;
  --scout-text-scale: 1;
  --scout-title: calc(32px * var(--scout-text-scale));
  --scout-body: calc(20px * var(--scout-text-scale));
  --scout-chip: calc(16px * var(--scout-text-scale));
  --scout-button: calc(20px * var(--scout-text-scale));
  --scout-eyebrow: 15px;
  --f15: calc(15px * var(--scout-text-scale)); --f16: calc(16px * var(--scout-text-scale));
  --f17: calc(17px * var(--scout-text-scale)); --f18: calc(18px * var(--scout-text-scale));
  --f19: calc(19px * var(--scout-text-scale)); --f22: calc(22px * var(--scout-text-scale));
  --f24: calc(24px * var(--scout-text-scale));
  /* shape */
  --scout-r-dialog: 38px; --scout-r-card: 28px; --scout-r-banner: 24px; --scout-r-toast: 22px; --scout-r-sheet: 18px; --scout-r-pill: 999px;
  --scout-button-h: 60px; --scout-chip-h: 44px; --scout-focus: 3px solid var(--scout-look);
  /* shadows */
  --scout-shadow-card: inset 0 1px 0 #fff, 0 10px 30px rgba(60, 40, 20, .08);
  --scout-shadow-raised: inset 0 1px 0 #fff, 0 4px 14px rgba(60, 40, 20, .14);
  --scout-shadow-toast: 0 12px 30px rgba(60, 40, 20, .20);
  --scout-shadow-dialog: inset 0 1px 0 #fff, 0 40px 90px rgba(48, 30, 10, .35);
  /* motion */
  --scout-ease: cubic-bezier(.2, .6, .2, 1); --scout-spring: cubic-bezier(.34, 1.4, .64, 1); --scout-gel: cubic-bezier(.34, 1.6, .64, 1);
  --scout-fade: 300ms; --scout-rise: 360ms; --scout-open: 520ms; --scout-ring-lap: 6.5s;

  font-family: var(--scout-font); color: var(--scout-ink);
  -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;
  line-height: 1.4; text-align: left; letter-spacing: normal; text-transform: none; font-style: normal; font-weight: 400;
}
*, *::before, *::after { box-sizing: border-box; }
b, strong { font-weight: 600; }
button { font: inherit; color: inherit; margin: 0; }
a { color: var(--scout-ink); }
h2, h3, p { margin: 0; }
[hidden] { display: none !important; }
.vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
:is(button, a, [role="button"], input, select, [tabindex]):focus-visible { outline: var(--scout-focus); outline-offset: 3px; }
:is(button, a, [tabindex]):focus:not(:focus-visible) { outline: none; }

/* ---------- The ring ---------- */
.ring { position: relative; display: inline-block; flex: none; border-radius: 50%; box-shadow: inset 0 0 0 2px var(--scout-hairline); }
.ring::before, .ring::after {
  content: ""; position: absolute; inset: 0; border-radius: 50%; padding: 2.5px;
  background: conic-gradient(from 0deg, transparent 0 58%, rgba(255,45,35,.6) 66%, #F5A524 71%, #FFD08A 79%, rgba(45,90,255,.55) 84%, transparent 90%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor; mask-composite: exclude;
  animation: scout-spin var(--scout-ring-lap) linear infinite;
}
.ring::after { filter: blur(6px); opacity: .55; transition: opacity .6s, filter .6s; background: conic-gradient(from 0deg, transparent 0 60%, rgba(255,170,95,.95) 74%, transparent 88%); }
.ring.sm::before, .ring.sm::after { padding: 2px; }
.ring.sm::after { filter: blur(5px); opacity: .7; }
.ring.is-busy::after { opacity: 1; filter: blur(10px); }

/* ---------- Motion helpers ---------- */
.fade { animation: scout-fade var(--scout-fade) var(--scout-ease) both; }
.rise { animation: scout-rise var(--scout-rise) var(--scout-ease) both; }
.gel { transition: transform .35s var(--scout-gel), background .2s, box-shadow .2s; cursor: pointer; }
.gel:hover { transform: scale(1.03); }
.gel:active { transform: scale(.96, .92); transition-duration: .12s; }
.skel { background: linear-gradient(90deg, rgba(31,41,51,.06) 0%, rgba(31,41,51,.13) 40%, rgba(31,41,51,.06) 80%); background-size: 200% 100%; animation: scout-sheen 1.4s linear infinite; }
.shim { background: linear-gradient(90deg, rgba(31,41,51,.5) 0%, #1f2933 45%, rgba(31,41,51,.5) 60%); background-size: 220% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: scout-shim 2.2s linear infinite; }
.eq { display: inline-block; width: 3px; height: 4px; border-radius: 2px; background: currentColor; animation: scout-eq .9s ease-in-out infinite alternate; }

@keyframes scout-spin { to { transform: rotate(360deg); } }
@keyframes scout-fade { from { opacity: 0; } }
@keyframes scout-fade-out { to { opacity: 0; } }
@keyframes scout-rise { from { opacity: 0; transform: translateY(14px); } }
@keyframes scout-grow { from { opacity: 0; transform: scale(.16); } }
@keyframes scout-shrink { to { opacity: 0; transform: scale(.4); } }
@keyframes scout-pop { from { opacity: 0; transform: scale(.3); } }
@keyframes scout-badge { from { opacity: 0; transform: scale(.4); } }
@keyframes scout-drop { from { opacity: 0; transform: translateY(-8px) scaleY(.85); } }
@keyframes scout-halo { from { box-shadow: var(--scout-shadow-dialog), 0 0 0 0 rgba(245,165,36,.55); } to { box-shadow: var(--scout-shadow-dialog), 0 0 0 26px rgba(245,165,36,0); } }
@keyframes scout-sheen { to { background-position: -200% 0; } }
@keyframes scout-shim { to { background-position: -120% 0; } }
@keyframes scout-eq { from { height: 4px; } to { height: 16px; } }
@keyframes scout-draw { to { stroke-dashoffset: 0; } }
@keyframes scout-grow-x { from { transform: scaleX(0); } }

/* ---------- Shared pieces ---------- */
.brand { display: flex; align-items: center; gap: 12px; font-size: var(--f17); color: var(--scout-ink-soft); }
.pill { display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px; border-radius: var(--scout-r-pill); font-size: var(--f16); font-weight: 600; white-space: nowrap; }
.pill svg { flex: none; }
.pill.look { background: rgba(245,165,36,.2); color: var(--scout-look-text); }
.pill.serious { background: var(--scout-serious-tint); color: var(--scout-serious-text); }
.pill.stop { background: rgba(180,35,24,.11); color: var(--scout-stop); }
.pill.ok { background: rgba(29,122,58,.1); color: #1d7a3a; }

.chip { align-self: flex-start; display: inline-flex; align-items: center; gap: 8px; min-height: var(--scout-chip-h); padding: 0 16px 0 6px; border-radius: var(--scout-r-pill); background: rgba(255,255,255,.7); box-shadow: 0 1px 3px rgba(60,40,20,.12); text-decoration: none; font-size: var(--scout-chip); font-weight: 500; color: var(--scout-ink); transition: background .2s, box-shadow .2s; }
.chip:hover { background: #fff; box-shadow: 0 2px 8px rgba(60,40,20,.16); }
.chip.plain { padding: 0 16px; background: #fff; box-shadow: 0 1px 3px rgba(60,40,20,.14); }
.chip .n { width: 32px; height: 32px; flex: none; border-radius: 50%; display: grid; place-items: center; background: var(--scout-ink); color: var(--scout-card); font-size: 14px; font-weight: 500; }
.tag { display: inline-flex; align-items: center; padding: 6px 12px; border-radius: var(--scout-r-pill); background: var(--scout-fill-subtle); font-size: var(--f15); font-weight: 500; }

.choice-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.choice { min-height: var(--scout-button-h); padding: 8px 20px; border-radius: var(--scout-r-pill); border: 0; background: rgba(255,255,255,.75); box-shadow: var(--scout-shadow-raised); color: var(--scout-ink); font-size: var(--scout-button); font-weight: 500; line-height: 1.2; }
.choice:hover { background: rgba(255,255,255,.95); }
.ghost { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 0 20px; border-radius: var(--scout-r-pill); border: 1px solid rgba(31,41,51,.2); background: transparent; color: var(--scout-ink); font-size: var(--f18); font-weight: 500; cursor: pointer; white-space: nowrap; }
.ghost:hover { background: rgba(255,255,255,.6); }
.soft-btn { min-height: 44px; padding: 0 18px; border-radius: var(--scout-r-pill); border: 0; background: #fff; box-shadow: 0 1px 3px rgba(60,40,20,.15); color: var(--scout-ink); font-size: var(--f16); font-weight: 500; white-space: nowrap; }
.ink-btn { min-height: 52px; padding: 0 20px; border-radius: var(--scout-r-pill); border: 0; background: var(--scout-ink); color: var(--scout-card); font-size: var(--f17); font-weight: 500; }
.sub-btn { min-height: 52px; padding: 0 20px; border-radius: var(--scout-r-pill); border: 0; background: rgba(31,41,51,.08); color: var(--scout-ink); font-size: var(--f17); font-weight: 500; }
.text-link { align-self: center; min-height: 44px; padding: 0 12px; border: 0; background: transparent; color: var(--scout-ink); font-size: var(--f18); font-weight: 500; text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
.eqbars { display: inline-flex; align-items: flex-end; gap: 3px; height: 16px; color: var(--scout-serious-text); }
.lit { background: rgba(245,165,36,.13) !important; }
.reading { background: rgba(245,165,36,.22) !important; }

/* ---------- Dialog (warning, checkout summary) ---------- */
.stage { position: fixed; inset: 0; pointer-events: auto; overflow-y: auto; overscroll-behavior: contain; display: flex; justify-content: center; align-items: flex-start; padding: 40px 24px; }
.dim { position: fixed; inset: 0; background: var(--scout-dim); -webkit-backdrop-filter: var(--scout-dim-blur); backdrop-filter: var(--scout-dim-blur); animation: scout-fade var(--scout-fade) var(--scout-ease) both; }
.dialog { position: relative; width: min(680px, 100%); margin: auto 0; border-radius: var(--scout-r-dialog); padding: 30px 32px; background: var(--scout-glass); -webkit-backdrop-filter: var(--scout-glass-blur); backdrop-filter: var(--scout-glass-blur); box-shadow: var(--scout-shadow-dialog); display: flex; flex-direction: column; gap: 18px; animation: scout-grow var(--scout-open) var(--scout-spring) both, scout-halo 1.3s .35s var(--scout-ease) both; }
.dialog.wide { width: min(760px, 100%); padding: 28px 30px; }
.dialog.closing { animation: scout-shrink .22s var(--scout-ease) both; }
.stage.closing .dim { animation: scout-fade-out .25s var(--scout-ease) both; }
.dlg-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.dlg-title { margin: 0 0 0 -6px; padding: 2px 6px; border-radius: 12px; font-weight: 400; font-size: var(--scout-title); line-height: 1.2; transition: background .3s; }
.reasons { display: flex; flex-direction: column; gap: 10px; }
.reason { display: flex; gap: 14px; align-items: flex-start; padding: 12px; margin: 0 -12px; border-radius: 20px; transition: background .25s; }
.reason .ico { width: 40px; height: 40px; flex: none; border-radius: 50%; display: grid; place-items: center; }
.ico.look { background: rgba(245,165,36,.2); color: var(--scout-look-text); }
.ico.serious { background: rgba(217,72,15,.13); color: var(--scout-serious-text); }
.ico.stop { background: rgba(180,35,24,.11); color: var(--scout-stop); }
.reason .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.reason .txt { font-size: var(--scout-body); line-height: 1.55; }
.skel-row { display: flex; gap: 14px; padding: 12px 0; }
.skel-row .a { width: 40px; height: 40px; border-radius: 50%; flex: none; }
.skel-row .lines { flex: 1; display: flex; flex-direction: column; gap: 10px; padding-top: 4px; }
.skel-row .l { height: 16px; border-radius: 8px; }
.status-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.loader { display: inline-flex; align-items: center; gap: 10px; min-height: 40px; padding: 0 16px; border-radius: var(--scout-r-pill); background: var(--scout-fill-subtle); font-size: var(--f16); }
.loader .done { color: #2D3842; }
.spin { animation: scout-spin 1s linear infinite; transform-origin: 50% 50%; }

/* ---------- Toast ---------- */
.toast { position: fixed; left: 50%; transform: translateX(-50%); z-index: 3; pointer-events: auto; display: flex; align-items: center; gap: 14px; max-width: calc(100vw - 32px); padding: 14px 22px; border-radius: var(--scout-r-toast); background: var(--scout-glass-strong); -webkit-backdrop-filter: var(--scout-glass-blur-sm); backdrop-filter: var(--scout-glass-blur-sm); box-shadow: var(--scout-shadow-toast); font-size: var(--f18); animation: scout-toast-in var(--scout-rise) var(--scout-ease) both; }
.toast.top { top: 24px; } .toast.bottom { bottom: 28px; }
.toast .t { display: flex; flex-direction: column; gap: 2px; }
.toast .t b { font-size: var(--f18); }
.toast .t span { font-size: var(--f15); color: var(--scout-ink-soft); }
.toast.out { animation: scout-toast-out .3s var(--scout-ease) both; }
@keyframes scout-toast-in { from { opacity: 0; transform: translate(-50%, 14px); } }
@keyframes scout-toast-out { to { opacity: 0; transform: translate(-50%, 8px); } }

/* ---------- Feed: outline, badge, mini card ---------- */
.mark { position: absolute; inset: 0; pointer-events: none; }
.mark .glow { position: absolute; inset: 0; border-radius: 12px; box-shadow: 0 0 30px rgba(245,165,36,.45); opacity: 0; }
.mark svg.outline { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.mark svg.outline rect { fill: none; stroke: var(--scout-look); stroke-width: 3; stroke-dasharray: 2000; stroke-dashoffset: 2000; }
.mark.drawn .glow { opacity: 1; animation: scout-fade .8s 1.2s var(--scout-ease) both; }
.mark.drawn svg.outline rect { animation: scout-draw 1.3s .2s cubic-bezier(.6,0,.2,1) forwards; }
.badge { position: absolute; top: 14px; pointer-events: auto; display: inline-flex; align-items: center; gap: 10px; height: 44px; padding: 0 18px 0 12px; border-radius: var(--scout-r-pill); border: 0; background: rgba(255,251,245,.9); -webkit-backdrop-filter: blur(16px) saturate(1.6); backdrop-filter: blur(16px) saturate(1.6); box-shadow: 0 4px 16px rgba(60,40,20,.22); color: var(--scout-ink); font-size: var(--f17); font-weight: 500; white-space: nowrap; transform-origin: 100% 50%; opacity: 0; }
.mark.drawn .badge { opacity: 1; animation: scout-badge .5s 1.1s cubic-bezier(.34,1.5,.64,1) both; }
.mark.drawn .badge.gel:hover { transform: scale(1.04); }
.mini { position: absolute; top: 14px; width: min(400px, calc(100% - 28px)); pointer-events: auto; border-radius: var(--scout-r-card); padding: 22px; background: rgba(255,251,245,.9); -webkit-backdrop-filter: blur(24px) saturate(1.7); backdrop-filter: blur(24px) saturate(1.7); box-shadow: inset 0 1px 0 #fff, 0 24px 60px rgba(48,30,10,.3); display: flex; flex-direction: column; gap: 14px; transform-origin: 92% 0%; animation: scout-pop .45s cubic-bezier(.34,1.35,.64,1) both; }
.mini h3 { margin: 0; font-weight: 400; font-size: var(--f24); line-height: 1.25; }
.mini .ln { font-size: var(--f18); line-height: 1.5; }
.mini .hint { font-size: var(--f16); line-height: 1.45; color: var(--scout-ink-soft); }
.mini .row { display: flex; gap: 10px; }
.mini .row .ink-btn { flex: 1; }

/* ---------- Page scan: banner, highlights, panels, notes ---------- */
.banner { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); width: min(960px, calc(100vw - 28px)); pointer-events: auto; border-radius: var(--scout-r-banner); background: rgba(255,251,245,.88); -webkit-backdrop-filter: blur(24px) saturate(1.7); backdrop-filter: blur(24px) saturate(1.7); box-shadow: inset 0 1px 0 #fff, 0 10px 30px rgba(48,30,10,.18); overflow: hidden; animation: scout-banner-in var(--scout-rise) var(--scout-ease) both; }
@keyframes scout-banner-in { from { opacity: 0; transform: translate(-50%, -14px); } }
.banner > button.head { width: 100%; display: flex; align-items: center; gap: 14px; min-height: 64px; padding: 10px 18px; border: 0; background: transparent; text-align: left; cursor: pointer; border-radius: var(--scout-r-banner); }
.banner .sum { flex: 1; font-size: var(--f19); line-height: 1.4; }
.banner .cta { font-size: var(--f16); font-weight: 500; color: var(--scout-ink-soft); white-space: nowrap; }
.banner .chev { transition: transform .35s var(--scout-spring); flex: none; }
.banner.open .chev { transform: rotate(180deg); }
.banner .list { display: flex; flex-direction: column; gap: 6px; padding: 0 14px 14px; max-height: calc(100vh - 120px); overflow-y: auto; transform-origin: 50% 0; animation: scout-drop .42s cubic-bezier(.34,1.3,.64,1) both; }
.banner .item { display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 6px 12px; border-radius: 16px; border: 0; background: rgba(255,255,255,.7); font-size: var(--f17); text-align: left; cursor: pointer; transition: background .2s; }
.banner .item:hover { background: #fff; }
.banner .item .q { flex: 1; }
.banner .item .v { font-weight: 600; font-size: var(--f15); white-space: nowrap; }
.dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
.dot.contradicted, .dot.unsupported { background: var(--scout-serious); }
.dot.misleading { background: var(--scout-look); }
.v.contradicted, .v.unsupported { color: var(--scout-serious-text); }
.v.misleading { color: var(--scout-look-text); }

.hl { position: absolute; pointer-events: auto; border: 0; padding: 0; margin: 0; background: transparent; cursor: pointer; border-radius: 4px; transition: box-shadow .2s, background .2s; }
.hl.contradicted { background: rgba(217,72,15,.16); mix-blend-mode: multiply; }
.hl.contradicted:hover { background: rgba(217,72,15,.24); }
.hl.unsupported, .hl.misleading { border-radius: 0; box-shadow: inset 0 -2px 0 var(--scout-look); }
.hl.unsupported:hover, .hl.misleading:hover { background: rgba(245,165,36,.12); }
.hl.person { border-radius: 0; box-shadow: none; background-image: linear-gradient(90deg, var(--scout-look) 60%, transparent 0); background-size: 8px 2px; background-repeat: repeat-x; background-position: 0 100%; }
.hl.sel { box-shadow: 0 0 0 3px rgba(245,165,36,.55); border-radius: 4px; }
.hl.unsupported.sel, .hl.misleading.sel { box-shadow: inset 0 -2px 0 var(--scout-look), 0 0 0 3px rgba(245,165,36,.55); }

.panel { display: flex; flex-direction: column; gap: 10px; margin: 4px 0 8px; border-radius: 22px; padding: 18px 20px; background: var(--scout-card); box-shadow: 0 10px 30px rgba(60,40,20,.16); color: var(--scout-ink); transform-origin: 50% 0; animation: scout-drop .42s cubic-bezier(.34,1.3,.64,1) both; }
.panel .eyebrow { display: inline-flex; align-items: center; gap: 8px; font-size: var(--f15); font-weight: 600; }
.panel .eyebrow.contradicted, .panel .eyebrow.unsupported { color: var(--scout-serious-text); }
.panel .eyebrow.misleading, .panel .eyebrow.person { color: var(--scout-look-text); }
.panel .txt { font-size: var(--f19); line-height: 1.55; }
.panel .tags { display: flex; flex-wrap: wrap; gap: 8px; }
.panel .foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.panel .x { min-height: 44px; padding: 0 16px; border-radius: var(--scout-r-pill); border: 0; background: transparent; color: var(--scout-ink-soft); font-size: var(--f16); font-weight: 500; cursor: pointer; }
.panel .x:hover { background: var(--scout-fill-subtle); }

.person-chip { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 14px 0 8px; border-radius: var(--scout-r-pill); border: 0; background: rgba(255,251,245,.95); box-shadow: 0 2px 10px rgba(60,40,20,.18); font-size: var(--f15); font-weight: 500; color: var(--scout-look-text); cursor: pointer; vertical-align: middle; white-space: nowrap; }
.person-chip[aria-expanded="true"] { box-shadow: 0 0 0 3px rgba(245,165,36,.55), 0 2px 10px rgba(60,40,20,.18); }

.note { display: flex; align-items: flex-start; gap: 12px; max-width: 620px; margin: 14px 0; padding: 14px 18px; border-radius: 20px; background: var(--scout-card); box-shadow: 0 8px 24px rgba(60,40,20,.14); color: var(--scout-ink); animation: scout-rise var(--scout-rise) var(--scout-ease) both; }
.note .ring { margin-top: 2px; }
.note .txt { font-size: var(--f17); line-height: 1.5; }

/* ---------- Checkout summary ---------- */
.box { border-radius: 24px; background: rgba(255,255,255,.7); padding: 20px 22px; display: flex; flex-direction: column; gap: 14px; }
.box .lead { font-size: var(--scout-body); line-height: 1.5; }
.tl { position: relative; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; padding-top: 14px; }
.tl .line { position: absolute; top: 21px; left: 16.6%; right: 16.6%; height: 3px; border-radius: 2px; background: linear-gradient(90deg, #F5A524, #D9480F); transform-origin: 0 50%; animation: scout-grow-x .9s .45s cubic-bezier(.6,0,.2,1) both; }
.tl .stop-pt { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; animation: scout-rise var(--scout-rise) var(--scout-ease) both; }
.tl .stop-pt:nth-child(2) { animation-delay: .5s; } .tl .stop-pt:nth-child(3) { animation-delay: .8s; } .tl .stop-pt:nth-child(4) { animation-delay: 1.1s; }
.tl .pt { width: 18px; height: 18px; border-radius: 50%; box-shadow: 0 0 0 5px var(--scout-card); }
.tl b { font-size: var(--f22); font-weight: 600; }
.tl span.w { font-size: var(--f16); color: var(--scout-ink-soft); }
.year { font-size: var(--f18); line-height: 1.5; color: #2D3842; }
.year b { color: var(--scout-ink); }
.quote { font-size: var(--f15); line-height: 1.5; color: var(--scout-ink-muted); border-left: 3px solid #e2d9cc; padding-left: 12px; }
.addon { display: flex; align-items: center; gap: 14px; border-radius: 20px; background: rgba(245,165,36,.14); padding: 12px 12px 12px 18px; }
.addon .t { flex: 1; font-size: var(--f18); line-height: 1.45; }
.addon.done { background: rgba(29,122,58,.08); padding: 14px 18px; gap: 10px; animation: scout-rise var(--scout-rise) var(--scout-ease) both; }
.tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.tile { border-radius: var(--scout-r-sheet); background: rgba(255,255,255,.7); padding: 12px 14px; display: flex; flex-direction: column; gap: 2px; }
.tile span { font-size: 14px; color: var(--scout-ink-muted); }
.tile b { font-size: var(--f18); }

/* ---------- Stop card ---------- */
.stop-wrap { position: fixed; inset: 0; pointer-events: auto; overflow-y: auto; padding: 24px; }
.stop-card { position: relative; width: min(1100px, 100%); margin: 0 auto; border-radius: var(--scout-r-card); padding: 30px 34px; background: var(--scout-glass); -webkit-backdrop-filter: var(--scout-glass-blur); backdrop-filter: var(--scout-glass-blur); box-shadow: var(--scout-shadow-dialog); border-top: 6px solid var(--scout-stop); display: flex; flex-direction: column; gap: 18px; animation: scout-rise var(--scout-rise) var(--scout-ease) both; }
.stop-card .cols { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 24px; align-items: start; }
.stop-card .what { font-size: var(--scout-body); line-height: 1.55; }
.stop-card .what b { white-space: nowrap; }
.stop-card .rule { border-radius: 22px; background: rgba(180,35,24,.08); padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; }
.stop-card .rule p { font-size: var(--scout-body); line-height: 1.5; color: var(--scout-ink); }
.stop-card .rule .ey { display: inline-flex; align-items: center; gap: 8px; font-size: var(--f15); font-weight: 600; color: var(--scout-stop); }
.stop-card .call { display: flex; align-items: center; gap: 16px; border-radius: 22px; background: rgba(255,255,255,.7); padding: 14px 14px 14px 20px; }
.stop-card .call .t { flex: 1; font-size: var(--f18); line-height: 1.45; }
.stop-card .choice-row { max-width: 640px; }
.stop-mini { position: fixed; bottom: 24px; right: 24px; pointer-events: auto; display: inline-flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 20px 0 14px; border-radius: var(--scout-r-pill); border: 0; background: var(--scout-glass-strong); -webkit-backdrop-filter: var(--scout-glass-blur-sm); backdrop-filter: var(--scout-glass-blur-sm); box-shadow: var(--scout-shadow-toast), inset 0 0 0 2px rgba(180,35,24,.35); color: var(--scout-stop); font-size: var(--f17); font-weight: 600; cursor: pointer; animation: scout-rise var(--scout-rise) var(--scout-ease) both; }

@media (max-width: 860px) {
  .stop-card .cols { grid-template-columns: 1fr; }
  .tiles { grid-template-columns: 1fr; }
}

/* ---------- Reduced motion (system setting or Scout setting): everything becomes a 300ms fade, the ring stops ---------- */
:host(.rm) .ring::before, :host(.rm) .ring::after, :host(.rm) .skel, :host(.rm) .shim, :host(.rm) .eq, :host(.rm) .spin { animation: none !important; }
:host(.rm) .dialog, :host(.rm) .mini, :host(.rm) .panel, :host(.rm) .note, :host(.rm) .rise, :host(.rm) .stop-card, :host(.rm) .banner .list,
:host(.rm) .tl .stop-pt, :host(.rm) .addon.done, :host(.rm) .mark.drawn .badge, :host(.rm) .mark.drawn .glow { animation: scout-fade var(--scout-fade) both !important; }
:host(.rm) .banner, :host(.rm) .toast, :host(.rm) .stop-mini { animation: scout-fade var(--scout-fade) both !important; }
:host(.rm) .tl .line { animation: none !important; }
:host(.rm) .mark.drawn svg.outline rect { animation: none !important; stroke-dashoffset: 0; }
:host(.rm) .gel, :host(.rm) .gel:hover, :host(.rm) .gel:active { transform: none !important; }
:host(.rm) .dialog.closing, :host(.rm) .toast.out { animation: scout-fade-out .2s both !important; }
`;
