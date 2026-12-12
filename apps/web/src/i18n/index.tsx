import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en, type MessageKey, type Messages } from "./en";
import { vi } from "./vi";
import { es } from "./es";
import { ko } from "./ko";
import { zhHans } from "./zh-Hans";
import { zhHant } from "./zh-Hant";

export const LOCALES = [
  { code: "en", label: "English", speech: "en-US" },
  { code: "vi", label: "Tiếng Việt", speech: "vi-VN" },
  { code: "es", label: "Español", speech: "es-US" },
  { code: "ko", label: "한국어", speech: "ko-KR" },
  { code: "zh-Hans", label: "简体中文", speech: "zh-CN" },
  { code: "zh-Hant", label: "繁體中文", speech: "zh-TW" },
] as const;

export type Locale = (typeof LOCALES)[number]["code"];

const MESSAGES: Record<Locale, Messages> = { en, vi, es, ko, "zh-Hans": zhHans, "zh-Hant": zhHant };

/** Maps a BCP-47 tag (browser language, owner_language) to a supported UI locale. */
export function matchLocale(tag: string | undefined): Locale {
  if (!tag) return "en";
  const t = tag.toLowerCase();
  if (t.startsWith("zh")) {
    return /hant|-tw|-hk|-mo/.test(t) ? "zh-Hant" : "zh-Hans";
  }
  const base = t.split("-")[0];
  return (LOCALES.find((l) => l.code === base)?.code as Locale) ?? "en";
}

type Ctx = { locale: Locale; setLocale: (l: Locale) => void; t: (k: MessageKey, vars?: Record<string, string | number>) => string };
const I18nContext = createContext<Ctx | null>(null);
const STORAGE_KEY = "curbside.locale";

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    return saved ? matchLocale(saved) : matchLocale(navigator.language);
  });

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    localStorage.setItem(STORAGE_KEY, l);
  }, []);

  const t = useCallback(
    (k: MessageKey, vars?: Record<string, string | number>) => {
      let s = MESSAGES[locale][k] ?? en[k];
      if (vars) for (const [name, v] of Object.entries(vars)) s = s.split(`{${name}}`).join(String(v));
      return s;
    },
    [locale],
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): Ctx {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n outside I18nProvider");
  return ctx;
}

/** Locale-aware date, e.g. "Mar 4, 2026". Unknown dates return undefined. */
export function formatDate(iso: string | undefined, locale: Locale): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  // A date-only value ("2026-10-19", a filing date) is a calendar day, not a UTC instant:
  // format it in UTC so it doesn't shift to the day before west of Greenwich.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", ...(dateOnly ? { timeZone: "UTC" } : {}) }).format(d);
}
