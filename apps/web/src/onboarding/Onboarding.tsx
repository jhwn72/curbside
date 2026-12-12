import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { prefersReducedMotion, variants } from "@/design/motion";
import { ThinkingLoader } from "@/components/ui/thinking-loader";
import { BusinessProfileSchema } from "@curbside/shared";
import { LOCALES, useI18n, type Locale } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { BRAND } from "@curbside/shared";
import { Button, Field, LoadingButton, Notice, Select, useToast } from "@/components/ui";
import { Eyebrow, GlassPanel } from "@/components/clearday";
import { GlassButton } from "@/components/liquid-glass";
import { Backdrop } from "./Backdrop";
import { ProfileCard, fieldText, type Reveal } from "./ProfileCard";
import { FIELDS, quoteKeyFor } from "./fields";
import { SourceText, type Quote } from "./SourceText";
import { Thread } from "./Thread";
import { Waveform } from "./Waveform";
import { useArrivals } from "./useArrivals";
import { useVoiceLevel } from "./useVoiceLevel";
import { detectLanguage, languageName } from "./detectLanguage";
import "./voice.css";
import { mergePartial, recordingNames, replayRecording, startExtract, startSession, type ExtractEvent, type ExtractFinal, type PartialProfile } from "./extract";
import { useSpeech } from "./useSpeech";
import { useProfileEdits } from "./useProfileEdits";
import { EmailStep, Lookup, type LinkIssue } from "./Finish";

type Status = "idle" | "busy" | "done" | "api_down" | "not_built" | "error";

export function Onboarding({
  profile,
  setProfile,
  onShowMap,
  linkIssue,
}: {
  profile: PartialProfile;
  setProfile: (p: PartialProfile | ((p: PartialProfile) => PartialProfile)) => void;
  onShowMap: () => void;
  /** The owner opened an expired or used magic link. */
  linkIssue?: LinkIssue;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const titleId = useId();
  const hintId = useId();
  const sourceLabelId = useId();
  const [text, setText] = useState("");
  const [status, setStatus] = useState<Status>(profile.business_type ? "done" : "idle");
  const [phase, setPhase] = useState<"empty" | "streaming" | "final">(profile.business_type ? "final" : "empty");
  const [final, setFinal] = useState<ExtractFinal | null>(null);
  const { edited, clearEdited, sendFollowup: saveFollowup, saveEdit: saveField } = useProfileEdits(profile, setProfile);
  const [tooShort, setTooShort] = useState(false);
  const abort = useRef<AbortController | null>(null);
  // Voice into profile: the words read in this visit stay on screen as the source of each field.
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [view, setView] = useState<"edit" | "source">("edit");
  const [reads, setReads] = useState(0);
  const [streamOpen, setStreamOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [liveMsg, setLiveMsg] = useState("");
  const sourceRef = useRef<HTMLDivElement>(null);
  // How long Claude's read really took (request to final event), not how long the animation ran.
  const readStart = useRef(0);
  const [readSecs, setReadSecs] = useState<number | null>(null);

  // A saved profile restored from the session (after a reload or the magic link) shows as finished.
  useEffect(() => {
    if (profile.business_type && phase === "empty" && status === "idle") {
      setPhase("final");
      setStatus("done");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.business_type]);

  const defaultSpeech = LOCALES.find((l) => l.code === locale)?.speech ?? navigator.language;
  const [speechLang, setSpeechLang] = useState<string>(navigator.language || defaultSpeech);
  const speech = useSpeech(speechLang, setText);
  const listening = speech.status === "listening";
  const level = useVoiceLevel(listening);
  // Speech fills the box without key presses: let the line follow it too.
  useEffect(() => {
    if (listening) level.bump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const detected = useMemo(() => detectLanguage(text), [text]);

  const readThisVisit = reads > 0;
  const onLand = useCallback(
    (path: string) => {
      const def = FIELDS.find((f) => f.path === path);
      if (!def) return;
      setLiveMsg(t("onb.landed", { field: t(def.label), value: fieldText(def, profileRef.current, t, locale) }));
    },
    [t, locale],
  );
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const arrivals = useArrivals({ profile, phase, enabled: readThisVisit, source: sourceRef, onLand });
  const heroDone = phase === "final" && arrivals.idle;
  useEffect(() => {
    if (readThisVisit && heroDone && arrivals.landed.length) setLiveMsg(t("onb.fieldsFound", { n: arrivals.landed.length }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heroDone]);
  const reveal: Reveal | undefined = readThisVisit
    ? { shown: arrivals.shown, landing: arrivals.landing, idle: arrivals.idle, register: arrivals.register, active, onActive: setActive }
    : undefined;
  const quotes: Quote[] = useMemo(
    () => Object.entries(profile.source_quotes ?? {}).map(([path, quote]) => ({ path, quote })),
    [profile.source_quotes],
  );
  const showSource = view === "source" && submitted !== null && phase !== "empty";
  const activeKey = active ? quoteKeyFor(profile, active) : undefined;

  // Honest reading steps: each one is something that really happened in the stream.
  const steps = [t("onb.step.sending")];
  if (streamOpen) steps.push(t("onb.step.reading"));
  for (const p of arrivals.landed) {
    const def = FIELDS.find((f) => f.path === p);
    if (def) steps.push(t("onb.step.found", { field: t(def.label) }));
  }

  const consume = async (events: AsyncIterable<ExtractEvent>) => {
    let acc: PartialProfile = {};
    for await (const ev of events) {
      if (ev.kind === "start") {
        setStreamOpen(true);
      } else if (ev.kind === "partial") {
        setStreamOpen(true);
        acc = mergePartial(acc, ev.profile);
        setProfile(acc);
      } else if (ev.kind === "final") {
        // The API validates with the same shared schema; this catches contract drift in dev.
        const check = BusinessProfileSchema.safeParse(ev.result.profile);
        if (!check.success && import.meta.env.DEV) console.warn("[onboard] final profile failed BusinessProfileSchema", check.error.issues);
        // Sign in as the new profile only now that it is saved; the next steps need the cookie.
        if (ev.result.session_token) await startSession(ev.result.session_token);
        setProfile(ev.result.profile);
        setReadSecs(Math.max(1, Math.round((performance.now() - readStart.current) / 1000)));
        setFinal(ev.result);
        setPhase("final");
        setStatus("done");
        return;
      } else {
        setStatus("error");
        setPhase(Object.keys(acc).length ? "final" : "empty");
        return;
      }
    }
    // Stream ended without a final message: keep what arrived, mark the rest unknown.
    setPhase(Object.keys(acc).length ? "final" : "empty");
    setStatus(Object.keys(acc).length ? "done" : "error");
  };

  const begin = () => {
    abort.current?.abort();
    abort.current = new AbortController();
    setProfile({});
    clearEdited();
    setFinal(null);
    setPhase("streaming");
    setStatus("busy");
    setStreamOpen(false);
    setActive(null);
    readStart.current = performance.now();
    setReadSecs(null);
    setReads((n) => n + 1);
    return abort.current.signal;
  };

  const submit = async () => {
    if (listening) speech.stop();
    if (text.trim().split(/\s+/).length < 3) {
      setTooShort(true);
      return;
    }
    setTooShort(false);
    setSubmitted(text.trim());
    setView("source");
    // Phones: bring the words up so the phrases and the first tiles share the screen.
    if (matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => sourceRef.current?.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" }));
    }
    const signal = begin();
    try {
      const res = await startExtract(text.trim(), speechLang, signal);
      if (res.state !== "ok") {
        setPhase("empty");
        setStatus(res.state === "error" ? "error" : res.state);
        return;
      }
      await consume(res.data);
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") {
        setStatus("error");
        setPhase("empty");
      }
    }
  };

  const replay = async (name: string) => {
    setSubmitted(null);
    setView("edit");
    const signal = begin();
    await consume(replayRecording(name, signal));
  };

  const sendFollowup = async (answer: string): Promise<boolean> => {
    const settled = await saveFollowup(answer);
    if (settled) setFinal((f) => (f ? { ...f, followup_question: undefined } : f));
    return settled;
  };

  const saveEdit = async (path: string, value: unknown) => {
    const result = await saveField(path, value);
    if (result !== "local") toast(t(result === "saved" ? "toast.saved" : "toast.saveFailed"));
  };

  const statusMsg: Partial<Record<Status, MessageKey>> = {
    api_down: "onb.status.api_down",
    not_built: "onb.status.not_built",
    error: "onb.status.error",
  };

  const empty = !text.trim();

  return (
    <div className="relative isolate min-h-[calc(100vh-64px)]">
      <Backdrop />
      <div className="mx-auto grid w-full max-w-[1360px] items-start gap-6 px-4 pt-6 pb-12 sm:px-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-8 lg:pt-12">
        <GlassPanel as="section" kind="dialog" aria-labelledby={titleId} className="cs-pop flex flex-col gap-6 p-6 [transform-origin:50%_0%] sm:p-10 lg:sticky lg:top-24">
          <div className="flex flex-col gap-3">
            <Eyebrow>{BRAND.tagline}</Eyebrow>
            <h1 id={titleId} className="text-display-phone leading-[1.08] font-normal tracking-tight text-ink sm:text-display sm:font-light">
              {t("onb.title")}
            </h1>
            <p id={hintId} className={"text-lede leading-normal text-ink-soft " + (showSource ? "max-lg:hidden" : "")}>
              {t("onb.hint")}
            </p>
          </div>

          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {/* Prompt box (designbookmark) in Liquid Glass: the owner's words, a live line that answers their voice or typing,
                and, once read, the same words kept as the source each profile field lifts out of. */}
            <div className={"cs-inset cs-voice-box flex flex-col " + (listening ? "is-listening" : "")}>
              {showSource ? (
                <SourceText
                  ref={sourceRef}
                  text={submitted!}
                  quotes={quotes}
                  lit={arrivals.lit}
                  active={activeKey ?? null}
                  lang={detectLanguage(submitted!) ?? speechLang}
                  labelledBy={sourceLabelId}
                />
              ) : (
                <textarea
                  aria-labelledby={titleId}
                  aria-describedby={hintId + (tooShort ? " onb-short" : "")}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={level.bump}
                  rows={5}
                  lang={detected ?? speechLang}
                  className="cs-voice-field min-h-36 w-full resize-y rounded-t-banner bg-transparent px-5 pt-5 pb-2 text-lede leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none sm:min-h-52"
                />
              )}
              <div className="flex items-center gap-3 px-5">
                <span id={sourceLabelId} className={showSource ? "cs-eyebrow flex-none" : "sr-only"}>
                  {t("onb.source.label")}
                </span>
                <Waveform level={level} listening={listening} className={"cs-wave min-w-0 flex-1 " + (showSource ? "opacity-40" : "")} />
                {!showSource && detected && (
                  <span key={detected} className="cs-lang-hint flex-none text-small text-ink-muted">
                    {t("onb.lang.detected", { lang: languageName(detected) })}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 px-3 pt-1 pb-3">
                {showSource && (
                  <Button
                    variant="secondary"
                    onClick={() => setView("edit")}
                    disabled={status === "busy"}
                    className="!min-h-12 px-5"
                  >
                    {t("onb.source.edit")}
                  </Button>
                )}
                {speech.supported && !showSource && (
                  <>
                    <GlassButton
                      size="lg"
                      material={listening ? "tinted" : "clear"}
                      tint={0.7}
                      aria-pressed={listening}
                      onClick={() => (listening ? speech.stop() : speech.start(text))}
                      className={"!h-12 !px-5 text-[17px] !font-medium " + (listening ? "cs-listening bg-you text-white" : "text-ink")}
                      icon={<MicIcon />}
                      iconPosition="start"
                    >
                      {listening ? t("onb.mic.stop") : t("onb.mic.start")}
                    </GlassButton>
                    <label className="cs-pill relative min-h-12 cursor-pointer pr-4 pl-4">
                      <span className="sr-only">{t("onb.mic.lang")}</span>
                      <GlobeIcon />
                      <span aria-hidden="true" className="hidden max-w-28 truncate sm:inline">
                        {speechOptions(speechLang).find((o) => o.tag === speechLang)?.label ?? speechLang}
                      </span>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                      <select
                        value={speechLang}
                        onChange={(e) => setSpeechLang(e.target.value)}
                        disabled={listening}
                        className="absolute inset-0 cursor-pointer opacity-0"
                      >
                        {speechOptions(speechLang).map((o) => (
                          <option key={o.tag} value={o.tag}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                <LoadingButton
                  type="submit"
                  state={status === "busy" || (readThisVisit && status === "done" && !heroDone) ? "busy" : status === "done" ? "done" : "idle"}
                  idleLabel={t("onb.submit")}
                  busyLabel={t("onb.submitting")}
                  doneLabel={t("onb.done")}
                  disabled={status === "busy" || (empty && status !== "done")}
                  className="w-full !min-h-12 !min-w-0 px-6 sm:ml-auto sm:w-auto"
                />
              </div>
            </div>
            <div aria-live="polite" className="flex flex-col gap-2 px-1">
              {tooShort && (
                <p id="onb-short" className="text-body text-ink-soft">
                  {t("onb.tooShort")}
                </p>
              )}
              {listening && (
                <p className="flex items-center gap-2 text-body font-medium text-you-text">
                  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-you" />
                  {t("onb.mic.listening")}
                </p>
              )}
              {speech.status === "denied" && <p className="text-body text-ink-soft">{t("onb.mic.denied")}</p>}
              {speech.status === "error" && <p className="text-body text-ink-soft">{t("onb.mic.error")}</p>}
            </div>
          </form>

          {statusMsg[status] && <Notice>{t(statusMsg[status]!)}</Notice>}
          {/* Each field as it lands, then a count: read out politely, never interrupting. */}
          <p aria-live="polite" className="sr-only">
            {liveMsg}
          </p>

          {import.meta.env.DEV && recordingNames.length > 0 && <DevReplay onReplay={replay} />}
        </GlassPanel>

        <div className="lg:pt-0">
          <ProfileCard
            profile={profile}
            phase={phase}
            edited={edited}
            onEdit={(path, v) => void saveEdit(path, v)}
            reveal={reveal}
            status={
              readThisVisit && phase !== "empty" && status !== "error" ? (
                <span role="status" className="flex">
                  <ThinkingLoader key={reads} phases={steps} phase={steps.length - 1} done={heroDone} doneLabel={(sec) => t("card.readIn", { s: String(readSecs ?? sec) })} />
                </span>
              ) : undefined
            }
            footer={
              ((phase === "final" && (!readThisVisit || arrivals.idle)) || linkIssue) && (
                <>
                  {final?.followup_question && <Followup question={final.followup_question} lang={profile.owner_language} onSend={sendFollowup} />}
                  {final?.lookup_available && profile.id && <Lookup profileId={profile.id} onProfile={setProfile} />}
                  <EmailStep profileId={profile.business_type ? profile.id : undefined} linkIssue={linkIssue} />
                  <button
                    type="button"
                    onClick={onShowMap}
                    className="cs-rise cs-focus-glow inline-flex min-h-11 items-center gap-2 self-start rounded-full px-1 text-body font-medium text-ink-soft underline decoration-ink/30 underline-offset-4 hover:text-ink hover:decoration-ink"
                  >
                    {t("onb.skipToMap")}
                    <ArrowIcon />
                  </button>
                </>
              )
            }
          />
        </div>
      </div>
      {showSource && active && activeKey && <Thread source={sourceRef.current} quoteKey={activeKey} tile={arrivals.tileFor(active)} />}
    </div>
  );
}

/** The one follow-up question as a conversational moment: Curbside's line in a bubble, the owner's answer in a small prompt box. */
function Followup({ question, lang, onSend }: { question: string; lang?: string; onSend: (a: string) => Promise<boolean> }) {
  const { t } = useI18n();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = useId();
  return (
    <motion.form
      variants={variants.rise}
      initial="hidden"
      animate="show"
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!answer.trim()) return;
        setBusy(true);
        setFailed(!(await onSend(answer.trim())));
        setBusy(false);
      }}
    >
      <Eyebrow>{t("card.followup.label")}</Eyebrow>
      <div className="flex items-end gap-3">
        <span aria-hidden="true" className="grid h-10 w-10 flex-none place-items-center rounded-full bg-ink text-[15px] font-semibold text-card">
          {BRAND.name.charAt(0)}
        </span>
        <motion.label
          htmlFor={id}
          lang={lang}
          variants={variants.pop}
          className="cs-tile cs-glow-edge cs-source max-w-[34rem] origin-bottom-left rounded-[22px] rounded-bl-md px-5 py-4 text-lede text-ink"
        >
          {question}
        </motion.label>
      </div>
      <div className="cs-inset cs-voice-box flex items-end gap-2 p-2 pl-4 sm:ml-[52px]">
        <textarea
          id={id}
          lang={lang}
          rows={2}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          className="min-h-12 flex-1 resize-none bg-transparent py-2.5 text-body text-ink focus-visible:outline-none"
        />
        <Button type="submit" disabled={busy || !answer.trim()} className="!min-h-12 flex-none px-5">
          {busy ? <span className="cs-spinner" aria-hidden="true" /> : null}
          {t("card.followup.send")}
        </Button>
      </div>
      <div aria-live="polite">{failed && <p className="text-body text-ink sm:ml-[52px]">{t("card.followup.failed")}</p>}</div>
    </motion.form>
  );
}

function DevReplay({ onReplay }: { onReplay: (name: string) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(recordingNames[0]);
  return (
    <details className="rounded-banner border border-dashed border-line p-4 text-body text-ink-soft">
      <summary className="min-h-11 cursor-pointer py-2 font-medium">{t("onb.dev.replay")}</summary>
      <div className="mt-3 flex items-end gap-3">
        <Field label={t("onb.dev.choose")}>
          {({ id }) => (
            <Select id={id} value={name} onChange={(e) => setName(e.target.value)}>
              {recordingNames.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          )}
        </Field>
        <Button variant="secondary" onClick={() => onReplay(name)}>
          {t("onb.dev.play")}
        </Button>
      </div>
    </details>
  );
}

/** Speech languages offered: our six UI languages plus the browser's own, labeled in their own language. */
function speechOptions(current: string) {
  const tags = new Set<string>([navigator.language, current, ...LOCALES.map((l) => l.speech)].filter(Boolean));
  return [...tags].map((tag) => {
    let label = tag;
    try {
      label = new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
    } catch {
      /* keep tag */
    }
    return { tag, label };
  });
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export type { Locale };
