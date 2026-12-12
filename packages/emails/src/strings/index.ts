// The fixed text of the emails, one file per language. Personalized text (why_it_matters,
// checks, radius_note) already arrives in the owner's language.
//
// The translations were drafted without a native speaker. A fluent reader has to review each
// one before launch. Keep them in step with the app's words in apps/web/src/i18n.
import { en } from "./en";
import { es } from "./es";
import { ko } from "./ko";
import type { Strings } from "./types";
import { vi } from "./vi";
import { zhHans } from "./zh-Hans";
import { zhHant } from "./zh-Hant";

export const STRINGS = { en, vi, es, ko, "zh-Hans": zhHans, "zh-Hant": zhHant } satisfies Record<string, Strings>;
export type Locale = keyof typeof STRINGS;
export const LOCALES = Object.keys(STRINGS) as Locale[];

/** Picks the email language for a BCP-47 tag: "es-MX" is es, "zh-TW" is zh-Hant. Others get English. */
export function matchLocale(tag: string): Locale {
  let language: string;
  let script: string | undefined;
  try {
    // maximize() fills in the script a region normally uses: TW, HK and MO are Traditional.
    ({ language, script } = new Intl.Locale(tag.trim().replaceAll("_", "-")).maximize());
  } catch {
    return "en";
  }
  if (language === "zh") return script === "Hant" ? "zh-Hant" : "zh-Hans";
  return LOCALES.find((l) => l === language) ?? "en";
}
