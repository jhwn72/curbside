import assert from "node:assert/strict";
import { test } from "node:test";
import { BUSINESS_TYPES, ISSUE_CATEGORIES, NOT_LEGAL_ADVICE, type LawsuitRecord } from "@curbside/shared";
import type * as PublicEntry from "../index.js";
import { findProblems, placeholderInput, renderAlertEmail, type AlertEmailInput, type RenderOptions } from "./index";
import { color } from "./layout";
import { LOCALES, matchLocale, STRINGS } from "./strings";

// Fails the typecheck if index.d.ts stops matching the real code.
({ findProblems, placeholderInput, renderAlertEmail }) satisfies typeof PublicEntry;

const KINDS = ["first", "instant", "weekly"] as const;
const inLanguage = (kind: AlertEmailInput["kind"], owner_language: string) => {
  const input = placeholderInput(kind);
  input.profile.owner_language = owner_language;
  return input;
};
/** An email about suits only, each the placeholder record with some fields changed. */
const withSuits = (owner_language: string, ...changes: Partial<LawsuitRecord>[]) => {
  const input = inLanguage("instant", owner_language);
  const [suit] = input.items;
  input.items = changes.map((change) => ({ ...suit, record: { ...suit.record, ...change } }) as typeof suit);
  return input;
};
const flat = (s: string) => s.replace(/\s+/g, " ");
const subject = async (input: AlertEmailInput) => (await renderAlertEmail(input)).subject;

// Words left once the parts that stay in the original are gone: records, links and proper names.
const ENGLISH = /\b(the|your?|was|were|about|from|for|and|with|this|what|source|suit|rule|alerts?|miles|unsubscribe)\b/i;
const translated = (s: string) =>
  s.replace(/\[[^\]]*\]|https?:\S+/g, "").replaceAll("Certified Access Specialist (CASp)", "");

for (const locale of LOCALES) {
  for (const kind of KINDS) {
    test(`${kind} in ${locale}: HTML and plain text both carry the required parts`, async () => {
      const input = inLanguage(kind, locale);
      assert.deepEqual(findProblems(input), []);
      const email = await renderAlertEmail(input);
      const t = STRINGS[locale];
      assert.match(email.html, new RegExp(`<html[^>]* lang="${locale}"`));
      const required = [
        t.notLegalAdvice, "Certified Access Specialist (CASp)", t.appliesToYou, t.whatToCheck, t.unsubscribe, t.deleteData,
        input.unsubscribe_url, input.delete_url, input.items[0].record.sources[0].url,
        input.items[0].applicability.why_it_matters, input.items[0].applicability.checks[0].text,
      ];
      for (const part of required) {
        assert.ok(flat(email.html).includes(part), `HTML is missing ${part}`);
        assert.ok(flat(email.text).includes(part), `text is missing ${part}`);
      }
      if (locale !== "en") assert.doesNotMatch(translated(`${email.subject} ${email.text}`), ENGLISH);
    });
  }

  test(`${locale}: every business type, issue, outcome and empty email is in that language`, async () => {
    const statuses = ["settled", "dismissed", "judgment", "pending"] as const;
    const inputs = [
      ...BUSINESS_TYPES.map((business_type) => withSuits(locale, { business_type })),
      ...ISSUE_CATEGORIES.map((issue) => withSuits(locale, { issues: [issue] })),
      ...statuses.map((status) => withSuits(locale, { outcome: { status, source_index: 0 } })),
      ...KINDS.map((kind) => ({ ...inLanguage(kind, locale), items: [] })),
    ];
    for (const input of inputs) {
      const email = await renderAlertEmail(input);
      const all = `${email.subject} ${email.text}`;
      assert.doesNotMatch(all, /undefined|null|NaN|\[object/);
      if (locale !== "en") assert.doesNotMatch(translated(all), ENGLISH);
    }
  });

  test(`${locale}: distance and filing date are written out`, async () => {
    const input = withSuits(locale, { location_precision: "address", lat: 33.8, lng: -118, filed_date: "2026-11-03" });
    Object.assign(input.profile, { lat: 33.81, lng: -118 });
    const { text } = await renderAlertEmail(input);
    assert.match(text, /\b0\.7/);
    assert.match(text, /2026/);
    assert.doesNotMatch(text, /2026-11-03/);
  });
}

test("the English legal line is the shared one, word for word", () => assert.equal(STRINGS.en.notLegalAdvice, NOT_LEGAL_ADVICE));

test("regional tags pick the nearest language, and anything else is English", () => {
  const expected = {
    "es-MX": "es", "es-419": "es", es_US: "es", "vi-VN": "vi", "ko-KR": "ko", "en-GB": "en", VI: "vi",
    zh: "zh-Hans", "zh-CN": "zh-Hans", "zh-SG": "zh-Hans", "zh-Hans-HK": "zh-Hans",
    "zh-TW": "zh-Hant", "zh-HK": "zh-Hant", "zh-Hant": "zh-Hant", "zh-Hant-US": "zh-Hant",
    "fr-FR": "en", tl: "en", "": "en", "not a tag": "en",
  };
  for (const [tag, locale] of Object.entries(expected)) assert.equal(matchLocale(tag), locale, tag);
});

test("an unsupported language gets the whole email in English", async () => {
  const [fallback, english] = await Promise.all(["fr-FR", "en"].map((l) => renderAlertEmail(inLanguage("weekly", l))));
  assert.deepEqual(fallback, english);
});

test("subjects count suits and name a city only when they share it", async () => {
  const here = { business_type: "restaurant", city: "[city A]", issues: ["parking", "restroom"] } as const;
  const there = { ...here, city: "[city B]" };
  const set = (r: typeof here | typeof there) => ({ ...r, issues: [...r.issues] });
  const expected = {
    en: ["A restaurant in [city A] was sued over parking and restrooms", "2 restaurants in [city A] were sued over parking and restrooms", "2 restaurants in Orange County were sued over parking and restrooms"],
    es: ["Demandaron a un restaurante en [city A] por accesibilidad (estacionamiento y baños)", "Demandaron a 2 restaurantes en [city A] por accesibilidad (estacionamiento y baños)", "Demandaron a 2 restaurantes en el Condado de Orange por accesibilidad (estacionamiento y baños)"],
    vi: ["Một nhà hàng ở [city A] bị kiện liên quan đến chỗ đậu xe và nhà vệ sinh", "2 nhà hàng ở [city A] bị kiện liên quan đến chỗ đậu xe và nhà vệ sinh", "2 nhà hàng ở Quận Cam bị kiện liên quan đến chỗ đậu xe và nhà vệ sinh"],
    ko: ["[city A]의 식당 1곳에 대해 주차장 및 화장실 문제로 소송이 제기됐어요", "[city A]의 식당 2곳에 대해 주차장 및 화장실 문제로 소송이 제기됐어요", "오렌지카운티의 식당 2곳에 대해 주차장 및 화장실 문제로 소송이 제기됐어요"],
    "zh-Hans": ["[city A] 一家餐厅因停车位和洗手间问题被起诉", "[city A] 有 2 家餐厅因停车位和洗手间问题被起诉", "橙县有 2 家餐厅因停车位和洗手间问题被起诉"],
    "zh-Hant": ["[city A] 一家餐廳因停車位和洗手間問題被提告", "[city A] 有 2 家餐廳因停車位和洗手間問題被提告", "橙縣有 2 家餐廳因停車位和洗手間問題被提告"],
  };
  for (const locale of LOCALES) {
    assert.equal(await subject(withSuits(locale, set(here))), expected[locale][0]);
    assert.equal(await subject(withSuits(locale, set(here), set(here))), expected[locale][1]);
    assert.equal(await subject(withSuits(locale, set(here), set(there))), expected[locale][2]);
  }
});

test("rule updates are counted in the singular and plural", async () => {
  assert.match(await subject(inLanguage("instant", "en")), /plus 1 rule update$/);
  assert.match(await subject(inLanguage("weekly", "en")), /plus 2 rule updates$/);
  assert.match(await subject(inLanguage("instant", "es")), /1 novedad sobre reglas$/);
  assert.match(await subject(inLanguage("weekly", "es")), /2 novedades sobre reglas$/);
});

test("a date the source gives only as a month doesn't gain a made-up day", async () => {
  const { text } = await renderAlertEmail(withSuits("en", { filed_date: "2026-11" }));
  assert.match(text, /in November 2026\./);
  assert.match((await renderAlertEmail(withSuits("vi", { filed_date: "2026" }))).text, /Vào năm 2026, một/);
  assert.match((await renderAlertEmail(withSuits("vi", { filed_date: "2026-11" }))).text, /Vào tháng 11 năm 2026, một/);
});

test("proposed rules are labeled, and can't trigger an instant alert", async () => {
  const weekly = placeholderInput("weekly");
  assert.match((await renderAlertEmail(weekly)).html, /Proposed, not law yet/);
  assert.match(findProblems({ ...weekly, kind: "instant" }).join(), /proposed rules/);
});

test("links that aren't web links are rejected", () => {
  const input = placeholderInput("first");
  input.items[0].record.sources[0].url = "javascript:alert(1)";
  assert.match(findProblems(input).join(), /not a web link/);
});

test("banned phrases are caught in every language, and innocent look-alikes pass", () => {
  const problemsWith = (why_it_matters: string) => {
    const input = placeholderInput("first");
    input.items[0].applicability.why_it_matters = why_it_matters;
    return findProblems(input);
  };
  const banned = [
    "You’re in violation.", "This is a scam.", "Usted está en violación de la ley.", "Es una extorsión.", "Su negocio será demandado.",
    "Quý vị đang vi phạm luật.", "Cơ sở của quý vị đang vi phạm luật.", "Cơ sở của quý vị vi phạm luật.", "Quý vị sẽ bị kiện.", "Đây là lừa đảo.", "규정을 위반하고 있습니다.", "소송을 당하게 됩니다.", "사기꾼",
    "您违反了规定。", "您将会被起诉。", "這是詐騙。", "您的店家會被起訴。", "您的店家會被提告。", "Your business is in violation.", "Your nail salon is in violation.",
  ];
  const fine = [
    "You told us you sell scampi.", "Su menú tiene camarones scampi.", "Revise si la puerta está en buen estado.",
    "Một nhà hàng gần quý vị bị kiện về chỗ đậu xe.", "Nếu cơ sở của quý vị vi phạm, thành phố sẽ gửi thông báo.", "복사기를 사기 전에 카운터 높이를 확인해 보세요.", "您将被告知检查结果。", "附近一家餐廳因停車位問題被提告。", "If your business is in violation, the notice says what to fix.",
  ];
  for (const text of banned) assert.match(problemsWith(text).join(), /contains/, text);
  for (const text of fine) assert.deepEqual(problemsWith(text), [], text);
});

test("rule titles and summaries are checked for banned phrases too", () => {
  for (const field of ["title", "summary_plain"] as const) {
    const input = placeholderInput("weekly");
    const rule = input.items.find((i) => i.kind === "rule")!;
    Object.assign(rule.record, { [field]: "Your business is in violation." });
    assert.match(findProblems(input).join(), /contains "your business is in violation"/, field);
  }
});

test("checks can count into their own source list, shown with the record's as one numbered list", async () => {
  const source = (name: string) => ({ title: `[${name}]`, url: `https://placeholder.invalid/${name}`, publisher: "[publisher]" });
  const input = withSuits("en", { sources: [source("news"), source("docket")], outcome: { status: "settled", source_index: 1 } });
  const [{ record, applicability }] = input.items;
  applicability.checks = [{ text: "[check A]", source_index: 0 }, { text: "[check B]", source_index: 1 }, { text: "[check C]", source_index: 9 }];
  const own = { applicabilitySources: { [record.id]: [source("rule"), source("docket")] } };
  const lines = async (options?: RenderOptions) => flat((await renderAlertEmail(input, options)).text);

  const merged = await lines(own);
  assert.match(merged, /Settled \[2\] \S+docket/);
  assert.match(merged, /\[check A\] \[3\] \S+rule \[check B\] \[2\] \S+docket \[check C\] Sources 1 \[news\]/);
  assert.match(merged, /Sources 1 \[news\] \S+ \[publisher\] 2 \[docket\] \S+ \[publisher\] 3 \[rule\] \S+ \[publisher\] Curbside/);
  // Without a list for the record, a check shows no link rather than a possibly wrong one.
  for (const missing of [undefined, { applicabilitySources: {} }]) assert.match(await lines(missing), /\[check A\] \[check B\] \[check C\] Sources 1 \[news\] \S+ \[publisher\] 2 \[docket\]/);

  own.applicabilitySources[record.id][0].url = "javascript:alert(1)";
  assert.match(findProblems(input, own).join(), /not a web link/);
});

test("a distance needs an exact address", async () => {
  for (const location_precision of ["address", "street", "city"] as const) {
    const input = withSuits("en", { location_precision, lat: 33.8, lng: -118 });
    Object.assign(input.profile, { lat: 33.81, lng: -118 });
    assert.equal(/miles from you/.test((await renderAlertEmail(input)).text), location_precision === "address", location_precision);
  }
});

test("Outlook for Windows gets a fixed width, its own fonts and separators between issues", async () => {
  const { html } = await renderAlertEmail(withSuits("en", { issues: ["parking", "restroom"] }));
  for (const part of ['<!--[if mso]><table role="presentation" align="center" width="600"', "<!--[if mso]></td></tr></table><![endif]-->", "<!--[if mso]><style>", "<!--[if mso]>,<![endif]-->"])
    assert.ok(html.includes(part), part);
  assert.doesNotMatch(html, /class="mso-/);
});

test("headings go in order and every layout table is marked as one", async () => {
  for (const kind of KINDS) {
    const { html } = await renderAlertEmail(placeholderInput(kind));
    const levels = [...html.matchAll(/<h(\d)|aria-level="(\d)"/g)].map((m) => Number(m[1] ?? m[2]));
    assert.equal(levels[0], 1);
    levels.forEach((level, i) => assert.ok(!i || level <= levels[i - 1] + 1, `${kind}: ${levels}`));
    for (const [table] of html.matchAll(/<table[^>]*>/g)) assert.match(table, /role="presentation"/);
  }
});

test("a proposed rule never claims an effective date", async () => {
  const input = placeholderInput("weekly");
  const items = input.items.flatMap((i) =>
    i.kind === "rule" ? [{ ...i, record: { ...i.record, status: "proposed" as const, effective_date: "2030-01-02" } }] : [],
  );
  assert.ok(items.length);
  const { text } = await renderAlertEmail({ ...input, items });
  assert.match(text, /Planned to take effect\s+January 2, 2030/);
  assert.doesNotMatch(text, /Effective date/);
});

test("the dashboard button appears only when there is a dashboard to open", async () => {
  const dashboardUrl = "https://placeholder.invalid/dashboard";
  const input = placeholderInput("first");
  assert.ok((await renderAlertEmail(input, { dashboardUrl })).html.includes(`href="${dashboardUrl}"`));
  assert.ok(!(await renderAlertEmail(input)).html.includes(STRINGS.en.openDashboard));
});

test("amber marks only suits filed in the last 12 months", async () => {
  const filed = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
  const html = async (filed_date?: string) => (await renderAlertEmail(withSuits("en", { filed_date }))).html;
  assert.ok((await html(filed(30))).includes(color.recentTint));
  assert.ok(!(await html(filed(500))).includes(color.recentTint));
  assert.ok(!(await html()).includes(color.recentTint));
});

test("Gmail shows the whole email: 8 suits, the weekly limit, stay under its 102 KB limit", async () => {
  const sources = [1, 2, 3].map((n) => ({ title: `[${"title ".repeat(10)}]`, url: `https://placeholder.invalid/${n}${"x".repeat(110)}`, publisher: "[publisher]" }));
  const suits = Array.from({ length: 8 }, (_, i) => ({ id: `placeholder-${i}`, sources, issues: ISSUE_CATEGORIES.slice(0, 4) }));
  const input: AlertEmailInput = { ...withSuits("vi", ...suits), kind: "weekly" };
  for (const item of input.items) item.applicability.checks = [0, 1, 2].map((source_index) => ({ text: `[${"kiểm tra ".repeat(12)}]`, source_index }));
  const applicabilitySources = Object.fromEntries(suits.map((s) => [s.id, sources]));
  assert.ok(Buffer.byteLength((await renderAlertEmail(input, { dashboardUrl: "https://placeholder.invalid/dashboard", applicabilitySources })).html) < 102_000);
});
