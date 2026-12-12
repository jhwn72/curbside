// What drives the waveform: the real microphone level while listening (Web Audio analyser),
// and the rhythm of typing otherwise. Values live in refs so the canvas can read them every
// frame without re-rendering React.
import { useCallback, useEffect, useRef } from "react";

export type VoiceLevel = {
  /** Smoothed mic loudness, 0..1. Stays 0 when not listening or when the mic can't be opened. */
  mic: React.MutableRefObject<number>;
  /** Typing energy, 0..1. Each keystroke adds to it; the waveform lets it decay. */
  typing: React.MutableRefObject<number>;
  /** Whether a mic analyser is running. */
  live: React.MutableRefObject<boolean>;
  /** Call on each keystroke. */
  bump: () => void;
  /** Subscribe to "something changed, start drawing". Returns the unsubscribe. */
  onWake: (fn: () => void) => () => void;
};

export function useVoiceLevel(listening: boolean): VoiceLevel {
  const mic = useRef(0);
  const typing = useRef(0);
  const live = useRef(false);
  const wakers = useRef(new Set<() => void>());
  const wake = () => wakers.current.forEach((fn) => fn());

  useEffect(() => {
    if (!listening || !navigator.mediaDevices?.getUserMedia) return;
    let stopped = false;
    let raf = 0;
    let stream: MediaStream | undefined;
    let ctx: AudioContext | undefined;
    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(s).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        live.current = true;
        wake();
        const tick = () => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          // RMS of speech sits around 0.02–0.2; map it to 0..1 with a soft curve.
          const rms = Math.sqrt(sum / buf.length);
          const target = Math.min(1, Math.pow(rms * 6, 0.8));
          mic.current += (target - mic.current) * (target > mic.current ? 0.45 : 0.12);
          raf = requestAnimationFrame(tick);
        };
        tick();
      })
      .catch(() => {
        /* No mic level (denied or busy): speech typing still works, the line follows the text instead. */
      });
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      live.current = false;
      mic.current = 0;
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close();
    };
  }, [listening]);

  const bump = useCallback(() => {
    typing.current = Math.min(1, typing.current + 0.32);
    wake();
  }, []);

  const onWake = useCallback((fn: () => void) => {
    wakers.current.add(fn);
    return () => void wakers.current.delete(fn);
  }, []);

  return { mic, typing, live, bump, onWake };
}
