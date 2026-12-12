// Checks on what Claude wrote, done in code (brief 5.2): the note must be about
// this owner, must not use banned phrases, and may only keep a rule section
// number that really is in the source it cites.
import type { BusinessProfile } from "@curbside/shared";
import { ownerQuotes, type Output } from "./prompt.js";

const BANNED =
  /(?<![\p{L}\p{N}])(?:shakedowns?|scam(?:s|mers?|ming)?|extortion(?:ate|ists?)?|serial[\s-]+plaintiffs?|you(?:\s+a|')re\s+in\s+violation|you(?:\s+wi|')ll\s+be\s+sued)(?![\p{L}\p{N}])/giu;

/** Reasons to reject the text, written for Claude to act on. Empty = fine. */
export function findProblems(out: Output, profile: BusinessProfile): string[] {
  const problems: string[] = [];
  const all = [out.why_it_matters, ...out.checks.map((c) => c.text)].join("\n").replace(/’/g, "'");
  const banned = [...new Set(all.match(BANNED)?.map((m) => m.toLowerCase()))];
  if (banned.length) problems.push(`These phrases are not allowed: ${banned.map((b) => `"${b}"`).join(", ")}.`);
  if (/https?:\/\/|www\./i.test(all)) problems.push("It contains a web address. Cite sources by number only.");
  if (!mentionsProfile(out.why_it_matters, profile)) {
    problems.push(
      "why_it_matters does not name a specific fact from the profile. Use the business name, city, kind of business, " +
        "a number such as parking spaces or seats, or the owner's own words, spelled as in the profile.",
    );
  }
  return problems;
}

/** True if every section number in `ref` appears in `text` as a whole number ("502.6" is not in "502.61"). */
export function ruleRefInText(ref: string, text: string): boolean {
  let numbers: string[] = ref.match(/(?:\d+[A-Z]-)?\d+(?:\.\d+)*(?:\([a-z0-9]+\))*/gi) ?? [];
  // "2010 ADA Standards 502.6": the year is part of the name, not a section.
  const sections = numbers.filter((n) => !/^(?:19|20)\d\d$/.test(n));
  if (sections.length) numbers = sections;
  return (
    numbers.length > 0 &&
    numbers.every((n) => new RegExp(`(?<![\\w.-])${n.replace(/[.()]/g, "\\$&")}(?!\\w|\\.\\d)`, "i").test(text))
  );
}

// --- Does the text mention this owner? ---

const CJK = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]+/gu;
const hasCjk = (s: string) => s.search(CJK) >= 0;

/** Lowercase without accents, so "pho hoa" typed quickly matches "Phở Hòa". */
const fold = (s: string) =>
  s.normalize("NFKD").replace(/\p{Script=Latin}\p{M}+/gu, (m) => m[0]!).normalize("NFC").toLowerCase().replace(/đ/g, "d");
const tokens = (s: string) => fold(s).replace(CJK, " $& ").match(/\d+(?:[.,]\d+)*|\p{L}+/gu) ?? [];
const words = (list: string) => new Set(tokens(list));

// Words that say nothing about a particular business. Folded like everything else.
const COMMON = words(`
  a about after all also and any are around back been business but can customer customers day for from get got had has have here how
  into its just like lot lots make many maybe more most much not now one our out over owner people place some than that the their
  them then there these they thing things this too two very was well were what when where which who will with year years you your
  al algo aqui asi cliente clientes como con cual cuando de del desde donde el ella en entre era es esa ese esta estan estamos este
  gente hace hay la las lo los mas mi mucho muy negocio no nos nosotros nuestra nuestro o para pero por que se ser si sin sobre son
  su sus tambien tenemos tengo tiene todo un una uno unos y ya años año
  ai anh ban bi biet boi cac cai can chi cho chung co con cua cung da dang day de den deu di do doi duoc duoi em gi hang het hon
  khach khi khoang khong la lam len luc mai minh moi mot nam nay neu ngay nguoi nhieu nhu nhung o phai qua quy ra rat roi sau se
  tai tat the theo thi toi trong truoc tu va van vao ve vi voi`);
const COMMON_CJK = new Set(
  `我们 我們 你们 你們 他们 他們 您的 我的 你的 这个 這個 那个 那個 这里 這裡 那里 那裡 一个 一個 一些 没有 沒有 可以 可能 因为 因為 所以
   但是 如果 就是 还有 還有 现在 現在 已经 已經 大概 大约 大約 很多 客人 顾客 顧客 客户 客戶 生意 时候 時候
   저희 우리 제가 가게 여기 거기 그리고 그래서 하지만 정도 고객 손님 사람 사업 많이 아주 지금 그냥 모두 조금 약간 대략`.split(/\s+/),
);
const KOREAN_ENDING =
  /(?:으로|에서|에게|까지|부터|처럼|이랑|하고|이에요|예요|이고|입니다|은|는|이|가|을|를|에|의|도|로|와|과|만|랑)$/;
const KOREAN_VERB = /^(?:있|없|했|하고|하는|해요|합니|됩니|입니)/;

/** Distinctive words of an owner's phrase, per script. Vietnamese words are mostly two syllables, so those go in pairs. */
function quoteTerms(quote: string, language: string): string[] {
  const out: string[] = [];
  const all = tokens(quote);
  const vietnamese = language.toLowerCase().startsWith("vi");
  // COMMON covers English and Spanish well; for other languages only longer words count.
  const minLength = /^(?:en|es)\b/i.test(language) ? 3 : 5;
  all.forEach((t, i) => {
    if (/^\d/.test(t)) return; // numbers come from the profile's own number fields
    if (/\p{Script=Hangul}/u.test(t)) {
      const stem = t.replace(KOREAN_ENDING, "");
      if (stem.length >= 2 && !COMMON_CJK.has(stem) && !KOREAN_VERB.test(stem)) out.push(stem);
    } else if (hasCjk(t)) {
      for (const { segment } of new Intl.Segmenter(language, { granularity: "word" }).segment(t)) {
        const meaningful = /[\p{Script=Han}\p{Script=Katakana}]/u.test(segment);
        if (segment.length >= 2 && meaningful && !COMMON_CJK.has(segment)) out.push(segment);
      }
    } else if (vietnamese) {
      const next = all[i + 1];
      if (next && /^\p{Script=Latin}+$/u.test(next) && !COMMON.has(t) && !COMMON.has(next)) out.push(`${t} ${next}`);
    } else if (t.length >= minLength && !COMMON.has(t)) {
      out.push(t);
    }
  });
  return out;
}

export function mentionsProfile(text: string, p: BusinessProfile): boolean {
  const spaced = ` ${tokens(text).join(" ")} `;
  const squashed = fold(text).replace(/\s+/g, "");
  // Latin terms match whole words; Korean and Chinese glue endings on or have no spaces, so those match anywhere.
  const mentions = (term: string) => {
    if (hasCjk(term)) return squashed.includes(fold(term).replace(/\s+/g, ""));
    const t = tokens(term);
    return t.join("").length >= 2 && !t.every((w) => COMMON.has(w)) && spaced.includes(` ${t.join(" ")} `);
  };

  const numbers = [
    p.facility.customer_parking?.spaces,
    p.facility.seating?.indoor_seats,
    p.facility.lodging_rooms,
    p.employees,
    p.years_open,
  ].filter((n) => n != null && n > 1); // "1" is in too many sentences to prove anything

  return (
    [p.name, p.city, p.business_type_detail].some((t) => t && t.trim().length >= 2 && mentions(t)) ||
    numbers.some((n) => spaced.includes(` ${n} `)) ||
    Object.values(ownerQuotes(p)).some((q) => quoteTerms(q, p.owner_language).some(mentions))
  );
}
