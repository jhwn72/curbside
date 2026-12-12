// A light guess at which language the owner is writing in, from the letters they use.
// Shown subtly under the input ("Looks like Tiếng Việt"); it changes nothing that is sent.
// Returns undefined until there is enough text to say.

const VI = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/giu;
const HANGUL = /[가-힯ᄀ-ᇿ]/gu;
const HAN = /\p{Script=Han}/gu;
const KANA = /[぀-ヿ]/u;
// Characters that differ between Simplified and Traditional Chinese, common in a business description.
const SIMP = /[们这国说话时会过还经开关门问间页后发对为来车场厅号码营务业网约预卖电钱员实厕楼灯台饭馆汤]/gu;
const TRAD = /[們這國說話時會過還經開關門問間頁後發對為來車場廳號碼營務業網約預賣電錢員實廁樓燈臺飯館湯]/gu;
const ES_MARKS = /[ñ¿¡]/iu;
const ES_WORDS = /\b(el|la|los|las|que|de|del|tenemos|tengo|una|para|con|es|mi|nuestro|nuestra|negocio|tienda|estacionamiento|años)\b/giu;
const EN_WORDS = /\b(the|and|we|our|is|have|has|a|my|with|for|it|there|parking|shop|store|years)\b/giu;

const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

export function detectLanguage(text: string): string | undefined {
  const s = text.trim();
  if (s.length < 12) return undefined;
  const hangul = count(s, HANGUL);
  const han = count(s, HAN);
  if (hangul >= 4 && hangul >= han) return "ko";
  if (han >= 4) {
    if (KANA.test(s)) return "ja";
    const simp = count(s, SIMP);
    const trad = count(s, TRAD);
    return trad > simp ? "zh-Hant" : simp > trad ? "zh-Hans" : "zh";
  }
  if (count(s, VI) >= 3) return "vi";
  const es = count(s, ES_WORDS) + (ES_MARKS.test(s) ? 3 : 0);
  const en = count(s, EN_WORDS);
  if (es + en < 3) return undefined;
  return es > en ? "es" : "en";
}

/** "vi" → "Tiếng Việt": the language named in its own words. */
export function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}
