// Voice typing with the browser's Web Speech API (brief 3.1).
// Interim results stream into the text box; final results are committed.
// If the API isn't available, `supported` is false and the UI hides the mic.
import { useCallback, useEffect, useRef, useState } from "react";

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function getCtor(): (new () => SpeechRecognitionLike) | undefined {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition) as (new () => SpeechRecognitionLike) | undefined;
}

export type SpeechStatus = "idle" | "listening" | "denied" | "error";

/**
 * @param base the text already in the box when listening starts; speech is appended to it.
 * @param onText called with base + committed + interim text as it changes.
 */
export function useSpeech(lang: string, onText: (text: string) => void) {
  const supported = typeof window !== "undefined" && !!getCtor();
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const rec = useRef<SpeechRecognitionLike | null>(null);
  const committed = useRef("");
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  const stop = useCallback(() => {
    rec.current?.stop();
  }, []);

  const start = useCallback(
    (base: string) => {
      const Ctor = getCtor();
      if (!Ctor) return;
      rec.current?.abort();
      const r = new Ctor();
      r.lang = lang;
      r.continuous = true;
      r.interimResults = true;
      committed.current = base && !/\s$/.test(base) ? base + " " : base;
      r.onresult = (e) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          const text = res[0].transcript;
          if (res.isFinal) committed.current += text.trim() + " ";
          else interim += text;
        }
        onTextRef.current(committed.current + interim);
      };
      r.onerror = (e) => {
        setStatus(e.error === "not-allowed" || e.error === "service-not-allowed" ? "denied" : e.error === "no-speech" || e.error === "aborted" ? "idle" : "error");
      };
      r.onend = () => {
        onTextRef.current(committed.current.trimEnd());
        setStatus((s) => (s === "listening" ? "idle" : s));
        rec.current = null;
      };
      rec.current = r;
      try {
        r.start();
        setStatus("listening");
      } catch {
        setStatus("error");
      }
    },
    [lang],
  );

  useEffect(() => () => rec.current?.abort(), []);

  return { supported, status, start, stop };
}
