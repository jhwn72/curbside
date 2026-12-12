// Word lists for the six languages Curbside writes in: phrases that must never
// appear, which language a text is in, and "your pool" style claims.
import { ISSUE_FEATURE_MAP, type BusinessProfile, type IssueCategory } from "@curbside/shared";

/** One form for matching: composed accents, plain quotes, no invisible characters. */
export const clean = (s: string) => s.normalize("NFC").replace(/\p{Cf}/gu, "").replace(/[’‘]/g, "'");

// Every list is checked whatever language the text is in. Each has look-alikes that
// must pass (see the tests): "scampi", "estafeta", "사기 전에" (before buying).
const start = String.raw`(?<![\p{L}\p{N}])`;
const end = String.raw`(?![\p{L}\p{N}])`;
const en = [
  "shakedowns?", "scam(?:s|mers?|ming|med)?", "extort(?:s|ed|ing|ion(?:ate|ists?)?)?", String.raw`serial[\s-]+plaintiffs?`,
  String.raw`(?:you(?:\s+a|')re|your(?:\s+[\w-]+){1,3}\s+(?:is|are))(?:\s+(?:not|now|already|currently|probably|likely))?\s+(?:in\s+violation|violating|breaking\s+the\s+law)`,
  String.raw`you(?:\s+wi|')ll\s+(?:be|get)\s+sued`, String.raw`you(?:\s+a|')re\s+going\s+to\s+(?:be|get)\s+sued`,
];
const es = [
  "estaf(?:as?|ador(?:es|as?)?)", "extorsi[oó]n(?:es|ar|adores)?", String.raw`demandantes?\s+(?:en\s+serie|seriales?)`,
  String.raw`(?:est[aá]s?|se\s+encuentra)\s+(?:en\s+violaci[oó]n|violando|infringiendo|incumpliendo)`,
  String.raw`(?:te|lo|la|le)\s+(?:van\s+a\s+demandar|demandar[aá]n)`, String.raw`(?:ser[aá]s?|vas?\s+a\s+ser)\s+demandad[oa]s?`,
];
const vi = [
  "lừa đảo", "tống tiền", "nguyên đơn (?:chuyên nghiệp|hàng loạt)", "(?:chuyên|người) kiện (?:dạo|hàng loạt)",
  "(?:bạn|quý vị|anh|chị)(?: hiện)?(?: đang| đã)? vi phạm", "(?:bạn|quý vị|anh|chị)(?: chắc chắn)? (?:sẽ|sắp) bị kiện",
];
// Korean and Chinese don't separate words, so these match anywhere.
const ko = [
  String.raw`사기(?:꾼|극|행위|행각|\s?소송|를\s?[치당]|입니다|이에요|예요)`, "갈취|공갈",
  String.raw`(?:상습|연쇄|전문)(?:적인)?\s?(?:원고|소송꾼|고소인)|소송꾼`,
  String.raw`(?:귀하|귀사|고객님|사장님|당신)(?:(?!근처|인근|주변|이웃|다른)[^.\n]){0,20}위반(?:하고\s?있|하셨|했|입니다|이에요|\s?중|\s?상태)`,
  String.raw`위반하고\s?(?:계십니다|계세요|있습니다|있어요)|위반하셨(?:습니다|어요)`,
  String.raw`(?:고소|소송|제소)(?:를|을)?\s?(?:당하게\s?될|당[할하실]{1,2}\s?[것겁거])`,
];
const zh = [
  "骗局|騙局|诈骗|詐騙|敲诈|敲詐|讹诈|訛詐|勒索", "(?:职业|職業|专业|專業|连环|連環|惯性|慣性|惯常|慣常)(?:原告|诉讼人|訴訟人)|讼棍|訟棍",
  "(?:您|你|贵店|貴店)(?:们|們)?(?:的(?:(?!附近|旁边|旁邊)[^,，。]){1,6}?)?(?:已经|已經|已|正在|目前|现在|現在)*(?:违反|違反|违法|違法|违规|違規)",
  "(?:您|你|贵店|貴店)(?:(?!可能|附近)[^,，。]){0,6}?[将將会會必]被(?:起诉|起訴|控告|告(?![知诉訴]))",
];
const BANNED = new RegExp(`${start}(?:${[...en, ...es, ...vi].join("|")})${end}|${[...ko, ...zh].join("|")}`, "giu");

export const bannedPhrases = (text: string): string[] => [
  ...new Set(clean(text).match(BANNED)?.map((m) => m.toLowerCase().replace(/\s+/g, " "))),
];

// --- Language ---

const ENGLISH = /(?<![\p{L}'])(?:the|your|you|of|is|are|with|for|if|this|that|to|and|at)(?!\p{L})/giu;
const SPANISH = /(?<![\p{L}'])(?:el|los|las|del|que|su|sus|con|para|una|por|y|si|de|la|en|mida|revise)(?!\p{L})/giu;
const VIETNAMESE = /[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/iu;
// Common characters that only one of the two scripts uses.
const SIMPLIFIED = /[们这说请检门车场开关对时间问题应该业务东单双发现买卖]/gu;
const TRADITIONAL = /[們這說請檢門車場開關對時間問題應該業務東單雙發現買賣]/gu;

/** en, es, vi, ko, zh-Hans or zh-Hant ("zh" if either fits), or undefined when the text is too short to tell. */
export function detectLanguage(text: string): string | undefined {
  // Quoted words (the owner's phrase, what a suit said) may be in another language.
  const t = clean(text).replace(/"[^"]*"|“[^”]*”|「[^」]*」|《[^》]*》/g, " ");
  const count = (re: RegExp) => t.match(re)?.length ?? 0;
  const latin = count(/\p{Script=Latin}/gu);
  const hangul = count(/\p{Script=Hangul}/gu);
  const han = count(/\p{Script=Han}/gu);
  // One Korean or Chinese character carries about as much as 3 Latin letters.
  if (Math.max(hangul, han) * 3 > latin) {
    if (hangul >= han) return "ko";
    const [hans, hant] = [count(SIMPLIFIED), count(TRADITIONAL)];
    return Math.abs(hans - hant) < 2 ? "zh" : hans > hant ? "zh-Hans" : "zh-Hant";
  }
  const words = t.match(/\p{Script=Latin}+/gu) ?? [];
  if (words.filter((w) => VIETNAMESE.test(w)).length > words.length * 0.3) return "vi";
  const [english, spanish] = [count(ENGLISH), count(SPANISH)];
  if (Math.max(english, spanish) < 2 || english === spanish) return undefined;
  return english > spanish ? "en" : "es";
}

export function wrongLanguage(text: string, wanted: string): boolean {
  const found = detectLanguage(text);
  if (!found || !/^(?:en|es|vi|ko|zh)\b/.test(wanted)) return false;
  return found === "zh" || wanted === "zh" ? !(found.startsWith("zh") && wanted.startsWith("zh")) : found !== wanted;
}

// --- "your pool" when the profile doesn't have one ---

const FEATURES: [IssueCategory, name: string, words: string][] = [
  ["parking", "a parking lot", "parking lot|estacionamiento|aparcamiento|bãi (?:đậu|đỗ) xe|주차장|停车场|停車場"],
  ["restroom", "a customer restroom", "restroom|bathroom|baño|nhà vệ sinh|화장실|洗手间|洗手間|厕所|廁所"],
  ["pool_spa", "a pool", "pool|hot tub|piscina|hồ bơi|bể bơi|수영장|泳池"],
  ["fitting_room", "fitting rooms", "fitting rooms?|dressing rooms?|probador(?:es)?|phòng thử đồ|탈의실|피팅룸|试衣间|試衣間"],
  ["website", "a website", "website|sitio web|página web|trang web|웹사이트|홈페이지|网站|網站"],
];
const CONDITIONAL = /(?<!\p{L})(?:if|whether|si|nếu)(?!\p{L})|있다면|있으면|있는 경우|있으시면|(?:이|라|다)면|如果|若|是否|假如/iu;

/** Features the text says the owner has but the profile doesn't. One the owner mentioned in `quotes` is fine. */
export function unknownFeatures(text: string, p: BusinessProfile, quotes: string): string[] {
  const t = clean(text);
  return FEATURES.filter(([issue, , words]) => {
    if (ISSUE_FEATURE_MAP[issue]?.has(p) || new RegExp(words, "iu").test(quotes)) return false;
    const claim = new RegExp(
      [
        `${start}(?<!no )(?:your|you have an?|sus?|tus?|tiene|tienes)(?: (?!no )[\\p{L}-]+){0,2} (?:${words})${end}`,
        `(?:${words})(?: \\p{L}+){0,2} của (?:bạn|quý vị|anh|chị|tiệm)`,
        `(?:고객님|사장님|귀하)(?:의)?(?: 가게| 매장)?(?:의)? ?(?:${words})`,
        `[您你](?:店里|店裡)?(?:的|有)(?:顾客|顧客|客人)?(?:${words})`,
      ].join("|"),
      "iu",
    );
    return t.split(/[.!?。！？\n]+/).some((s) => claim.test(s) && !CONDITIONAL.test(s));
  }).map(([, name]) => name);
}
