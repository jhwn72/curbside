// Measurements, amounts and counts in a text, so check.ts can tell whether the
// cited source or the profile really has them. Lengths are compared in inches,
// so "3 feet" and "91 cm" both match a source that says 36 inches.

type Kind = "length" | "distance" | "weight" | "percent" | "degrees" | "money" | "slope" | "spaces" | "seats" | "rooms" | "employees";
export type Amount = { kind: Kind; value: number; raw: string };

export const COUNTS: ReadonlySet<Kind> = new Set(["spaces", "seats", "rooms", "employees"]);

// [kind, size of one unit, unit words that need a word end, units that don't (signs, Korean, Chinese)]
const UNITS: [Kind, number, string, string][] = [
  ["length", 1, "inch(?:es)?|pulgadas?", '[″"]|인치|英寸|英吋|吋'],
  ["length", 12, "feet|foot|ft", "′|피트|英尺|呎"],
  ["length", 1 / 25.4, "mm|milímetros?", "밀리미터|毫米"],
  ["length", 1 / 2.54, "cm|centímetros?|xăng-?ti-?mét", "센티미터|센티|厘米|公分"],
  ["length", 39.37, "meters?|metros?|mét", "미터|公尺|米(?![粉饭飯线線])"],
  ["distance", 1, "miles?|millas?|dặm", "마일|英里"],
  ["distance", 0.6214, "km|kilometers?|kilómetros?", "킬로미터|公里"],
  ["weight", 1, "pounds?|lbs?|lbf|libras?", "파운드|磅"],
  ["percent", 1, "percent|por ciento|phần trăm", "%|퍼센트"],
  ["degrees", 1, "degrees?|grados?", "°"],
  ["money", 1, "dollars?|dólares|đô la|đô", "달러|美元|美金"],
  ["spaces", 1, "(?:customer )?(?:parking )?(?:spaces?|spots?|stalls?)|(?:espacios?|lugares|cajones)|chỗ (?:đậu|đỗ) xe", "(?:개의? ?|대의? ?)?주차 ?(?:공간|면)|[个個]?(?:停车位|停車位|车位|車位)"],
  ["seats", 1, "(?:indoor )?seats?|asientos?|chỗ ngồi|ghế", "석|[개]?의? ?좌석|[个個]?座位"],
  ["rooms", 1, "(?:guest ?)?rooms?|habitaciones|phòng (?:khách sạn|nghỉ)", "[개]?의? ?객실|[间間]客房"],
  ["employees", 1, "employees?|workers?|empleados?|nhân viên", "명의? ?직원|[名位个個](?:员工|員工)"],
];
const FRACTIONS: Record<string, string> = { "½": "1/2", "¼": "1/4", "¾": "3/4", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8" };
const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

const NUM = String.raw`(?:\d+[\s-]+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)*)`;
const RANGE = String.raw`(?:(${NUM})\s*(?:-|–|—|to|and|or|y|o|a|đến|và|hoặc|~|至|到|和)\s*)?(${NUM})`;
const BEFORE = String.raw`(?<![\d.,/:])`;
const UNIT_RES = UNITS.map(
  ([kind, size, words, signs]) =>
    [kind, size, new RegExp(String.raw`${BEFORE}${RANGE}[\s-]*(?:(?:${words})(?!\p{L})|${signs})`, "giu")] as const,
);
const DOLLARS = new RegExp(String.raw`\$\s?(${NUM})(?:\s?(?:-|–|to)\s?\$?(${NUM}))?`, "gi");
const SLOPE = /(?<![\d:.])1\s?:\s?(\d+(?:\.\d+)?)(?!\s?[ap]\.?m|[\d:])/gi; // 1:12, but not 1:30 pm

/** Digits for "½", "１２" and "five". */
export const digits = (s: string) =>
  s
    .replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10))
    .replace(/[½¼¾⅛⅜⅝⅞]/g, (c) => ` ${FRACTIONS[c]}`)
    .replace(/⁄/g, "/")
    .replace(/(?<![\p{L}-])(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?![\p{L}])/giu, (w) =>
      String(WORDS.indexOf(w.toLowerCase()) + 1),
    );

function toNumber(s: string): number {
  return s.trim().split(/[\s-]+/).reduce((sum, part) => {
    const [a, b] = part.split("/");
    const n = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(a!) ? a!.replace(/,/g, "") : a!.replace(",", ".");
    return sum + Number(n) / Number(b ?? 1);
  }, 0);
}

/** `Room 12"`: the mark closes a quotation, it isn't inches. */
const closesQuote = (text: string, m: RegExpMatchArray) =>
  m[0].endsWith('"') && /(?:^|[\s(])"[^"]*$/.test(text.slice(0, m.index! + m[0].length - 1));

export function amounts(text: string): Amount[] {
  const t = digits(text);
  const out: Amount[] = [];
  const add = (kind: Kind, size: number, raw: string, nums: (string | undefined)[]) => {
    for (const n of nums) if (n) out.push({ kind, value: toNumber(n) * size, raw: raw.trim() });
  };
  for (const [kind, size, re] of UNIT_RES) {
    for (const m of t.matchAll(re)) if (!closesQuote(t, m)) add(kind, size, m[0], [m[1], m[2]]);
  }
  for (const m of t.matchAll(DOLLARS)) add("money", 1, m[0], [m[1], m[2]]);
  for (const m of t.matchAll(SLOPE)) add("slope", 1, m[0], [m[1]]);
  return out.filter((a) => Number.isFinite(a.value));
}

/** Is `a` among `known`? Lengths allow for rounding after a conversion, miles for "about 1 mile". */
export function isKnown(a: Amount, known: Amount[]): boolean {
  const slack = a.kind === "length" ? a.value * 0.015 : a.kind === "distance" ? 0.5 : 1e-6;
  return known.some((k) => k.kind === a.kind && Math.abs(k.value - a.value) <= slack);
}
