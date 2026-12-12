// Style test (about 46 s): the hook, the name card and beat 2 ("talk in your own language").
// Picture follows the Clear Day system; timings follow the real voice takes in public/:
//   vo-benji.mp3     Higgsfield "Benji", full script test take
//   vo-owner-vi.mp3  Higgsfield "Delia", the Vietnamese test ramble (only its first sentence is used)
// Cue times below were measured from the audio's pauses.
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import "./styles.css";
import { FPS, clamp, ease, prog, rise, spring, window } from "./anim";
import { MapBackdrop, type Camera } from "./MapBackdrop";
import { FOLLOWUP, FOLLOWUP_EN, RAMBLE, RAMBLE_EN_FIRST, TILES } from "./profile";

const W = 1920;
const H = 1080;
const sec = (s: number) => Math.round(s * FPS);

/* ---------------- Audio cues (clip seconds) ---------------- */
// Benji take: [audio start, audio end, clip start]
const VO: [number, number, number][] = [
  [0, 22.3, 0], //            hook + "Curbside helps them get accessible first."
  [23.76, 27.7, 23.0], //     "An owner just talks about their shop…"
  [28.62, 36.4, 31.6], //     "Claude listens… Parking, entrance, restroom, seating. Nothing is guessed."
  [37.16, 40.9, 40.0], //     "If something's missing, it asks one quick question, in their language."
];
const OWNER_AT = 27.0; //     Delia's first sentence, 0 to 4.06 s of her take
const OWNER_LEN = 4.3;
const at = (audioSec: number, seg: number) => VO[seg][2] + (audioSec - VO[seg][0]);
const CUE = {
  parking: at(31.76, 2),
  entrance: at(32.58, 2),
  restroom: at(33.42, 2),
  seating: at(34.38, 2),
  nothing: at(35.6, 2),
  followup: at(37.16, 3),
};
export const END = 46;

export function StyleTest() {
  const t = useCurrentFrame() / FPS;
  const beat2 = t >= 22.9;
  return (
    <AbsoluteFill className="v-root" style={{ background: "var(--cs-ground)" }}>
      {VO.map(([a, b, c], i) => (
        <Sequence key={i} from={sec(c)} durationInFrames={sec(b - a)}>
          <Audio src={staticFile("vo-benji.mp3")} startFrom={sec(a)} />
        </Sequence>
      ))}
      <Sequence from={sec(OWNER_AT)} durationInFrames={sec(OWNER_LEN)}>
        <Audio
          src={staticFile("vo-owner-vi.mp3")}
          volume={(f) => interpolate(f / FPS, [0, OWNER_LEN - 0.35, OWNER_LEN], [0.9, 0.9, 0], clamp)}
        />
      </Sequence>

      {!beat2 ? <Hook t={t} /> : <Talk t={t} />}

      {/* Fade to paper at the end */}
      <AbsoluteFill style={{ background: "var(--cs-ground)", opacity: prog(t, END - 0.8, END - 0.1) }} />
    </AbsoluteFill>
  );
}

/* ================= Hook + name card (0 to 22.9 s) ================= */

function Hook({ t }: { t: number }) {
  // The county drifts slowly under a paper veil; the words carry the scene.
  const cam: Camera = { lng: -117.86 + t * 0.0012, lat: 33.72, zoom: 10 + t * 0.012 };
  const push = 1 + t * 0.004; // camera never sits still
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", inset: 0, filter: "blur(1.5px)", opacity: 0.55 }}>
        <MapBackdrop camera={cam} width={W} height={H} />
      </div>
      <AbsoluteFill style={{ background: "var(--cs-ground)", opacity: 0.62 }} />
      <AbsoluteFill style={{ transform: `scale(${push})`, display: "grid", placeItems: "center" }}>
        <Line t={t} a={0.05} b={1.95} size={92}>
          Imagine a family noodle shop.
        </Line>
        <Big t={t} a={2.05} b={4.25} eyebrow="Open for" value="22 years" />
        <Line t={t} a={4.35} b={5.75} size={92}>
          Then a lawsuit.
        </Line>
        <Stack t={t} a={5.85} b={8.95} top="Over a mirror hung" value="1 inch" bottom="too high." />
        <Big t={t} a={9.1} b={13.95} value="$4,000+" sub="for one small barrier, under California law" />
        <Big t={t} a={14.1} b={16.6} value="$15,000" sub="what owners often settle for" />
        <Stack t={t} a={16.75} b={20.2} top="Immigrant owners are often" value="the last to hear" bottom="the rule." small />
        <NameCard t={t} a={20.35} />
      </AbsoluteFill>
      <div
        style={{
          position: "absolute", left: 72, bottom: 56, fontSize: 22, color: "var(--cs-ink-muted)",
          opacity: window(t, 0.4, 20.2, 0.4),
        }}
      >
        Illustrative example · Unruh Civil Rights Act, Cal. Civil Code §52 and §55.56
      </div>
    </AbsoluteFill>
  );
}

const center = { position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center" } as const;

function Line({ t, a, b, size, children }: { t: number; a: number; b: number; size: number; children: string }) {
  if (t < a - 0.1 || t > b + 0.4) return null;
  const words = children.split(" ");
  return (
    <div style={center}>
      <div style={{ fontSize: size, fontWeight: 300, letterSpacing: "-0.02em", lineHeight: 1.1 }}>
        {words.map((w, i) => (
          <span key={i} style={{ display: "inline-block", marginRight: "0.26em", ...rise(t, a + i * 0.07, { dist: 28, blur: 10, out: b }) }}>
            {w}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Scale cut: a huge figure, with a small line above or below. */
function Big({ t, a, b, value, eyebrow, sub }: { t: number; a: number; b: number; value: string; eyebrow?: string; sub?: string }) {
  if (t < a - 0.1 || t > b + 0.4) return null;
  const grow = 1 + prog(t, a, b, ease) * 0.04;
  return (
    <div style={center}>
      <div style={{ transform: `scale(${grow})` }}>
        {eyebrow && (
          <div className="cs-eyebrow" style={{ fontSize: 26, marginBottom: 12, ...rise(t, a, { dist: 16, out: b }) }}>
            {eyebrow}
          </div>
        )}
        <div style={{ fontSize: 280, fontWeight: 300, letterSpacing: "-0.04em", lineHeight: 1, ...rise(t, a + 0.06, { dur: 0.6, dist: 40, blur: 14, out: b }) }}>
          {value}
        </div>
        {sub && (
          <div style={{ fontSize: 40, color: "var(--cs-ink-soft)", marginTop: 20, ...rise(t, a + 0.5, { dist: 16, out: b }) }}>
            {sub}
          </div>
        )}
      </div>
    </div>
  );
}

function Stack({ t, a, b, top, value, bottom, small }: { t: number; a: number; b: number; top: string; value: string; bottom: string; small?: boolean }) {
  if (t < a - 0.1 || t > b + 0.4) return null;
  return (
    <div style={center}>
      <div>
        <div style={{ fontSize: 56, fontWeight: 300, color: "var(--cs-ink-soft)", ...rise(t, a, { dist: 18, out: b }) }}>{top}</div>
        <div style={{ fontSize: small ? 150 : 220, fontWeight: 300, letterSpacing: "-0.035em", lineHeight: 1.05, ...rise(t, a + 0.35, { dur: 0.6, dist: 36, blur: 12, out: b }) }}>
          {value}
        </div>
        <div style={{ fontSize: 56, fontWeight: 300, color: "var(--cs-ink-soft)", ...rise(t, a + 0.75, { dist: 18, out: b }) }}>{bottom}</div>
      </div>
    </div>
  );
}

function NameCard({ t, a }: { t: number; a: number }) {
  if (t < a - 0.1) return null;
  return (
    <div style={center}>
      <div>
        <div style={{ fontSize: 150, fontWeight: 600, letterSpacing: "-0.03em", ...rise(t, a, { dur: 0.6, dist: 30, blur: 12 }) }}>Curbside</div>
        <div style={{ fontSize: 44, fontWeight: 300, color: "var(--cs-ink-soft)", marginTop: 8, ...rise(t, a + 0.45, { dist: 16 }) }}>
          Get accessible before the lawsuit.
        </div>
      </div>
    </div>
  );
}

/* ================= Beat 2: talk in your own language (22.9 to 46 s) ================= */

// Stage is laid out at the app's 1440 width, then scaled to 1080p and moved by the camera.
const SW = 1440;
const SH = 810;
type Shot = { x: number; y: number; s: number };
const SHOTS: [number, Shot][] = [
  [22.9, { x: 390, y: 380, s: 1.22 }],
  [29.4, { x: 395, y: 380, s: 1.27 }],
  [31.4, { x: 720, y: 405, s: 1.0 }],
  [33.0, { x: 720, y: 405, s: 1.02 }],
  [34.3, { x: 1075, y: 415, s: 1.32 }],
  [39.4, { x: 1080, y: 420, s: 1.36 }],
  [40.4, { x: 390, y: 600, s: 1.45 }],
  [43.6, { x: 395, y: 600, s: 1.5 }],
  [45.2, { x: 720, y: 405, s: 1.0 }],
];
function camera(t: number): Shot {
  let prev = SHOTS[0];
  for (const s of SHOTS) {
    if (t < s[0]) {
      const p = interpolate(t, [prev[0], s[0]], [0, 1], { ...clamp, easing: ease });
      const lerp = (k: keyof Shot) => prev[1][k] + (s[1][k] - prev[1][k]) * p;
      return { x: lerp("x"), y: lerp("y"), s: lerp("s") };
    }
    prev = s;
  }
  return prev[1];
}

function Talk({ t }: { t: number }) {
  const cam = camera(t);
  const k = (W / SW) * cam.s;
  const tx = W / 2 - cam.x * k;
  const ty = H / 2 - cam.y * k;
  const mapCam: Camera = { lng: -117.9897 + (t - 23) * 0.0004, lat: 33.7593, zoom: 13.1 + Math.log2(cam.s) * 0.6 + (t - 23) * 0.006 };
  return (
    <AbsoluteFill style={{ opacity: prog(t, 22.9, 23.25) }}>
      <MapBackdrop camera={mapCam} width={W} height={H} />
      <div style={{ position: "absolute", left: 0, top: 0, width: SW, height: SH, transformOrigin: "0 0", transform: `translate(${tx}px, ${ty}px) scale(${k})` }}>
        <Composer t={t} />
        <FollowUp t={t} />
        <ProfileCard t={t} />
        <Cursor t={t} />
      </div>
      <Subtitle t={t} />
      <div style={{ position: "absolute", right: 40, bottom: 28, fontSize: 20, color: "var(--cs-ink-muted)", padding: "8px 16px", borderRadius: 999, background: "var(--cs-chip-bg)" }}>
        Demo business and owner voice made up for this video
      </div>
    </AbsoluteFill>
  );
}

const LANGS = ["Tiếng Việt", "Español", "한국어", "中文", "English"];

function Composer({ t }: { t: number }) {
  const listening = t >= OWNER_AT - 0.3 && t < 32.6;
  // Typing follows the spoken sentence; the rest of the ramble finishes quickly after the voice fades.
  const first = RAMBLE[0];
  const rest = " " + RAMBLE.slice(1).join(" ");
  const n1 = Math.floor(prog(t, OWNER_AT + 0.05, OWNER_AT + 4.06, (x) => x) * first.length);
  const n2 = Math.floor(prog(t, 31.2, 32.6, (x) => x) * rest.length);
  const text = first.slice(0, n1) + (n1 >= first.length ? rest.slice(0, n2) : "");
  const caret = t > OWNER_AT - 0.3 && t < 33 && Math.floor(t * 2.2) % 2 === 0;
  const pulse = (t * 1.1) % 1;
  return (
    <div className="cs-glass-dialog" style={{ position: "absolute", left: 60, top: 56, width: 660, padding: 40, ...rise(t, 23.0, { dur: 0.6, dist: 20 }) }}>
      <div className="cs-eyebrow">Get accessible before the lawsuit.</div>
      <div style={{ fontSize: 56, fontWeight: 300, lineHeight: 1.08, letterSpacing: "-0.02em", margin: "14px 0 22px" }}>Tell us about your business.</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
        {LANGS.map((l, i) => {
          const on = i === 0 && t >= 24.4;
          return (
            <span
              key={l}
              className="cs-pill"
              style={{
                minHeight: 40, padding: "0 16px", fontSize: 16,
                background: on ? "var(--cs-ink)" : "var(--cs-chip-bg)", color: on ? "var(--cs-card)" : "var(--cs-ink)",
                ...rise(t, 23.5 + i * 0.12, { dist: 12 }),
              }}
            >
              {l}
            </span>
          );
        })}
      </div>
      <div className="cs-inset" style={{ minHeight: 230, padding: "18px 20px", fontSize: 20, lineHeight: 1.5 }}>
        {text}
        {caret && <span style={{ display: "inline-block", width: 2, height: 24, background: "var(--cs-ink)", verticalAlign: "-4px", marginLeft: 1 }} />}
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 16, alignItems: "center" }}>
        <span
          className="cs-pill"
          style={{
            position: "relative", minHeight: 48, padding: "0 20px", fontSize: 17,
            background: listening ? "var(--cs-you)" : "var(--cs-chip-bg)", color: listening ? "#fff" : "var(--cs-ink)",
            boxShadow: listening ? `0 0 0 ${pulse * 14}px rgba(15,118,110,${0.35 * (1 - pulse)}), var(--cs-shadow-chip)` : "var(--cs-shadow-chip)",
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          {listening ? "Listening…" : "Start talking"}
        </span>
        <span style={{ flex: 1 }} />
        <span
          className="cs-pill"
          style={{ minHeight: 48, padding: "0 22px", fontSize: 17, background: t > 33.6 ? "var(--cs-you)" : "var(--cs-ink)", color: "var(--cs-card)" }}
        >
          {t > 33.6 ? "Profile ready" : t > 29.4 ? "Reading what you wrote" : "Build my profile"}
        </span>
      </div>
    </div>
  );
}

function ProfileCard({ t }: { t: number }) {
  const groups = ["The basics", "Your building", "Languages"];
  const hl: Record<string, [number, number]> = {
    lot: [CUE.parking, CUE.entrance], shared: [CUE.parking, CUE.entrance],
    steps: [CUE.entrance, CUE.restroom], door: [CUE.entrance, CUE.restroom],
    restroom: [CUE.restroom, CUE.seating], seats: [CUE.seating, CUE.nothing],
  };
  const done = t > 33.6;
  return (
    <div className="cs-glass-card" style={{ position: "absolute", left: 760, top: 40, width: 640, padding: "26px 28px", ...rise(t, 23.2, { dur: 0.6, dist: 20 }) }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <div style={{ fontSize: 32, fontWeight: 400 }}>Your business profile</div>
        {t > 29.4 && (
          <span className="cs-pill" style={{ minHeight: 36, padding: "0 14px", fontSize: 15, background: done ? "var(--cs-you-tint)" : "var(--cs-fill-subtle)", color: done ? "var(--cs-you-text)" : "var(--cs-ink-soft)", boxShadow: "none" }}>
            {done ? "✓ Profile filled in" : "Filling in your profile"}
          </span>
        )}
      </div>
      {groups.map((g) => {
        const rows = TILES.map((tile, i) => ({ tile, i })).filter((r) => r.tile.group === g);
        const firstAt = 30.0 + rows[0].i * 0.28;
        return (
          <div key={g} style={{ marginTop: 12 }}>
            <div className="cs-eyebrow" style={{ fontSize: 13, marginBottom: 8, opacity: t > firstAt ? 1 : 0.35 }}>{g}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {rows.map(({ tile, i }) => {
                const appear = 30.0 + i * 0.28;
                const h = hl[tile.key];
                const lit = h ? Math.min(prog(t, h[0], h[0] + 0.25), 1 - prog(t, h[1] - 0.1, h[1] + 0.25)) : 0;
                if (t < appear) {
                  return <div key={tile.key} style={{ gridColumn: tile.wide ? "span 2" : undefined, height: 62, borderRadius: 18, border: "1px dashed rgba(20,35,60,.15)" }} />;
                }
                return (
                  <div
                    key={tile.key}
                    className="cs-tile"
                    style={{
                      gridColumn: tile.wide ? "span 2" : undefined, padding: "9px 16px",
                      ...rise(t, appear, { dist: 10 }),
                      boxShadow: lit ? `0 0 0 ${2 + lit}px var(--cs-ink), var(--cs-shadow-chip)` : "var(--cs-shadow-chip)",
                      background: lit ? "var(--cs-card)" : undefined,
                    }}
                  >
                    <div style={{ fontSize: 14, color: "var(--cs-ink-muted)" }}>{tile.label}</div>
                    <div style={{ fontSize: 19, fontWeight: 500, marginTop: 2 }}>{tile.value}</div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {/* "Nothing is guessed": the owner's own words under the parking fact (QuoteChip) */}
      {t > CUE.nothing - 0.6 && (
        <div style={{ position: "absolute", left: 330, top: 382, width: 300, ...rise(t, CUE.nothing - 0.4, { dist: 10 }) }}>
          <div className="cs-pill" style={{ display: "block", borderRadius: 18, padding: "12px 16px", fontSize: 16, lineHeight: 1.4, fontWeight: 400, color: "var(--cs-ink-soft)", background: "var(--cs-card)", boxShadow: "var(--cs-shadow-toast)" }}>
            <div style={{ fontSize: 13, color: "var(--cs-ink-muted)", marginBottom: 4 }}>From what you said:</div>
            “{TILES.find((x) => x.key === "lot")!.quote}”
          </div>
        </div>
      )}
    </div>
  );
}

function FollowUp({ t }: { t: number }) {
  if (t < CUE.followup - 0.4) return null;
  return (
    <div
      className="cs-glass-card"
      style={{ position: "absolute", left: 60, top: 560, width: 660, padding: "24px 28px", background: "linear-gradient(var(--cs-you-tint), var(--cs-you-tint)), var(--cs-glass)", ...rise(t, CUE.followup - 0.3, { dur: 0.6, dist: 24 }) }}
    >
      <div className="cs-eyebrow" style={{ color: "var(--cs-you-text)", fontSize: 13 }}>One quick question</div>
      <div style={{ fontSize: 21, lineHeight: 1.45, marginTop: 10 }}>{FOLLOWUP}</div>
      <div style={{ fontSize: 16, color: "var(--cs-ink-muted)", marginTop: 8, ...rise(t, CUE.followup + 0.6, { dist: 8 }) }}>{FOLLOWUP_EN}</div>
    </div>
  );
}

/** A plain navy pointer that eases to what the voice is talking about (no click effects). */
function Cursor({ t }: { t: number }) {
  const path: [number, number, number][] = [
    [30.5, 560, 560],
    [33.8, 600, 640],
    [CUE.parking, 1262, 392],
    [CUE.nothing - 0.5, 1270, 398],
    [CUE.followup + 0.4, 600, 700],
  ];
  if (t < 30.5) return null;
  let x = path[0][1], y = path[0][2];
  for (let i = 1; i < path.length; i++) {
    const p = prog(t, path[i][0] - 0.9, path[i][0], spring);
    x += (path[i][1] - x) * p;
    y += (path[i][2] - y) * p;
  }
  return (
    <svg width="26" height="30" viewBox="0 0 26 30" style={{ position: "absolute", left: x, top: y, opacity: prog(t, 30.5, 30.9), filter: "drop-shadow(0 2px 4px rgba(48,30,10,.3))" }}>
      <path d="M2 2 L2 24 L8 18 L12 28 L16 26 L12 16 L20 16 Z" fill="var(--cs-ink)" stroke="var(--cs-card)" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function Subtitle({ t }: { t: number }) {
  const on = window(t, OWNER_AT + 0.1, OWNER_AT + 4.2, 0.2);
  if (on <= 0) return null;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 84, display: "grid", placeItems: "center", opacity: on }}>
      <span style={{ fontSize: 34, padding: "10px 22px", borderRadius: 16, background: "var(--cs-glass-strong)", boxShadow: "var(--cs-shadow-chip)" }}>{RAMBLE_EN_FIRST}</span>
    </div>
  );
}
