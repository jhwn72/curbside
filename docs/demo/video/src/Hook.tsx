// The hook (0 to 22.9 s) as motion graphics: the story is told by the app's own pieces (the map,
// a pin, a fact tile, a toast, figures that roll like the header stats) plus one line-drawn diagram.
// Each scene keeps one short caption so it reads at a glance. Cues are measured from the Benji take.
import { AbsoluteFill, interpolate } from "remotion";
import { clamp, ease, gel, prog, rise, spring } from "./anim";
import { MapBackdrop, type Camera } from "./MapBackdrop";

const W = 1920;
const H = 1080;

// Scene boundaries (seconds)
const S = { years: 2.0, suit: 4.25, mirror: 5.7, money: 8.95, settle: 14.1, rule: 16.6, name: 20.25 };

export function Hook({ t }: { t: number }) {
  return (
    <AbsoluteFill>
      {t < S.mirror + 0.2 && <ShopScene t={t} />}
      {t >= S.mirror - 0.05 && t < S.money + 0.3 && <MirrorScene t={t} />}
      {t >= S.money - 0.05 && t < S.rule + 0.3 && <MoneyScene t={t} />}
      {t >= S.rule - 0.05 && <RuleScene t={t} />}
      <div style={{ position: "absolute", left: 56, bottom: 40, fontSize: 20, color: "var(--cs-ink-muted)", opacity: 1 - prog(t, S.name, S.name + 0.4) }}>
        Illustrative example
      </div>
    </AbsoluteFill>
  );
}

/* ---------- shared pieces ---------- */

/** One short line per scene, rising word by word. */
function Caption({ t, at, out, children, y = 150, size = 64 }: { t: number; at: number; out: number; children: string; y?: number; size?: number }) {
  if (t < at - 0.05 || t > out + 0.35) return null;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, top: y, textAlign: "center", fontSize: size, fontWeight: 300, letterSpacing: "-0.02em" }}>
      {children.split(" ").map((w, i) => (
        <span key={i} style={{ display: "inline-block", marginRight: "0.25em", ...rise(t, at + i * 0.05, { dist: 22, blur: 8, out }) }}>
          {w}
        </span>
      ))}
    </div>
  );
}

/** Whip: the outgoing scene slides off with a horizontal smear. */
function whipOut(t: number, at: number) {
  const p = prog(t, at - 0.22, at, Easing2);
  return { transform: `translateX(${-p * 900}px)`, filter: `blur(${p * 18}px)`, opacity: 1 - p };
}
function whipIn(t: number, at: number) {
  const p = prog(t, at - 0.05, at + 0.3, ease);
  return { transform: `translateX(${(1 - p) * 700}px)`, filter: `blur(${(1 - p) * 16}px)`, opacity: Math.min(1, p * 2) };
}
const Easing2 = (x: number) => x * x * x;

/** Rolling digits, like the header figures (Liquid Glass GlassCounter / designbookmark Odometer). */
function Odometer({ value, digits, size }: { value: number; digits: number; size: number }) {
  const cols = [];
  for (let p = digits - 1; p >= 0; p--) {
    // Mechanical odometer: the ones column rolls freely; higher columns turn only as the column below passes 9.
    const whole = Math.floor(value / 10 ** p);
    const below = p === 0 ? value % 1 : (value % 10 ** p) / 10 ** p;
    const roll = p === 0 ? below : Math.max(0, (below - 0.9) * 10);
    const v = (whole % 10) + roll;
    const hidden = value < 10 ** p && p > 0; // no leading zeros
    cols.push(
      <span key={p} style={{ display: "inline-block", height: size * 1.05, overflow: "hidden", width: hidden ? 0 : "0.6em", transition: "none" }}>
        <span style={{ display: "block", transform: `translateY(${-v * size * 1.05}px)` }}>
          {Array.from({ length: 11 }, (_, d) => (
            <span key={d} style={{ display: "block", height: size * 1.05, lineHeight: `${size * 1.05}px`, textAlign: "center" }}>
              {d % 10}
            </span>
          ))}
        </span>
      </span>,
    );
    if (p === 3 && !hidden) cols.push(<span key="c">,</span>);
  }
  return <span style={{ display: "inline-flex", fontVariantNumeric: "tabular-nums" }}>{cols}</span>;
}

/* ---------- 1. A family noodle shop on a real street, 22 years ---------- */

function ShopScene({ t }: { t: number }) {
  // Real map flies from the county to Bolsa Ave (Westminster). No real business is named or marked.
  const fly = prog(t, 0, 2.3, ease);
  const cam: Camera = {
    lng: interpolate(fly, [0, 1], [-117.86, -117.9873]),
    lat: interpolate(fly, [0, 1], [33.70, 33.7448]),
    zoom: interpolate(fly, [0, 1], [9.6, 15.4]) + prog(t, 2.3, 5.7) * 0.25,
    bearing: interpolate(fly, [0, 1], [0, -8]),
  };
  const out = whipOut(t, S.mirror);
  const pinIn = prog(t, 1.0, 1.45, gel);
  const card = prog(t, S.years - 0.1, S.years + 0.45, spring);
  const years = interpolate(t, [S.years + 0.15, S.years + 1.4], [0, 22], { ...clamp, easing: ease });
  const toast = prog(t, S.suit, S.suit + 0.5, spring);
  const nudge = t > S.suit ? Math.sin((t - S.suit) * 38) * 6 * (1 - prog(t, S.suit, S.suit + 0.45)) : 0;
  return (
    <AbsoluteFill style={out}>
      <MapBackdrop camera={cam} width={W} height={H} />
      <AbsoluteFill style={{ background: "var(--cs-ground)", opacity: 0.18 }} />
      {/* pin */}
      <div style={{ position: "absolute", left: W / 2, top: H / 2 + 40, transform: `translate(-50%, -100%) scale(${pinIn})`, transformOrigin: "50% 100%" }}>
        <span className="cs-you-pin" style={{ fontSize: 20, height: 46, padding: "0 20px 0 14px" }}>Family noodle shop</span>
      </div>
      {/* shop card grows out of the pin */}
      {t > S.years - 0.15 && (
        <div
          className="cs-glass-card"
          style={{
            position: "absolute", left: W / 2 + 60, top: H / 2 - 300, width: 440, padding: "26px 28px",
            transform: `translateX(${nudge}px) scale(${0.6 + 0.4 * card})`, transformOrigin: "0% 100%", opacity: Math.min(1, card * 1.5),
          }}
        >
          <div className="cs-eyebrow">Restaurant · Bolsa Ave</div>
          <div className="cs-tile" style={{ marginTop: 14, padding: "14px 20px" }}>
            <div style={{ fontSize: 18, color: "var(--cs-ink-muted)" }}>Years open</div>
            <div style={{ fontSize: 96, fontWeight: 300, lineHeight: 1.05 }}>
              <Odometer value={years} digits={2} size={96} />
            </div>
          </div>
        </div>
      )}
      {/* the lawsuit arrives as a calm toast, not an alarm */}
      {t > S.suit - 0.05 && (
        <div
          className="cs-glass-strong-card"
          style={{
            position: "absolute", left: W / 2 + 60, top: H / 2 - 20, width: 440, padding: "18px 22px", borderRadius: 22,
            boxShadow: "var(--cs-shadow-toast)", display: "flex", gap: 14, alignItems: "center",
            transform: `translateY(${(1 - toast) * 60}px)`, opacity: Math.min(1, toast * 1.6),
          }}
        >
          <span style={{ width: 14, height: 14, borderRadius: 7, background: "var(--cs-recent)", boxShadow: "0 0 0 2px var(--cs-ink)" }} />
          <div>
            <div style={{ fontSize: 22, fontWeight: 600 }}>Accessibility lawsuit</div>
            <div style={{ fontSize: 18, color: "var(--cs-ink-soft)" }}>Filed against the shop</div>
          </div>
        </div>
      )}
      <Caption t={t} at={0.1} out={1.85} y={96}>Imagine a family noodle shop.</Caption>
      <Caption t={t} at={S.years + 0.1} out={S.suit - 0.15} y={96}>Open 22 years.</Caption>
      <Caption t={t} at={S.suit + 0.05} out={S.mirror - 0.2} y={96}>Then, a lawsuit.</Caption>
    </AbsoluteFill>
  );
}

/* ---------- 2. The mirror, one inch too high (line drawing) ---------- */

function MirrorScene({ t }: { t: number }) {
  const a = S.mirror;
  const inn = whipIn(t, a);
  const out = { transform: `scale(${1 + prog(t, S.money - 0.25, S.money, Easing2) * 0.6})`, opacity: 1 - prog(t, S.money - 0.2, S.money) };
  const draw = (start: number, dur = 0.5) => 1 - prog(t, start, start + dur, ease); // dashoffset fraction
  const lift = prog(t, a + 1.6, a + 2.3, spring); // mirror moves up 1 inch
  const px = 9; // px per inch in the drawing
  const floor = 860;
  const mirrorBottom = floor - (40 + lift) * px;
  const label = interpolate(lift, [0, 1], [40, 41], clamp);
  const line = (d: string, start: number, len = 1400, w = 4) => (
    <path d={d} fill="none" stroke="var(--cs-ink)" strokeWidth={w} strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * draw(start)} />
  );
  return (
    <AbsoluteFill style={{ background: "var(--cs-ground)", ...inn }}>
      <AbsoluteFill style={out}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          {/* floor and wall */}
          {line(`M 560 ${floor} L 1360 ${floor}`, a + 0.05)}
          {/* sink (lavatory) */}
          {line(`M 700 ${floor - 34 * px} L 1000 ${floor - 34 * px} Q 990 ${floor - 26 * px} 850 ${floor - 26 * px} Q 710 ${floor - 26 * px} 700 ${floor - 34 * px}`, a + 0.2, 900)}
          {line(`M 850 ${floor - 26 * px} L 850 ${floor}`, a + 0.3, 300, 3)}
          {/* mirror */}
          <g>
            <rect x={730} y={mirrorBottom - 280} width={240} height={280} rx={10} fill="var(--cs-card)" stroke="var(--cs-ink)" strokeWidth={4}
              strokeDasharray={1040} strokeDashoffset={1040 * draw(a + 0.35, 0.6)} />
          </g>
          {/* dimension: floor to bottom of the mirror */}
          <g opacity={prog(t, a + 0.8, a + 1.1)}>
            <path d={`M 1110 ${floor} L 1110 ${mirrorBottom}`} stroke="var(--cs-ink)" strokeWidth={3} />
            <path d={`M 1090 ${floor} L 1130 ${floor} M 1090 ${mirrorBottom} L 1130 ${mirrorBottom}`} stroke="var(--cs-ink)" strokeWidth={3} />
            <path d={`M 990 ${mirrorBottom} L 1090 ${mirrorBottom}`} stroke="var(--cs-ink)" strokeWidth={2} strokeDasharray="8 8" />
            {/* the 40-inch limit stays put */}
            <path d={`M 700 ${floor - 40 * px} L 1250 ${floor - 40 * px}`} stroke="var(--cs-ink-muted)" strokeWidth={2} strokeDasharray="4 10" opacity={lift} />
          </g>
        </svg>
        <div style={{ position: "absolute", left: 1150, top: mirrorBottom + (floor - mirrorBottom) / 2 - 40, opacity: prog(t, a + 0.9, a + 1.2) }}>
          <div style={{ fontSize: 64, fontWeight: 300, fontVariantNumeric: "tabular-nums" }}>{label.toFixed(0)} in.</div>
          <div style={{ fontSize: 22, color: "var(--cs-ink-muted)", opacity: lift }}>limit: 40 in.</div>
        </div>
        <div style={{ position: "absolute", left: 1270, top: floor - 41 * px - 30, fontSize: 34, fontWeight: 600, opacity: prog(t, a + 2.2, a + 2.5), transform: `scale(${0.8 + 0.2 * prog(t, a + 2.2, a + 2.6, gel)})`, transformOrigin: "0 50%" }}>
          +1 inch
        </div>
        <Caption t={t} at={a + 0.2} out={S.money - 0.2} y={110}>A mirror, one inch too high.</Caption>
        <div style={{ position: "absolute", right: 56, bottom: 40, fontSize: 20, color: "var(--cs-ink-muted)", opacity: prog(t, a + 1, a + 1.3) }}>
          Mirror over a sink: bottom edge 40 in. max · 2010 ADA Standards §603.3
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* ---------- 3. $4,000 per barrier, then $15,000 to settle ---------- */

function MoneyScene({ t }: { t: number }) {
  const a = S.money;
  const inn = { transform: `scale(${1.5 - 0.5 * prog(t, a - 0.05, a + 0.35, ease)})`, opacity: prog(t, a - 0.05, a + 0.2) };
  const out = whipOut(t, S.rule);
  const v1 = interpolate(t, [a + 0.3, a + 1.4], [0, 4000], { ...clamp, easing: ease });
  const v2 = interpolate(t, [S.settle + 0.1, S.settle + 1.2], [4000, 15000], { ...clamp, easing: ease });
  const value = t < S.settle ? v1 : v2;
  const plus = t < S.settle ? prog(t, a + 1.35, a + 1.6, gel) : 0;
  const drift = 1 + prog(t, a, S.rule) * 0.05;
  // Barrier chips that a suit can cite: one is enough.
  const chips = ["Mirror height", "Door handle", "Parking sign", "Website"];
  return (
    <AbsoluteFill style={{ background: "var(--cs-ground)", ...out }}>
      <AbsoluteFill style={inn}>
        <AbsoluteFill style={{ display: "grid", placeItems: "center", transform: `scale(${drift})` }}>
          <div style={{ textAlign: "center", marginTop: -40 }}>
            <div style={{ fontSize: 260, fontWeight: 300, letterSpacing: "-0.04em", lineHeight: 1, display: "inline-flex", alignItems: "flex-start" }}>
              <span>$</span>
              <Odometer value={value} digits={5} size={260} />
              <span style={{ display: "inline-block", width: plus ? undefined : 0, opacity: plus, transform: `scale(${plus})` }}>+</span>
            </div>
          </div>
        </AbsoluteFill>
        <div style={{ position: "absolute", left: 0, right: 0, top: 740, display: "flex", justifyContent: "center", gap: 14 }}>
          {chips.map((c, i) => {
            const on = prog(t, a + 1.6 + i * 0.12, a + 1.9 + i * 0.12, gel);
            const gone = t > S.settle ? prog(t, S.settle, S.settle + 0.3) : 0;
            return (
              <span key={c} className="cs-pill" style={{ padding: "0 22px", fontSize: 24, minHeight: 56, opacity: on * (1 - gone), transform: `translateY(${(1 - on) * 30}px) scale(${0.8 + 0.2 * on})` }}>
                {c}
              </span>
            );
          })}
        </div>
        <Caption t={t} at={a + 0.25} out={S.settle - 0.15} y={130}>Per barrier, under California law.</Caption>
        <Caption t={t} at={S.settle + 0.1} out={S.rule - 0.15} y={130}>What owners often settle for.</Caption>
        <div style={{ position: "absolute", right: 56, bottom: 40, fontSize: 20, color: "var(--cs-ink-muted)", opacity: 1 - prog(t, S.settle - 0.2, S.settle) }}>
          Unruh Civil Rights Act, Cal. Civil Code §52 and §55.56
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* ---------- 4. The last to hear the rule, then the name ---------- */

const LANGS = ["Tiếng Việt", "Español", "한국어", "中文"];

function RuleScene({ t }: { t: number }) {
  const a = S.rule;
  const inn = whipIn(t, a);
  const doc = prog(t, a + 0.05, a + 0.5, spring);
  const gather = prog(t, S.name - 0.1, S.name + 0.5, ease); // pills and doc gather into the name
  // Pills start far out and arrive late, then settle in a row under the name.
  const starts = [[-700, -260], [720, -300], [-760, 260], [700, 300]];
  return (
    <AbsoluteFill style={{ background: "var(--cs-ground)", ...inn }}>
      {/* the rule: dense English text, in a document card */}
      <div
        className="cs-glass-strong-card"
        style={{
          position: "absolute", left: W / 2 - 300, top: H / 2 - 210, width: 600, padding: "28px 32px",
          transform: `translateY(${(1 - doc) * 40}px) scale(${(0.9 + 0.1 * doc) * (1 - gather * 0.4)})`, opacity: doc * (1 - gather),
        }}
      >
        <div className="cs-eyebrow">California Civil Code §55.56</div>
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} style={{ height: 14, marginTop: 14, borderRadius: 7, width: `${[96, 88, 92, 70, 94, 84, 52][i]}%`, background: "var(--cs-fill-subtle)" }} />
        ))}
        <div style={{ fontSize: 20, color: "var(--cs-ink-soft)", marginTop: 18 }}>Written in English</div>
      </div>
      {LANGS.map((l, i) => {
        const arrive = prog(t, a + 1.4 + i * 0.18, a + 2.1 + i * 0.18, spring);
        const [sx, sy] = starts[i];
        const ex = (i - 1.5) * 190;
        const ey = 300;
        const x = interpolate(arrive, [0, 1], [sx, sx * 0.55]) * (1 - gather) + ex * gather;
        const y = interpolate(arrive, [0, 1], [sy, sy * 0.75]) * (1 - gather) + ey * gather;
        return (
          <span key={l} className="cs-pill" style={{ position: "absolute", left: W / 2 + x, top: H / 2 + y, transform: "translate(-50%, -50%)", padding: "0 24px", fontSize: 26, minHeight: 58, opacity: arrive }}>
            {l}
          </span>
        );
      })}
      <Caption t={t} at={a + 0.15} out={S.name - 0.2} y={110}>Immigrant owners often hear last.</Caption>
      {/* Name card */}
      {t > S.name - 0.1 && (
        <AbsoluteFill style={{ display: "grid", placeItems: "center" }}>
          <div style={{ textAlign: "center", marginTop: -60 }}>
            <div style={{ fontSize: 170, fontWeight: 600, letterSpacing: "-0.035em", ...rise(t, S.name + 0.1, { dur: 0.55, dist: 30, blur: 14 }) }}>Curbside</div>
            <div style={{ fontSize: 46, fontWeight: 300, color: "var(--cs-ink-soft)", ...rise(t, S.name + 0.45, { dist: 16 }) }}>Get accessible before the lawsuit.</div>
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
}
