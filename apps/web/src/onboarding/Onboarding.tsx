import { useEffect, useId, useRef, useState } from "react";
import { BusinessProfileSchema } from "@curbside/shared";
import { LOCALES, useI18n, type Locale } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { BRAND } from "@curbside/shared";
import { Button, Field, LoadingButton, Notice, Select, useToast } from "@/components/ui";
import { Eyebrow, GlassPanel } from "@/components/clearday";
import { GlassButton } from "@/components/liquid-glass";
import { Backdrop } from "./Backdrop";
import { ProfileCard } from "./ProfileCard";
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
  const [text, setText] = useState("");
  const [status, setStatus] = useState<Status>(profile.business_type ? "done" : "idle");
  const [phase, setPhase] = useState<"empty" | "streaming" | "final">(profile.business_type ? "final" : "empty");
  const [final, setFinal] = useState<ExtractFinal | null>(null);
  const { edited, clearEdited, sendFollowup: saveFollowup, saveEdit: saveField } = useProfileEdits(profile, setProfile);
  const [tooShort, setTooShort] = useState(false);
  const abort = useRef<AbortController | null>(null);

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

  const consume = async (events: AsyncIterable<ExtractEvent>) => {
    let acc: PartialProfile = {};
    for await (const ev of events) {
      if (ev.kind === "partial") {
        acc = mergePartial(acc, ev.profile);
        setProfile(acc);
      } else if (ev.kind === "final") {
        // The API validates with the same shared schema; this catches contract drift in dev.
        const check = BusinessProfileSchema.safeParse(ev.result.profile);
        if (!check.success && import.meta.env.DEV) console.warn("[onboard] final profile failed BusinessProfileSchema", check.error.issues);
        // Sign in as the new profile only now that it is saved; the next steps need the cookie.
        if (ev.result.session_token) await startSession(ev.result.session_token);
        setProfile(ev.result.profile);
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
    return abort.current.signal;
  };

  const submit = async () => {
    if (listening) speech.stop();
    if (text.trim().split(/\s+/).length < 3) {
      setTooShort(true);
      return;
    }
    setTooShort(false);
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
            <p id={hintId} className="text-lede leading-normal text-ink-soft">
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
            {/* Prompt box (designbookmark): one inset field with its toolbar inside; it lifts when focused. */}
            <div className={"cs-inset flex flex-col " + (listening ? "!shadow-[inset_0_0_0_2px_var(--cs-you)]" : "")}>
              <textarea
                aria-labelledby={titleId}
                aria-describedby={hintId + (tooShort ? " onb-short" : "")}
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={5}
                lang={speechLang}
                className="min-h-36 w-full resize-y rounded-t-banner bg-transparent px-5 pt-5 pb-2 text-lede leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-none sm:min-h-52"
              />
              <div className="flex flex-wrap items-center gap-2 px-3 pt-1 pb-3">
                {speech.supported && (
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
                  state={status === "busy" ? "busy" : status === "done" ? "done" : "idle"}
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

          {import.meta.env.DEV && recordingNames.length > 0 && <DevReplay onReplay={replay} />}
        </GlassPanel>

        <div className="lg:pt-0">
          <ProfileCard
            profile={profile}
            phase={phase}
            edited={edited}
            onEdit={(path, v) => void saveEdit(path, v)}
            footer={
              (phase === "final" || linkIssue) && (
                <>
                  {final?.followup_question && <Followup question={final.followup_question} onSend={sendFollowup} />}
                  {final?.lookup_available && profile.id && <Lookup profileId={profile.id} onProfile={setProfile} />}
                  <EmailStep profileId={profile.business_type ? profile.id : undefined} linkIssue={linkIssue} />
                  <Button variant="secondary" onClick={onShowMap} className="cs-rise self-start">
                    {t("card.toMap")}
                    <ArrowIcon />
                  </Button>
                </>
              )
            }
          />
        </div>
      </div>
    </div>
  );
}

/** The one follow-up question as a conversational moment: Curbside's line in a bubble, the owner's answer in a small prompt box. */
function Followup({ question, onSend }: { question: string; onSend: (a: string) => Promise<boolean> }) {
  const { t } = useI18n();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = useId();
  return (
    <form
      className="cs-rise flex flex-col gap-3"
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
        <label htmlFor={id} className="cs-tile max-w-[34rem] rounded-[22px] rounded-bl-md px-5 py-4 text-lede leading-snug text-ink">
          {question}
        </label>
      </div>
      <div className="cs-inset flex items-end gap-2 p-2 pl-4 sm:ml-[52px]">
        <textarea
          id={id}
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
    </form>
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
