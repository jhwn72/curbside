import { useEffect, useId, useRef, useState } from "react";
import { BusinessProfileSchema } from "@curbside/shared";
import { sendJson } from "@/lib/api";
import { LOCALES, useI18n, type Locale } from "@/i18n";
import type { MessageKey } from "@/i18n/en";
import { Button, Field, LoadingButton, Notice, Select, TextArea, useToast } from "@/components/ui";
import { ProfileCard } from "./ProfileCard";
import { mergePartial, recordingNames, replayRecording, startExtract, type ExtractEvent, type ExtractFinal, type PartialProfile } from "./extract";
import { useSpeech } from "./useSpeech";
import { readPath, writePath } from "./fields";
import { EmailStep, Lookup } from "./Finish";

type Status = "idle" | "busy" | "done" | "api_down" | "not_built" | "error";

export function Onboarding({
  profile,
  setProfile,
  onShowMap,
  linkExpired,
}: {
  profile: PartialProfile;
  setProfile: (p: PartialProfile | ((p: PartialProfile) => PartialProfile)) => void;
  onShowMap: () => void;
  /** The owner opened an expired or used magic link. */
  linkExpired?: boolean;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const titleId = useId();
  const hintId = useId();
  const [text, setText] = useState("");
  const [status, setStatus] = useState<Status>(profile.business_type ? "done" : "idle");
  const [phase, setPhase] = useState<"empty" | "streaming" | "final">(profile.business_type ? "final" : "empty");
  const [final, setFinal] = useState<ExtractFinal | null>(null);
  const [edited, setEdited] = useState<Set<string>>(new Set());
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
    setEdited(new Set());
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
    if (!profile.id) return false;
    const res = await sendJson<{ profile: PartialProfile; missing_fields: string[] }>("/v1/onboard/followup", "POST", {
      profile_id: profile.id,
      text: answer,
    });
    // One follow-up only (brief 3.1): after an answer, or if it was already answered, the question goes away.
    if (res.state === "ok") setProfile(res.data.profile);
    if (res.state === "ok" || (res.state === "error" && res.status === 409)) {
      setFinal((f) => (f ? { ...f, followup_question: undefined } : f));
      return true;
    }
    return false;
  };

  /** Owner corrections go to PATCH /v1/profile; the server's answer (re-geocoded if the address changed) wins. */
  const saveEdit = async (path: string, value: unknown) => {
    const before = profile;
    setProfile((p) => writePath(p, path, value));
    setEdited((s) => new Set(s).add(path));
    if (!profile.id) return;
    const res = await sendJson<{ profile: PartialProfile }>("/v1/profile", "PATCH", writePath({}, path, value));
    if (res.state === "ok") {
      setProfile(res.data.profile);
      toast(t("toast.saved"));
    } else {
      setProfile(before);
      setEdited((s) => {
        const n = new Set(s);
        if (readPath(before, path) === undefined) n.delete(path);
        return n;
      });
      toast(t("toast.saveFailed"));
    }
  };

  const statusMsg: Partial<Record<Status, MessageKey>> = {
    api_down: "onb.status.api_down",
    not_built: "onb.status.not_built",
    error: "onb.status.error",
  };

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-10 lg:py-12">
      <section aria-labelledby={titleId} className="flex flex-col gap-5">
        <h1 id={titleId} className="cs-rise text-[34px] leading-tight font-normal text-ink sm:text-hero">
          {t("onb.title")}
        </h1>
        <p id={hintId} className="cs-rise text-lede leading-normal text-ink-soft" style={{ animationDelay: "60ms" }}>
          {t("onb.hint")}
        </p>

        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="relative">
            <TextArea
              aria-labelledby={titleId}
              aria-describedby={hintId + (tooShort ? " onb-short" : "")}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={8}
              lang={speechLang}
              className="min-h-56 resize-y text-lede"
            />
          </div>
          {tooShort && (
            <p id="onb-short" className="text-body text-ink-soft">
              {t("onb.tooShort")}
            </p>
          )}

          <div className="flex flex-wrap items-end gap-3">
            {speech.supported && (
              <>
                <button
                  type="button"
                  onClick={() => (listening ? speech.stop() : speech.start(text))}
                  aria-pressed={listening}
                  className={
                    "cs-gel inline-flex min-h-[var(--cs-button-h)] items-center gap-2 rounded-full border px-5 text-button font-medium " +
                    (listening ? "cs-listening border-you bg-you text-white" : "border-line bg-card text-ink shadow-raised")
                  }
                >
                  <MicIcon />
                  {listening ? t("onb.mic.stop") : t("onb.mic.start")}
                </button>
                <div className="w-48">
                  <Field label={t("onb.mic.lang")}>
                    {({ id }) => (
                      <Select id={id} value={speechLang} onChange={(e) => setSpeechLang(e.target.value)} disabled={listening}>
                        {speechOptions(speechLang).map((o) => (
                          <option key={o.tag} value={o.tag}>
                            {o.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                </div>
              </>
            )}
            <LoadingButton
              type="submit"
              state={status === "busy" ? "busy" : status === "done" ? "done" : "idle"}
              idleLabel={t("onb.submit")}
              busyLabel={t("onb.submitting")}
              doneLabel={t("onb.done")}
              disabled={status === "busy"}
              className="ml-auto"
            />
          </div>
          <div aria-live="polite">
            {listening && <p className="text-body text-you-text">{t("onb.mic.listening")}</p>}
            {speech.status === "denied" && <p className="text-body text-ink-soft">{t("onb.mic.denied")}</p>}
            {speech.status === "error" && <p className="text-body text-ink-soft">{t("onb.mic.error")}</p>}
          </div>
        </form>

        {statusMsg[status] && <Notice>{t(statusMsg[status]!)}</Notice>}

        {import.meta.env.DEV && recordingNames.length > 0 && <DevReplay onReplay={replay} />}
      </section>

      <div className="lg:sticky lg:top-6 lg:self-start">
        <ProfileCard
          profile={profile}
          phase={phase}
          edited={edited}
          onEdit={(path, v) => void saveEdit(path, v)}
          footer={
            (phase === "final" || linkExpired) && (
              <>
                {final?.followup_question && <Followup question={final.followup_question} onSend={sendFollowup} />}
                {final?.lookup_available && profile.id && <Lookup profileId={profile.id} onProfile={setProfile} />}
                <EmailStep profileId={profile.business_type ? profile.id : undefined} linkExpired={linkExpired} />
                <Button variant="secondary" onClick={onShowMap} className="cs-rise self-start">
                  {t("card.toMap")}
                </Button>
              </>
            )
          }
        />
      </div>
    </div>
  );
}

function Followup({ question, onSend }: { question: string; onSend: (a: string) => Promise<boolean> }) {
  const { t } = useI18n();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = useId();
  return (
    <form
      className="cs-rise flex flex-col gap-3 rounded-banner bg-you-tint p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!answer.trim()) return;
        setBusy(true);
        setFailed(!(await onSend(answer.trim())));
        setBusy(false);
      }}
    >
      <p className="cs-eyebrow text-you-text">{t("card.followup.label")}</p>
      <label htmlFor={id} className="text-body text-ink">
        {question}
      </label>
      <TextArea id={id} rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} />
      <LoadingButton
        type="submit"
        state={busy ? "busy" : "idle"}
        idleLabel={t("card.followup.send")}
        busyLabel={t("onb.submitting")}
        doneLabel={t("card.followup.send")}
        disabled={busy}
        className="self-start"
      />
      <div aria-live="polite">{failed && <p className="text-body text-ink">{t("card.followup.failed")}</p>}</div>
    </form>
  );
}

function DevReplay({ onReplay }: { onReplay: (name: string) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(recordingNames[0]);
  return (
    <details className="rounded-banner border border-dashed border-line p-4 text-body">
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

export type { Locale };
