import { describe, expect, it } from "vitest";
import type { BusinessProfile, LawsuitRecord, RuleChange } from "@curbside/shared";
import { fakeClaude, testContext, textReply, toolReply } from "../../test/helpers.js";
import type { TavilyTransport } from "../lib/tavily.js";
import { findProblems, mentionsProfile, ruleRefInText } from "./check.js";
import { explainMatch, type ExplainInput } from "./index.js";

const profile = (over: Partial<BusinessProfile> = {}): BusinessProfile => ({
  id: "biz1",
  name: "Placeholder Noodle House",
  business_type: "restaurant",
  business_type_detail: "pho restaurant",
  address: "[placeholder address]",
  city: "Westminster",
  facility: { customer_parking: { has_lot: true, spaces: 12 } },
  online: { website_url: "https://owner.example.com" },
  languages: ["en"],
  owner_language: "en",
  source_quotes: { "facility.customer_parking": "we've got a small lot out back, maybe 12 spots" },
  confidence: {},
  ...over,
});

const lawsuit = (over: Partial<LawsuitRecord> = {}): LawsuitRecord => ({
  id: "rec1",
  business_name: "[placeholder business]",
  business_type: "restaurant",
  city: "Westminster",
  location_precision: "city",
  plaintiff: "[placeholder plaintiff]",
  plaintiff_firm: "[placeholder firm]",
  issues: ["parking"],
  issues_quoted: ["[placeholder issue text]"],
  laws_cited: [],
  sources: [
    { title: "[placeholder docket]", url: "https://docket.example.com/1", publisher: "docket.example.com" },
    { title: "[placeholder news]", url: "https://news.example.com/2", publisher: "news.example.com" },
  ],
  confidence: 0.9,
  first_seen: "2000-01-01",
  last_seen: "2000-01-01",
  ...over,
});

const rule: RuleChange = {
  id: "rule1",
  title: "[placeholder rule]",
  jurisdiction: "california",
  kind: "guidance",
  status: "proposed",
  summary_plain: "[placeholder summary]",
  affects_business_types: "all",
  affects_features: ["parking"],
  sources: [{ title: "[placeholder rule page]", url: "https://rule.example.com/", publisher: "rule.example.com" }],
  confidence: 0.9,
};

const answer = (why: string, checks: object[] = [{ text: "Look at your parking signs.", source_index: 1 }]) =>
  toolReply("explain_match", { why_it_matters: why, checks });
const GOOD = "You told us you have 12 spaces in Westminster.";
const GENERIC = "Many businesses should look at this.";
const PAGE = "[placeholder page] Section 900.61 and section 900.7.";

/** Context with a saved business, queued Claude replies and fake pages (`null` = every page fails). */
function setup(replies: Parameters<typeof fakeClaude>[0], page: string | null = PAGE, saved = true) {
  const claude = fakeClaude(replies);
  const extracted: string[] = [];
  const tavilyTransport = {
    async extract([url]: string[]) {
      extracted.push(url!);
      if (page === null) return { results: [], failedResults: [{ url, error: "[placeholder error]" }] };
      return { results: [{ url, title: null, rawContent: page }], failedResults: [] };
    },
  } as unknown as TavilyTransport;
  const ctx = testContext({}, { claudeTransport: claude.transport, tavilyTransport });
  if (saved) ctx.db.prepare("INSERT INTO businesses (id, profile) VALUES ('biz1', '{}')").run();
  const match = () =>
    ctx.db.prepare("SELECT * FROM matches").get() as { score: number; dashboard_only: number; applicability: string | null; alerted_at: string | null };
  return { ctx, calls: claude.calls, extracted, match };
}

const input = (p = profile(), record = lawsuit(), score = 70): ExplainInput => ({ businessId: "biz1", profile: p, score, kind: "lawsuit", record });
const promptOf = (call: { messages: { content?: unknown }[] }) => String(call.messages[0]!.content);

describe("explainMatch", () => {
  it("puts record sources first and turns Claude's 1-based numbers into 0-based indexes", async () => {
    const { ctx, match } = setup([
      answer(GOOD, [
        { text: "Check the sign.", source_index: 3, rule_ref: "Placeholder Code 900.7" },
        { text: "Check the lines.", source_index: 2 },
      ]),
    ]);
    const out = await explainMatch(ctx, input());
    expect(out!.sources.map((s) => s.publisher)).toEqual(["docket.example.com", "news.example.com", "access-board.gov"]);
    expect(out!.applicability).toEqual({
      record_id: "rec1",
      why_it_matters: GOOD,
      checks: [
        { text: "Check the sign.", source_index: 2, rule_ref: "Placeholder Code 900.7" },
        { text: "Check the lines.", source_index: 1 },
      ],
      language: "en",
    });
    expect(match()).toMatchObject({ score: 70, dashboard_only: 0 });
  });

  it("gives Claude no URLs, address, plaintiff or firm", async () => {
    const { ctx, calls } = setup([answer(GOOD)]);
    await explainMatch(ctx, input());
    const prompt = promptOf(calls[0]!);
    expect(prompt).toContain("we've got a small lot out back");
    for (const hidden of ["http", "example.com/", "[placeholder address]", "[placeholder plaintiff]", "[placeholder firm]"]) {
      expect(prompt).not.toContain(hidden);
    }
  });

  it("drops a rule_ref whose section number is not in the cited source", async () => {
    const { ctx } = setup([
      answer(GOOD, [
        { text: "a", source_index: 3, rule_ref: "Placeholder Code 900.6" }, // page only has 900.61
        { text: "b", source_index: 1, rule_ref: "Placeholder Code 900.7" }, // right number, wrong source
      ]),
    ]);
    const out = await explainMatch(ctx, input());
    expect(out!.applicability.checks).toEqual([{ text: "a", source_index: 2 }, { text: "b", source_index: 0 }]);
  });

  it("leaves out an official page that fails to load", async () => {
    const { ctx, calls } = setup([answer(GOOD, [{ text: "a", source_index: 3 }]), answer(GOOD)], null);
    const out = await explainMatch(ctx, input());
    expect(out!.sources).toEqual(lawsuit().sources);
    expect(calls).toHaveLength(2); // [3] doesn't exist, so structured() asked again
  });

  it("makes no provider calls the second time, and keeps alerted_at while updating the score", async () => {
    const { ctx, calls, extracted, match } = setup([answer(GOOD)]);
    const first = await explainMatch(ctx, input());
    ctx.db.prepare("UPDATE matches SET alerted_at = 'then'").run();
    const usage = () => (ctx.db.prepare("SELECT COUNT(*) AS n FROM usage").get() as { n: number }).n;
    const before = usage();
    const seenAgain = lawsuit({ last_seen: "2000-02-02" }); // the radar saw it again; nothing else changed
    expect(await explainMatch(ctx, input(profile(), seenAgain, 40))).toEqual(first);
    expect(usage()).toBe(before);
    expect([calls.length, extracted.length]).toEqual([1, 1]);
    expect(match()).toMatchObject({ score: 40, alerted_at: "then" });
  });

  it("writes it again when the profile or the record changed, without clearing alerted_at", async () => {
    const { ctx, calls, match } = setup([answer(GOOD), answer("You have 30 spaces."), answer("Your 30 spaces.")]);
    await explainMatch(ctx, input());
    ctx.db.prepare("UPDATE matches SET alerted_at = 'then'").run();
    const bigger = profile({ facility: { customer_parking: { has_lot: true, spaces: 30 } } });
    expect((await explainMatch(ctx, input(bigger)))!.applicability.why_it_matters).toBe("You have 30 spaces.");
    const changed = lawsuit({ issues_quoted: ["[placeholder new issue text]"] });
    expect((await explainMatch(ctx, input(bigger, changed)))!.applicability.why_it_matters).toBe("Your 30 spaces.");
    expect(calls).toHaveLength(3);
    expect(match().alerted_at).toBe("then");
  });

  it("regenerates once, telling Claude what was wrong", async () => {
    const { ctx, calls } = setup([answer(GENERIC), answer(GOOD)]);
    expect((await explainMatch(ctx, input()))!.applicability.why_it_matters).toBe(GOOD);
    expect(promptOf(calls[1]!)).toContain("does not name a specific fact");
    expect(promptOf(calls[1]!)).toContain(GENERIC);
  });

  it("returns null and marks dashboard_only after a second rejection, and remembers that", async () => {
    const { ctx, calls, match } = setup([answer(GENERIC), answer(`${GOOD} You will be sued.`), answer(GOOD)]);
    expect(await explainMatch(ctx, input())).toBeNull();
    expect(match()).toMatchObject({ dashboard_only: 1, applicability: null });
    expect(await explainMatch(ctx, input())).toBeNull();
    expect(calls).toHaveLength(2);

    // New facts get a fresh try, and success clears the flag.
    expect(await explainMatch(ctx, input(profile({ employees: 5 })))).not.toBeNull();
    expect(match().dashboard_only).toBe(0);
  });

  it("keeps the invalid-JSON retry separate and never reuses a rejected answer from the response cache", async () => {
    const { ctx, calls } = setup([textReply("not a tool call"), answer(GENERIC), textReply("again"), answer(GOOD)]);
    expect((await explainMatch(ctx, input()))!.applicability.why_it_matters).toBe(GOOD);
    expect(calls).toHaveLength(4);
    expect(ctx.db.prepare("SELECT * FROM cache WHERE provider = 'claude'").all()).toEqual([]);
  });

  it("explains a rule change using the text of the rule's own page", async () => {
    const { ctx, extracted } = setup([answer(GOOD, [{ text: "a", source_index: 1, rule_ref: "§ 900.7" }])]);
    const out = await explainMatch(ctx, { businessId: "biz1", profile: profile(), score: 50, kind: "rule", record: rule });
    expect(extracted).toContain("https://rule.example.com/");
    expect(out!.applicability.checks).toEqual([{ text: "a", source_index: 0, rule_ref: "§ 900.7" }]);
  });

  it("says so, before any provider call, when the business isn't saved", async () => {
    const { ctx, calls, extracted } = setup([answer(GOOD)], PAGE, false);
    await expect(explainMatch(ctx, input())).rejects.toThrow(/no businesses row/);
    expect([calls.length, extracted.length]).toEqual([0, 0]);
  });

  it("works for a Vietnamese owner", async () => {
    const why = "Bạn nói tiệm có bãi đậu xe nhỏ phía sau.";
    const { ctx, calls } = setup([answer(why, [{ text: "Xem bảng hiệu.", source_index: 1 }])]);
    const p = profile({ owner_language: "vi", source_quotes: { "facility.customer_parking": "có bãi đậu xe nhỏ" } });
    expect((await explainMatch(ctx, input(p)))!.applicability).toMatchObject({ language: "vi", why_it_matters: why });
    expect(promptOf(calls[0]!)).toContain("<language>vi</language>");
  });
});

describe("mentionsProfile", () => {
  const quoted = (owner_language: string, quote: string) =>
    profile({ name: undefined, city: undefined, business_type_detail: undefined, facility: {}, owner_language, source_quotes: { x: quote } });

  it.each([
    ["en", "we've got a small patio and you can sit there", "You said you have a patio.", "We have what you need and can help you."],
    ["es", "tenemos un estacionamiento atrás", "Su estacionamiento está atrás.", "Tenemos un aviso para su negocio."],
    ["vi", "chúng tôi có bãi đậu xe", "Tiệm của bạn có bãi đậu xe.", "Chúng tôi có tin cho bạn, có nhiều người xe cộ."],
    ["vi", "co bai dau xe", "Tiệm của bạn có bãi đậu xe.", "Có tin mới cho bạn."],
    ["ko", "저희 가게는 주차장이 있어요", "주차장은 이렇게 확인하세요.", "저희 가게는 도움이 될 수 있어요."],
    ["zh-Hans", "我们有一个停车场", "您的停车场需要看一下。", "我们有一个消息给您。"],
    ["zh-Hant", "我們有一個停車場", "您的停車場需要看一下。", "我們有一個消息給您。"],
  ])("%s: needs a distinctive word from the owner's quote (%s)", (lang, quote, yes, no) => {
    expect(mentionsProfile(yes, quoted(lang, quote))).toBe(true);
    expect(mentionsProfile(no, quoted(lang, quote))).toBe(false);
  });

  it("matches numbers whole, in any script", () => {
    const p = profile({ name: undefined, city: undefined, business_type_detail: undefined, source_quotes: {} });
    for (const yes of ["your 12-space lot", "주차 공간 12개", "12个停车位"]) expect(mentionsProfile(yes, p)).toBe(true);
    for (const no of ["about 120 spaces", "1,312 suits", "12.5 feet"]) expect(mentionsProfile(no, p)).toBe(false);
  });

  it("matches names and cities whole, ignoring accents and spacing in Korean", () => {
    const p = quoted("ko", "");
    expect(mentionsProfile("Pho Hoa should look", { ...p, name: "Phở Hòa" })).toBe(true);
    expect(mentionsProfile("이 김밥 나라는", { ...p, name: "김밥나라" })).toBe(true);
    expect(mentionsProfile("a breakfast place", { ...p, city: "Brea" })).toBe(false);
  });
});

describe("findProblems", () => {
  const problems = (text: string, where: "why" | "check" = "why") =>
    findProblems(
      { why_it_matters: where === "why" ? `${GOOD} ${text}` : GOOD, checks: [{ text: where === "check" ? text : "Look.", source_index: 1 }] },
      profile(),
    );

  it.each(["This is a shakedown.", "SCAM", "extortion", "a serial\nplaintiff", "You are in violation", "you’re in violation", "you will be sued", "See https://made.up/x"])(
    "rejects %j in either field",
    (bad) => {
      expect(problems(bad)).toHaveLength(1);
      expect(problems(bad, "check")).toHaveLength(1);
    },
  );

  it.each(["Your shrimp scampi is popular.", "Suits nearby cited signs."])("allows %j", (ok) => expect(problems(ok)).toEqual([]));
});

describe("ruleRefInText", () => {
  it.each([
    ["2010 ADA Standards 900.6", "see [900.6] here", true],
    ["900.6", "see 900.6.", true],
    ["900.6", "see 900.6.1", false],
    ["900.6", "see 11B-900.6", false],
    ["CBC 11B-900.6", "see 900.6", false],
    ["99.302(c)", "see 99.302(b)", false],
    ["ADA Title III", "ADA Title III", false],
  ])("%s in %j → %s", (ref, text, expected) => expect(ruleRefInText(ref, text)).toBe(expected));
});
