// Checks on what Claude wrote, done in code (brief 5.2): the note must be about
// this owner in the owner's language, must not use banned phrases, and may only
// have numbers that really are in the profile, the record or the source it cites.
// Code can't judge whether a check without numbers follows from its source.
import type { BusinessProfile } from "@curbside/shared";
import type { Source } from "../lib/sources.js";
import type { ApplicabilityRequest } from "../matching/applicability.js";
import { amounts, COUNTS, digits, isKnown } from "./numbers.js";
import { bannedPhrases, clean, unknownFeatures, wrongLanguage } from "./phrases.js";
import { ownerQuotes, profileText, recordText, type Output } from "./prompt.js";

// Roomy: three short sentences are about 300 characters.
const MAX_WHY = 700;
const MAX_CHECK = 450;

const WEB_ADDRESS = /https?:\/\/|www\.|(?<![\w@])[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|gov|io|co|us|info|biz|app)(?![\w-])/gi;
const PHONE = /(?<!\d)\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}(?!\d)/g;
/** Section numbers: "§ 502", "Section 502.6", "11B-502", "28 CFR 36.302", "502.6". Not prices. */
const SECTION =
  /(?:§+|(?<!\p{L})(?:sections?|sec\.|secci[oó]n|mục|(?:civil|building|penal) code))\s*\d{2,}(?:\.\d+)*|\d+[A-Z]-\d+(?:\.\d+)*|\d+ (?:CFR|U\.?S\.?C\.?) (?:§+ ?)?\d+(?:\.\d+)*|第\s*\d{2,}(?:\.\d+)*\s*[条條]|(?<![\d.$,-])\d{3,4}\.\d{1,2}(?:\.\d+)*(?!\d)/giu;

/** Reasons to reject the text, written for Claude to act on. Empty = fine. `sources` are in prompt order. */
export function findProblems(out: Output, req: ApplicabilityRequest, sources: Source[]): string[] {
  const { profile } = req;
  const owner = profileText(profile);
  const facts = `${owner}\n${recordText(req)}`;
  const sourceText = (s?: Source) => (s ? `${s.title}\n${s.publisher}\n${s.content ?? ""}` : "");
  const everything = [facts, ...sources.map(sourceText)].join("\n");
  const texts = [out.why_it_matters, ...out.checks.map((c) => c.text)];
  const all = clean([...texts, ...out.checks.map((c) => c.rule_ref ?? "")].join("\n"));
  const problems: string[] = [];
  const list = (found: string[]) => [...new Set(found)].map((f) => `"${f}"`).join(", ");

  const banned = bannedPhrases(all);
  if (banned.length) problems.push(`These phrases are not allowed: ${list(banned)}.`);
  // Naming a publisher ("ADA.gov") or the owner's own name is fine; links and made-up sites are not.
  const known = everything.toLowerCase();
  if (all.match(WEB_ADDRESS)?.some((m) => /^(?:http|www)/i.test(m) || !known.includes(m.toLowerCase()))) {
    problems.push("It contains a web address. Cite sources by number only.");
  }
  const phones = all.match(PHONE)?.filter((m) => !everything.includes(m)) ?? [];
  if (phones.length) problems.push(`These phone numbers are in no source: ${list(phones)}. Leave them out.`);
  if (texts[0]!.length > MAX_WHY) problems.push("why_it_matters is too long. Write 1 to 3 short sentences.");
  if (texts.slice(1).some((t) => t.length > MAX_CHECK)) problems.push("A check is too long. Write 1 or 2 short sentences.");
  if ([...texts, texts.join("\n")].some((t) => wrongLanguage(t, profile.owner_language))) {
    problems.push(`Write all of it in the language "${profile.owner_language}", except names and source titles.`);
  }
  const features = [...new Set(texts.flatMap((t) => unknownFeatures(t, profile, Object.values(profile.source_quotes).join("\n"))))];
  if (features.length) {
    problems.push(`The profile doesn't say the owner has ${features.join(" or ")}. Write "If you have ..." instead of "your ...".`);
  }

  const whyMade = unsupported(texts[0]!, everything, facts);
  if (whyMade.length) problems.push(`why_it_matters has numbers that are not in the profile, record or sources: ${list(whyMade)}.`);
  for (const [i, c] of out.checks.entries()) {
    const source = sources[c.source_index - 1];
    if (!source?.content) {
      // Lawsuits' own sources never have text: only rule pages do, all of them official.
      problems.push(`Check ${i + 1} cites source [${c.source_index}], which has no rule text. Cite a source that does.`);
      continue;
    }
    const own = `${owner}\n${sourceText(source)}`;
    const made = unsupported(c.text, own, own);
    if (made.length) {
      problems.push(
        `Check ${i + 1} has numbers that are not in source [${c.source_index}]: ${list(made)}. ` +
          "Cite the source that has them, copied exactly, or leave them out.",
      );
    }
  }
  if (!mentionsProfile(out.why_it_matters, profile)) {
    problems.push(
      "why_it_matters does not name a specific fact from the profile. Use the business name, city, kind of business, " +
        "a number such as parking spaces or seats, or the owner's own words, spelled as in the profile.",
    );
  }
  return problems;
}

/**
 * Measurements, amounts and section numbers in `text` that `support` doesn't have. Counts (spaces,
 * seats) may also be a bare number in `bare`, because rule tables give those without the noun.
 */
function unsupported(text: string, support: string, bare: string): string[] {
  const known = amounts(support);
  const numbers = new Set(digits(bare).match(/\d+/g));
  return [
    ...amounts(clean(text))
      .filter((a) => !isKnown(a, known))
      .filter((a) => !(COUNTS.has(a.kind) && (a.value <= 1 || numbers.has(String(a.value)))) && !(a.kind === "percent" && a.value === 100))
      .map((a) => a.raw),
    ...(clean(text).match(SECTION) ?? []).filter((ref) => !ruleRefInText(ref, support)),
  ];
}

/** True if every section number in `ref` appears in `text` as a whole number ("502.6" is not in "502.61"). */
export function ruleRefInText(ref: string, text: string): boolean {
  // California's code often reuses the ADA number, so the number alone doesn't prove it.
  const california = /california|\bCBC\b|title 24|\b11B-/i;
  if (ref.length > 120 || (california.test(ref) && !california.test(text))) return false;
  let numbers: string[] = ref.match(/(?:\d+[A-Z]-)?\d+(?:\.\d+)*(?:\([a-z0-9]+\))*/gi) ?? [];
  // "2010 ADA Standards 502.6": the year is part of the name, not a section.
  const sections = numbers.filter((n) => !/^(?:19|20)\d\d$/.test(n));
  if (sections.length) numbers = sections;
  return (
    numbers.length > 0 &&
    numbers.every((n) => {
      const number = `(?<![\\w.-])${n.replace(/[.()]/g, "\\$&")}(?!\\w|\\.\\d)`;
      // A short number is on every page ("24 inches"), so it must be labeled: "Title 24", "§ 51", "28 CFR".
      const labeled = `(?:§|section|title|code|act)\\s*${number}|${number}\\s*(?:CFR|U\\.?S\\.?C)`;
      return new RegExp(/^\d{1,2}$/.test(n) ? labeled : number, "i").test(text);
    })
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
