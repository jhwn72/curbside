// No real programs here: every page, name and figure is a visible placeholder.
import { describe, expect, it, vi } from "vitest";
import { BusinessProfileSchema, type BusinessProfile } from "@curbside/shared";
import { createApp } from "../app.js";
import type { ClaudeTransport } from "../lib/claude.js";
import type { TavilyTransport } from "../lib/tavily.js";
import { sessionToken } from "../onboarding/session.js";
import { testContext, toolReply } from "../../test/helpers.js";
import type { FoundProgram } from "./extract.js";
import { listPrograms, refreshDue, refreshPrograms } from "./refresh.js";
import programs from "./routes.js";
import { programsFor } from "./select.js";
import { TARGETS } from "./targets.js";
import type { HelpProgram, Page } from "./types.js";
import { toProgram } from "./verify.js";

const NOW = new Date("2030-06-01T12:00:00Z");
const URL_A = "https://www.tustinca.org/placeholder-a";
const TUSTIN = TARGETS.find((t) => t.city === "Tustin")!;
const TEXT = `# [placeholder grant] program
The **[placeholder grant]** is open to shops on [placeholder street].
Placeholder awards go up to $1,111 per shop.
Apply by June 30, 2030 at the placeholder desk.
Shops must have 11 or fewer placeholder workers.
Only placeholder building owners may apply.`;
const page = (content = TEXT): Page => ({ title: "[placeholder page]", url: URL_A, publisher: "City of Tustin", content });

const found = (over: Partial<FoundProgram> = {}): FoundProgram => ({
  name: "[placeholder grant]",
  run_by: "placeholder desk",
  availability: "available_now",
  evidence: [{ source: 1, quote: "The [placeholder grant] is open to shops" }],
  summary_sentences: ["This is a [placeholder summary]."],
  amount: { text: "Up to $1,111", source: 1, quote: "awards go up to $1,111 per shop" },
  deadline: { date_as_printed: "June 30, 2030", source: 1, quote: "Apply by June 30, 2030 at the placeholder desk" },
  max_employees: { limit: 11, only_test: true, check: "your shop has 11 or fewer workers", source: 1, quote: "11 or fewer placeholder workers" },
  building: { open_to: "owners_only", source: 1, quote: "Only placeholder building owners may apply" },
  other_checks: [{ check: "your shop is on [placeholder street]", source: 1, quote: "open to shops on [placeholder street]" }],
  ...over,
});
const verify = (over: Partial<FoundProgram> = {}, now = NOW) => toProgram(found(over), TUSTIN, [page()], now);
const record = (over: Partial<FoundProgram> = {}) => verify(over) as HelpProgram;

describe("toProgram", () => {
  it("keeps what the page supports", () => {
    expect(verify()).toEqual({
      id: "tustin--placeholder-grant",
      name: "[placeholder grant]",
      run_by: "placeholder desk",
      jurisdiction: "city",
      city: "Tustin",
      summary_plain: "This is a [placeholder summary].",
      amount_text: "Up to $1,111",
      deadline: "2030-06-30",
      eligibility: {
        max_employees: { limit: 11, only_test: true, check: "your shop has 11 or fewer workers" },
        owns_building: true,
        other_checks: ["your shop is on [placeholder street]"],
      },
      sources: [{ title: "[placeholder page]", url: URL_A, publisher: "City of Tustin" }],
      checked_at: NOW.toISOString(),
    });
  });

  it("drops a program with no real quote, an unprinted name, an unknown source, or that isn't open", () => {
    expect(verify({ evidence: [{ source: 1, quote: "words that are not on the page" }] })).toHaveProperty("dropped");
    expect(verify({ evidence: [{ source: 7, quote: "The [placeholder grant] is open to shops" }] })).toHaveProperty("dropped");
    expect(verify({ name: "[another placeholder]" })).toHaveProperty("dropped");
    expect(verify({ availability: "closed" })).toHaveProperty("dropped");
    expect(verify({ availability: "not_clear" })).toHaveProperty("dropped");
    expect(verify({}, new Date("2030-07-02T12:00:00Z"))).toEqual({ dropped: "deadline has passed (2030-06-30)" });
  });

  it("drops amounts the quote doesn't print", () => {
    const quote = "awards go up to $1,111 per shop";
    expect(record({ amount: { text: "Up to $2,222", source: 1, quote } }).amount_text).toBeUndefined();
    expect(record({ amount: { text: "Up to $2,222", source: 1, quote: "awards go up to $2,222 per shop" } }).amount_text).toBeUndefined();
    expect(record({ amount: { text: "Free", source: 1, quote } }).amount_text).toBeUndefined();
    expect(record({ amount: { text: "Up to $11", source: 1, quote: "Shops must have 11 or fewer" } }).amount_text).toBeUndefined();
  });

  it("drops deadlines without a printed day and year", () => {
    const quote = "Apply by June 30, 2030 at the placeholder desk";
    for (const date_as_printed of ["July 30, 2030", "June 30", "2030"]) {
      expect(record({ deadline: { date_as_printed, source: 1, quote } }).deadline).toBeUndefined();
    }
  });

  it("drops summary sentences with unsupported numbers, promises or verdicts", () => {
    const summary_sentences = [
      "It pays [placeholder] $9,999.", "You qualify for this [placeholder].", "Your business is eligible.",
      "You will be sued.", "A plain [placeholder] sentence.",
    ];
    expect(record({ summary_sentences }).summary_plain).toBe("A plain [placeholder] sentence.");
    expect(verify({ summary_sentences: ["You are eligible."] })).toHaveProperty("dropped");
  });

  it("drops eligibility facts the page doesn't state", () => {
    const { eligibility } = record({
      max_employees: { limit: 12, only_test: true, check: "you have 12 workers", source: 1, quote: "11 or fewer placeholder workers" },
      building: { open_to: "tenants_only", source: 1, quote: "Only placeholder tenants may apply" },
      other_checks: [{ check: "[placeholder]", source: 1, quote: "a condition nobody printed" }],
    });
    expect(eligibility).toEqual({ other_checks: [] });
  });

  it("keeps the same id when only filler words change, and names one-program topics itself", () => {
    expect(record({ name: "[placeholder grant] program" }).id).toBe(record().id);
    const fixed = toProgram(found({ name: "whatever" }), TARGETS[0]!, [page()], NOW) as HelpProgram;
    expect(fixed.name).toBe(TARGETS[0]!.topic);
    expect(fixed.city).toBeUndefined();
  });
});

describe("programsFor", () => {
  const profile = (over: Partial<BusinessProfile> = {}) =>
    BusinessProfileSchema.parse({
      id: "p", business_type: "other", facility: {}, online: {}, languages: [], owner_language: "en", source_quotes: {}, confidence: {},
      city: "Tustin", employees: 5, owns_building: true, ...over,
    });
  const program = record({ other_checks: [] });
  const pick = (over: Partial<BusinessProfile>, p = program) => programsFor(profile(over), [p]);

  it("shows a program with no notes when every stated fact fits", () => {
    expect(pick({ city: "tustin, CA" })).toEqual([{ program, notes: [] }]);
  });

  it("hides a program a known fact rules out", () => {
    expect(pick({ city: "Brea" })).toEqual([]);
    expect(pick({ employees: 12 })).toEqual([]);
    expect(pick({ owns_building: false })).toEqual([]);
  });

  it("keeps it with a note when a fact is unknown", () => {
    const [match] = pick({ city: undefined, employees: undefined, owns_building: null });
    expect(match!.notes).toEqual([
      "Check whether your business is in Tustin.",
      "Check whether your shop has 11 or fewer workers.",
      "Check whether you need to own the building to apply.",
    ]);
  });

  it("doesn't hide a bigger business when the page has another way in", () => {
    const open = record({ max_employees: { ...found().max_employees!, only_test: false } });
    expect(pick({ employees: 12 }, open)[0]!.notes).toContain("Check whether your shop has 11 or fewer workers.");
  });
});

/** Fake providers: the search finds URL_A for Tustin only; `site` says what the pages and Claude return. */
function setup(env: Record<string, string> = {}) {
  const site = { text: TEXT as string | null, others: true, down: false, claudeDown: false, reply: [found()] };
  const prompts: string[] = [];
  const read: string[] = [];
  const tavilyTransport = {
    async search(_q, o) {
      if (site.down) throw new Error("[placeholder outage]");
      const results = o.includeDomains?.includes("tustinca.org")
        ? [{ url: URL_A, title: "[placeholder page]" }, { url: "https://example.com/not-official", title: "x" }]
        : [];
      return { results } as never;
    },
    async extract(urls) {
      if (site.down) throw new Error("[placeholder outage]");
      read.push(...urls);
      const text = (url: string) => (url === URL_A ? site.text : site.others ? "[other placeholder page]" : null);
      return {
        results: urls.filter(text).map((url) => ({ url, title: null, rawContent: text(url) })),
        failedResults: urls.filter((u) => !text(u)).map((url) => ({ url, error: "x" })),
      } as never;
    },
    crawl: () => Promise.reject(new Error("unused")),
  } as TavilyTransport;
  const claudeTransport: ClaudeTransport = {
    async send(params) {
      if (site.claudeDown) throw new Error("[placeholder outage]");
      const prompt = JSON.stringify(params.messages);
      prompts.push(prompt);
      return toolReply("record_programs", { programs: prompt.includes("City of Tustin") ? site.reply : [] });
    },
  };
  const ctx = testContext({ CACHE_TTL_HOURS: "0", ...env }, { tavilyTransport, claudeTransport });
  return { ctx, site, prompts, read, run: (now = NOW) => refreshPrograms(ctx, { now }), ids: () => listPrograms(ctx.db, undefined, NOW).map((p) => p.id) };
}

describe("refreshPrograms", () => {
  it("saves from official pages only, shows Claude no URLs, and adds no duplicates", async () => {
    const { run, ids, ctx, prompts, read } = setup();
    expect(await run()).toMatchObject({ saved: 1, removed: [], failed: [] });
    await run(new Date("2030-06-02T12:00:00Z"));
    expect(ids()).toEqual(["tustin--placeholder-grant"]);
    expect(listPrograms(ctx.db, undefined, NOW)[0]!.checked_at).toBe("2030-06-02T12:00:00.000Z");
    expect(read).not.toContain("https://example.com/not-official");
    expect(prompts.join()).not.toContain("http");
  });

  it("removes a program whose page is gone or no longer supports it", async () => {
    for (const change of [{ text: null }, { text: "[placeholder: this page moved]" }, { reply: [] }]) {
      const { run, ids, site } = setup();
      await run();
      Object.assign(site, change);
      expect((await run()).removed).toEqual(["tustin--placeholder-grant"]);
      expect(ids()).toEqual([]);
    }
  });

  it("keeps everything through an outage", async () => {
    for (const outage of [{ down: true }, { claudeDown: true }, { text: null, others: false }]) {
      const { run, ids, site } = setup();
      await run();
      Object.assign(site, outage);
      expect((await run()).removed).toEqual([]);
      expect(ids()).toEqual(["tustin--placeholder-grant"]);
    }
  });

  it("stops showing a program the day after its deadline, without a refresh", async () => {
    const { run, ctx } = setup();
    await run();
    expect(listPrograms(ctx.db, undefined, new Date("2030-07-01T02:00:00Z"))).toHaveLength(1); // still June 30 in OC
    expect(listPrograms(ctx.db, undefined, new Date("2030-07-01T12:00:00Z"))).toHaveLength(0);
  });

  it("is due a week after a full refresh, and not before the first one", async () => {
    const { run, ctx } = setup();
    expect(refreshDue(ctx.db, NOW)).toBe(false);
    await run();
    expect(refreshDue(ctx.db, new Date("2030-06-07T12:00:00Z"))).toBe(false);
    expect(refreshDue(ctx.db, new Date("2030-06-08T12:00:00Z"))).toBe(true);
  });
});

describe("routes", () => {
  it("lists programs, filtered by city", async () => {
    const { ctx } = setup();
    // The route uses today's date, so this program has no deadline.
    const program = { ...record({ deadline: null }) };
    ctx.db.prepare("INSERT INTO help_programs VALUES (?, ?, ?, ?)").run(program.id, TUSTIN.topic, JSON.stringify(program), program.checked_at);
    const app = createApp(ctx, [programs]);
    const get = async (q: string) => (await app.request(`/v1/programs${q}`)).json();
    expect(await get("")).toEqual({ programs: [program] });
    expect(await get("?city=tustin")).toEqual({ programs: [program] });
    expect(await get("?city=Brea")).toEqual({ programs: [] });
    expect((await app.request("/v1/programs?city=Nowhere")).status).toBe(400);
  });

  it("shows a signed-in owner the programs that fit, with notes, and nobody else", async () => {
    const ctx = testContext();
    const { deadline: _, ...program } = record();
    ctx.db.prepare("INSERT INTO help_programs (id, topic, record, checked_at) VALUES (?, ?, ?, ?)").run(program.id, TUSTIN.topic, JSON.stringify(program), program.checked_at);
    const profile = BusinessProfileSchema.parse({
      id: "b1", business_type: "restaurant", city: "Tustin", facility: {}, online: {}, languages: [], owner_language: "en", source_quotes: {}, confidence: {},
    });
    ctx.db.prepare("INSERT INTO businesses (id, profile) VALUES (?, ?)").run(profile.id, JSON.stringify(profile));
    const app = createApp(ctx, [programs]);
    const res = await app.request("/v1/programs?relevant=1", { headers: { authorization: `Bearer ${sessionToken(ctx.env, "b1")}` } });
    const body = (await res.json()) as { programs: { id: string; notes: string[] }[] };
    expect(body.programs.map((p) => p.id)).toEqual([program.id]);
    expect(body.programs[0]!.notes).toContain("Check whether you need to own the building to apply.");
    expect((await app.request("/v1/programs?relevant=1")).status).toBe(401);
  });

  it("needs the admin token to refresh, and says when keys are missing", async () => {
    const post = (ctx: ReturnType<typeof testContext>) =>
      createApp(ctx, [programs]).request("/v1/admin/programs/refresh?city=Tustin", { method: "POST", headers: { authorization: "Bearer t" } });
    expect((await post(testContext())).status).toBe(401);
    expect((await post(testContext({ ADMIN_TOKEN: "t" }))).status).toBe(503);
    const ok = setup({ ADMIN_TOKEN: "t" });
    expect((await post(ok.ctx)).status).toBe(200);
    expect(ok.prompts.every((p) => !p.includes("City of Brea"))).toBe(true);
  });

  it("starts no timer without keys", () => {
    const timer = vi.spyOn(globalThis, "setInterval");
    programs.start!(testContext());
    expect(timer).not.toHaveBeenCalled();
    timer.mockRestore();
  });
});
