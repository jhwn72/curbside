// Source threads: the first-alert moment (brief 3.1, 7), built to show Curbside is not a chatbot.
//
// 1. Arrival: after the map flies to the owner's block, a notification glows out of their teal pin,
//    then grows into the alert card (Clear Day BWarning: the dialog grows from what it came from).
// 2. The alert streams in sentence by sentence (affectUI response stream). Each sentence that cites
//    a source draws a fine thread to that source, shown as a floating glass document: the docket,
//    the complaint, a news story, a rule page. Hover, focus or arrow keys light one thread at a time.
// 3. Numbered citation chips (affectUI cited answer) and a "Curbside is watching" footer read from
//    GET /v1/watching (the radars' real config).
//
// Data: the facts and sources come from /v1/feed/near-me (the same record the alert is about); the
// email itself, when POST /v1/alerts/send-first has one, is shown as sent. No text is generated here.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { formatDate, useI18n } from "@/i18n";
import { en, type MessageKey } from "@/i18n/en";
import { BRAND } from "@curbside/shared";
import type { PartialProfile } from "@/onboarding/extract";
import type { Loadable } from "@/lib/useEndpoint";
import { Button } from "@/components/ui";
import { Eyebrow, StateCard, StatusPill } from "@/components/clearday";
import type { NearMe } from "@/dashboard/feed";
import { isRecent } from "@/dashboard/lawsuits";
import { useFirstAlert, withBaseTarget } from "@/dashboard/useFirstAlert";
import { composeThread, pickLawsuit, sentenceText, type Doc, type Sentence, type Thread } from "./compose";
import { DocCard } from "./DocCard";
import { Watching } from "./Watching";
import { useThreadPaths } from "./useThreadPaths";
import { prefersReducedMotion } from "@/design/motion";
import "./threads.css";

const MAX_WAIT_MS = 3200; // the map's fly-to (--cs-flyto) finishes before the notification
const NOTIFY_MS = 1500;


/** English frames, English values, so a sentence never mixes languages. */
const words = {
  type: (t: string) => en[`bt.${t}` as MessageKey] ?? t,
  issue: (i: string) => en[`is.${i}` as MessageKey] ?? i,
  date: (d: string) => formatDate(d, "en") ?? d,
  miles: (n: number) => `${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(n)} miles`,
  list: (xs: string[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(xs),
};

export function SourceThreads({
  near,
  profile,
  canShow,
  onShowRecord,
  onClose,
}: {
  near: Loadable<NearMe>;
  profile: PartialProfile;
  canShow: (id: string) => boolean;
  onShowRecord: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const { res, retry } = useFirstAlert();
  const reduced = useMemo(prefersReducedMotion, []);

  const item = near.state === "ok" ? pickLawsuit(near.data) : undefined;
  const thread: Thread | undefined = useMemo(
    () => (item ? composeThread(item, profile.business_type, words, isRecent(item.record)) : undefined),
    [item, profile.business_type],
  );

  // ---------- Arrival phases ----------
  const notifyRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const from = useRef<DOMRect | null>(null);
  const [phase, setPhase] = useState<"wait" | "notify" | "open">(reduced ? "open" : "wait");
  const [pin, setPin] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (phase === "wait") {
      // Wait for the owner's pin to appear and stop moving (the map's fly-to), at most MAX_WAIT_MS.
      const start = performance.now();
      let prev = "";
      let still = 0;
      const id = window.setInterval(() => {
        const r = document.querySelector(".cs-you-pin")?.getBoundingClientRect();
        // Only a pin the owner can see (on phones the map may be below the fold).
        const inView = r && r.width && r.bottom > 0 && r.top < window.innerHeight;
        const pos = inView ? `${Math.round(r.left)},${Math.round(r.top)}` : "";
        still = pos && pos === prev ? still + 1 : 0;
        prev = pos;
        const timedOut = performance.now() - start > MAX_WAIT_MS;
        if ((pos && still >= 3) || timedOut) {
          clearInterval(id);
          // The pin's point is its bottom center (marker anchor "bottom").
          setPin(r && pos ? { x: r.left + r.width / 2, y: r.bottom + 10 } : null);
          setPhase("notify");
        }
      }, 120);
      return () => clearInterval(id);
    }
    if (phase === "notify") {
      const id = window.setTimeout(() => {
        from.current = notifyRef.current?.getBoundingClientRect() ?? null;
        setPhase("open");
      }, NOTIFY_MS);
      return () => clearTimeout(id);
    }
  }, [phase]);

  // ---------- Close: Escape, focus return ----------
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    opener.current = document.activeElement;
    return () => (opener.current as HTMLElement | null)?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);


  // The card grows out of the notification (FLIP), landing on the spring. Threads wait until it has landed.
  const [grown, setGrown] = useState(false);
  useLayoutEffect(() => {
    if (phase !== "open") return;
    headingRef.current?.focus({ preventScroll: true });
    const card = cardRef.current;
    const f = from.current;
    if (!card || !f || reduced) return setGrown(true);
    const to = card.getBoundingClientRect();
    const s = Math.max(0.2, f.width / to.width);
    const anim = card.animate(
      [
        { transform: `translate(${f.left - to.left}px, ${f.top - to.top}px) scale(${s}, ${Math.max(0.08, f.height / to.height)})`, opacity: 0.6, borderRadius: "999px" },
        { transform: "none", opacity: 1, borderRadius: "38px" },
      ],
      { duration: 760, easing: getComputedStyle(document.documentElement).getPropertyValue("--cs-spring").trim() || "ease-out" },
    );
    anim.onfinish = () => setGrown(true);
    return () => anim.cancel();
  }, [phase, reduced]);

  // ---------- Streaming ----------
  const total = thread?.sentences.length ?? 0;
  const [count, setCount] = useState(0);
  const streaming = phase === "open" && !!thread && count < total;
  useEffect(() => {
    if (!thread || phase !== "open") return;
    if (reduced) return setCount(total);
    if (count >= total) return;
    const s = thread.sentences[count];
    const n = s ? sentenceText(s).split(/\s+/).length : 1;
    const id = window.setTimeout(() => setCount((c) => c + 1), count === 0 ? 400 : 320 + n * 32);
    return () => clearTimeout(id);
  }, [thread, phase, count, total, reduced]);
  const finish = useCallback(() => setCount(total), [total]);

  // ---------- Lit thread ----------
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [docHover, setDocHover] = useState<number | null>(null);
  const active = focus ?? hover ?? (streaming ? count - 1 : null);
  const shownSentences = thread?.sentences.slice(0, count) ?? [];
  const citedNow = new Set(shownSentences.flatMap((s) => s.cites));
  const shownDocs = thread?.docs.filter((d) => citedNow.has(d.n)) ?? [];
  const activeDocs = new Set<number>(active !== null ? thread?.sentences[active]?.cites ?? [] : docHover !== null ? [docHover] : []);

  const layoutRef = useRef<HTMLDivElement>(null);
  const docsRef = useRef<HTMLOListElement>(null);
  const paths = useThreadPaths(layoutRef, docsRef, `${count}:${shownDocs.length}:${phase}:${grown}`);

  // Arrow keys move sentence to sentence (each sentence's first chip).
  const onTextKey = (e: ReactKeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const chips = [...(layoutRef.current?.querySelectorAll<HTMLElement>("[data-first-cite]") ?? [])];
    const i = chips.indexOf(document.activeElement as HTMLElement);
    const next = chips[i + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  const sent = res.state === "ok" ? res.data : undefined;
  const [showEmail, setShowEmail] = useState(false);
  const r = thread?.record;
  const subject =
    sent?.subject ??
    (r && item
      ? `${words.type(r.business_type)} ${item.distance_miles !== undefined && r.location_precision !== "city" ? words.miles(item.distance_miles) + " from you" : "in " + r.city} was sued`
      : t("inbox.title"));

  return createPortal(
    <div className={"st-stage" + (phase === "open" ? " is-open" : "")} onKeyDownCapture={() => streaming && finish()}>
      {phase === "open" && <div className="st-dim" aria-hidden="true" onClick={onClose} />}

      {phase === "notify" && (
        <>
          {pin && <span className="st-origin" style={{ left: pin.x, top: pin.y - 10 }} aria-hidden="true" />}
          <div
            ref={notifyRef}
            className="st-notify"
            role="status"
            style={pin ? { left: Math.min(Math.max(pin.x, 180), window.innerWidth - 180), top: pin.y - 24 } : { left: "50%", top: 120 }}
          >
            <span className="st-notify-dot" aria-hidden="true" />
            <span className="truncate">
              <b className="font-semibold">{BRAND.name}</b>
              {r ? ` · ${r.business_name} in ${r.city} was sued` : ` · ${t("inbox.loading")}`}
            </span>
          </div>
        </>
      )}

      {phase === "open" && (
        <>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("inbox.close")}
            className="st-close cs-gel grid h-12 w-12 place-items-center rounded-full bg-card text-ink shadow-raised"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>

          <div ref={layoutRef} className="st-layout" role="dialog" aria-modal="true" aria-labelledby={titleId}>
            <svg className={"st-threads" + (grown ? "" : " invisible")} aria-hidden="true">
              {paths
                .filter((p) => !p.mobile || p.si === active)
                .map((p) => {
                  const lit = p.si === active || (active === null && activeDocs.has(p.n));
                  const c = lit ? " is-lit" : "";
                  return (
                    <g key={p.key}>
                      <path className={"st-glowline" + c} d={p.d} />
                      <path className={"st-path is-drawing" + c} d={p.d} pathLength={1} />
                      <path className={"st-spark" + c} d={p.d} pathLength={1} />
                      {p.inner && lit && (
                        <>
                          <path className="st-glowline is-lit" d={p.inner} />
                          <path className="st-path st-inner is-lit" d={p.inner} pathLength={1} />
                        </>
                      )}
                      <circle className={"st-end" + c} cx={p.end[0]} cy={p.end[1]} r={4} />
                    </g>
                  );
                })}
            </svg>

            <article ref={cardRef} data-thread-exit="" className="st-card cs-arrive cs-glass-dialog flex flex-col gap-5 p-6 sm:p-8">
              <header className="flex items-start gap-3">
                <span aria-hidden="true" className="grid h-11 w-11 flex-none place-items-center rounded-full bg-ink text-[17px] font-semibold text-card">
                  {BRAND.name.charAt(0)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Eyebrow>{t("inbox.from")}</Eyebrow>
                  <h2 id={titleId} ref={headingRef} tabIndex={-1} className="text-[26px] leading-tight font-normal text-ink outline-none sm:text-title">
                    {subject}
                  </h2>
                  <EmailStatus res={res} retry={retry} />
                </div>
              </header>

              {near.state === "loading" && (
                <div role="status" className="flex flex-col gap-4">
                  <StatusPill phases={[t("inbox.loading")]} />
                  <div className="cs-skeleton h-[160px] rounded-[22px]" aria-hidden="true" />
                </div>
              )}
              {near.state !== "loading" && !thread && <StateCard title={t("panel.near.empty")} />}

              {thread && (
                <div
                  className={"st-text flex flex-col gap-1 text-lede leading-relaxed text-ink " + (active !== null ? "has-active" : "")}
                  aria-busy={streaming}
                  onKeyDown={onTextKey}
                >
                  {shownSentences.map((s, i) => (
                    <SentenceLine
                      key={s.id}
                      s={s}
                      i={i}
                      docs={thread.docs}
                      active={active === i}
                      animate={!reduced}
                      typing={streaming && i === count - 1}
                      onHover={(on) => setHover(on ? i : null)}
                      onFocus={(on) => setFocus(on ? i : null)}
                    />
                  ))}
                  {streaming && <span className="st-caret" aria-hidden="true" />}
                  {!streaming && <p className="sr-only" role="status">{shownSentences.length} lines, each linked to its source.</p>}
                </div>
              )}

              {thread && !streaming && (
                <div className="cs-fade flex flex-wrap items-center gap-2">
                  {canShow(thread.record.id) && (
                    <Button variant="secondary" className="min-h-11 px-5" onClick={() => onShowRecord(thread.record.id)}>
                      {t("near.showOnMap")}
                    </Button>
                  )}
                  {sent && (
                    <button
                      type="button"
                      aria-expanded={showEmail}
                      onClick={() => setShowEmail((v) => !v)}
                      className="cs-gel inline-flex min-h-11 items-center rounded-full px-4 text-chip font-medium text-ink underline underline-offset-4 hover:bg-pill"
                    >
                      {showEmail ? "Hide the email" : "Read the email as sent"}
                    </button>
                  )}
                </div>
              )}
              {sent && showEmail && (
                <iframe
                  title={t("inbox.frame")}
                  srcDoc={withBaseTarget(sent.html)}
                  sandbox="allow-popups allow-popups-to-escape-sandbox"
                  className="cs-rise block h-[480px] w-full rounded-[22px] bg-white ring-1 ring-hairline"
                />
              )}

              <Watching />
            </article>

            {thread && (
              <div className="st-sources relative z-[2] flex flex-col gap-3">
                <Eyebrow as="h3">Sources</Eyebrow>
                <ol ref={docsRef} className={"st-docs " + (activeDocs.size ? "has-active" : "")}>
                  {shownDocs.map((d, i) => (
                    <li key={d.n}>
                      <DocCard
                        doc={d}
                        record={thread.record}
                        index={i}
                        active={activeDocs.has(d.n)}
                        onPoint={(on) => setDocHover(on ? d.n : null)}
                      />
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}

function EmailStatus({ res, retry }: { res: ReturnType<typeof useFirstAlert>["res"]; retry: () => void }) {
  const { t } = useI18n();
  const base = "flex flex-wrap items-center gap-2 text-small text-ink-soft";
  if (res.state === "loading") return <p className={base}>{t("inbox.loading")}</p>;
  if (res.state === "ok") {
    const key = ({ sent: "inbox.status.sent", outbox: "inbox.status.outbox", duplicate: "inbox.status.duplicate" } as Record<string, MessageKey>)[res.data.status];
    return (
      <p className={base}>
        <span className="h-2 w-2 rounded-full bg-you" aria-hidden="true" />
        {key ? t(key) : res.data.status}
      </p>
    );
  }
  if (res.state === "none_yet")
    return (
      <p className={base}>
        <span className="rounded-full bg-fill-subtle px-2.5 py-0.5 font-semibold text-ink">Preview</span>
        Not emailed yet: alerts aren't connected on this server. Every line below is read from the court record.
      </p>
    );
  return (
    <p className={base}>
      {t("inbox.error")}
      <button type="button" onClick={retry} className="min-h-11 font-semibold text-ink underline underline-offset-4">
        {t("inbox.retry")}
      </button>
    </p>
  );
}

function SentenceLine({
  s,
  i,
  docs,
  active,
  animate,
  typing,
  onHover,
  onFocus,
}: {
  s: Sentence;
  i: number;
  docs: Doc[];
  active: boolean;
  animate: boolean;
  typing: boolean;
  onHover: (on: boolean) => void;
  onFocus: (on: boolean) => void;
}) {
  let w = 0;
  const first = docs.find((d) => d.n === s.cites[0]);
  return (
    <p
      className={"st-sentence " + (active ? "is-active" : "")}
      data-sentence={i}
      // Mouse only: a tap on a phone would leave a "hover" stuck on.
      onPointerEnter={(e) => e.pointerType === "mouse" && onHover(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && onHover(false)}
      // A click anywhere on the sentence opens its first source (the chips are the keyboard path).
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a") || !first) return;
        window.open(first.source.url, "_blank", "noopener,noreferrer");
      }}
    >
      {s.parts.map((p, k) => {
        const cls = p.strong ? "font-semibold " + (p.tone === "recent" ? "text-recent-text" : p.tone === "you" ? "text-you-text" : "") : "";
        if (!animate || !typing) return <span key={k} className={cls}>{p.text}</span>;
        // Words rise and sharpen in (designbookmark streaming reply).
        return (
          <span key={k} className={cls}>
            {p.text.split(/(\s+)/).map((tok, j) =>
              /^\s+$/.test(tok) || !tok ? tok : (
                <span key={j} className="st-word" style={{ ["--w" as string]: w++ }}>
                  {tok}
                </span>
              ),
            )}
          </span>
        );
      })}
      {s.cites.map((n, k) => {
        const d = docs.find((x) => x.n === n);
        if (!d) return null;
        return (
          <a
            key={n}
            href={d.source.url}
            target="_blank"
            rel="noreferrer"
            className="st-cite"
            data-cite={`${i}:${n}`}
            data-first-cite={k === 0 ? "" : undefined}
            aria-label={`Source ${n}: ${d.source.title}, ${d.source.publisher} (opens in a new tab)`}
            onFocus={() => onFocus(true)}
            onBlur={() => onFocus(false)}
          >
            {n}
          </a>
        );
      })}
    </p>
  );
}
