import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveSources } from "../applicability/index.js";
import { insertLawsuit, insertRule } from "../../test/matching-fixtures.js";
import { buildAlert } from "./build.js";
import { dispatchFirst, dispatchInstant, dispatchWeekly, retryUnfinished, startJobs } from "./dispatch.js";
import { getOwner } from "./owners.js";
import { radiusNote } from "./radius-note.js";
import { addOwner, alertedAt, EMAIL, emails, ID, LIVE, milesNorth, MONDAY, rule, setup, suit } from "./test-helpers.js";
import { dedupeKey, weeklyIsDue } from "./time.js";

beforeEach(() => {
  vi.stubEnv("ALERTS_TEST_TO", EMAIL);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("time", () => {
  it("keys use Pacific days and weeks", () => {
    expect(dedupeKey("instant", "b", new Date("2026-12-15T07:30:00Z"))).toBe("instant:b:2026-12-14");
    expect(dedupeKey("weekly", "b", new Date("2026-12-21T07:30:00Z"))).toBe("weekly:b:2026-12-14");
  });

  it.each([
    ["2026-12-14T15:59:00Z", false], // winter, 7:59am
    ["2026-12-14T16:00:00Z", true], // winter, 8am
    ["2026-07-13T14:59:00Z", false], // summer, 7:59am
    ["2026-07-13T15:00:00Z", true], // summer, 8am
    ["2026-03-09T15:00:00Z", true], // the day after clocks go forward, 8am
    ["2026-11-02T15:59:00Z", false], // the day after clocks go back, 7:59am
    ["2026-12-15T07:30:00Z", true], // late Monday evening
    ["2026-12-15T08:30:00Z", false], // Tuesday
  ])("weekly at %s is due: %s", (at, due) => expect(weeklyIsDue(new Date(at))).toBe(due));
});

describe("instant alerts", () => {
  it("batches new close matches, then waits a day, and never repeats a record", async () => {
    const { ctx, deps, calls, later } = setup(LIVE);
    insertLawsuit(ctx.db, suit("a"));
    insertLawsuit(ctx.db, suit("b"));
    expect((await dispatchInstant(ctx, deps)).get(ID)).toBe("sent");
    expect(alertedAt(ctx, "a")).toBe(MONDAY.toISOString());
    insertLawsuit(ctx.db, suit("c"));
    ctx.db.exec("DELETE FROM matches"); // rescoring can drop and recreate rows
    expect((await dispatchInstant(ctx, deps)).size).toBe(0);
    later(24);
    expect((await dispatchInstant(ctx, deps)).get(ID)).toBe("sent");
    expect(calls[1]!.body.html).toContain("placeholder.invalid/c");
    expect(calls[1]!.body.html).not.toContain("placeholder.invalid/a");
    later(24);
    expect((await dispatchInstant(ctx, deps)).get(ID)).toBe("skipped");
    expect(calls).toHaveLength(2);
  });

  it("puts records from a refused email in the next day's alert", async () => {
    const { ctx, deps, later } = setup(LIVE, 422);
    insertLawsuit(ctx.db, suit("a"));
    expect((await dispatchInstant(ctx, deps)).get(ID)).toBe("retry_later");
    expect(alertedAt(ctx, "a")).toBeNull();
    later(24);
    expect((await dispatchInstant(ctx, deps)).get(ID)).toBe("sent");
  });

  it("doesn't send a second alert on the day yesterday's finally went out", async () => {
    const { ctx, deps, calls, clock, later } = setup(LIVE, "timeout");
    clock.now = new Date("2026-12-15T07:50:00Z"); // 11:50pm Monday
    insertLawsuit(ctx.db, suit("a"));
    await dispatchInstant(ctx, deps);
    later(1);
    insertLawsuit(ctx.db, suit("b"));
    expect((await dispatchInstant(ctx, deps)).size).toBe(0);
    await retryUnfinished(ctx, deps);
    expect(calls).toHaveLength(2);
    expect((await dispatchInstant(ctx, deps)).size).toBe(0);
    later(24);
    expect((await dispatchInstant(ctx, deps)).get(ID)).toBe("sent");
  });

  it("leaves out proposed rules, old records and suits with only dead links, then tells owners when the rule passes", async () => {
    const { ctx, deps, explained, later } = setup(LIVE);
    insertRule(ctx.db, rule("r", { status: "proposed" }));
    ctx.db.prepare("UPDATE rule_changes SET first_seen = ?").run(MONDAY.toISOString());
    insertLawsuit(ctx.db, suit("old", { first_seen: "2026-11-01T00:00:00Z" }));
    insertLawsuit(ctx.db, suit("dead"), "dead");
    expect((await dispatchInstant(ctx, deps)).get(ID)).toBe("skipped");
    expect(explained).toEqual([]);
    expect((await dispatchWeekly(ctx, deps)).get(ID)).toBe("sent");
    expect(explained).toEqual(["r"]);
    later(24 * 20);
    ctx.db.prepare("UPDATE rule_changes SET status = 'passed', record = ?").run(JSON.stringify(rule("r", { status: "passed" })));
    expect((await dispatchInstant(ctx, deps)).get(ID)).toBe("sent");
    expect(explained).toEqual(["r", "r"]); // the text is rewritten for the new status
  });

  it("one bad item or business doesn't stop the others", async () => {
    const { ctx, deps, calls, unexplained } = setup({ ...LIVE, NODE_ENV: "production" });
    addOwner(ctx, "broken", "broken@placeholder.invalid");
    ctx.db.prepare("UPDATE businesses SET profile = '{}', created_at = '2026-11-01' WHERE id = 'broken'").run();
    unexplained.add("a");
    insertLawsuit(ctx.db, suit("a"));
    insertLawsuit(ctx.db, suit("b"));
    const results = await dispatchInstant(ctx, deps);
    expect(results.get("broken")).toBe("error");
    expect(results.get(ID)).toBe("sent");
    expect(calls[0]!.body.html).not.toContain("placeholder.invalid/a");
  });

  it("caps items, and writes no text for owners who won't be emailed", async () => {
    const { ctx, deps, explained } = setup(LIVE);
    for (let i = 0; i < 9; i++) insertLawsuit(ctx.db, suit(`s${i}`));
    for (const [id, change] of [["opted-out", "alert_instant = 0"], ["unsubscribed", "unsubscribed_at = '2026-12-02'"], ["unconfirmed", "email_confirmed_at = NULL"]]) {
      addOwner(ctx, id, `${id}@placeholder.invalid`);
      ctx.db.prepare(`UPDATE businesses SET ${change} WHERE id = ?`).run(id);
    }
    await dispatchInstant(ctx, deps);
    await dispatchInstant(ctx, deps);
    expect(explained).toHaveLength(5);
  });
});

describe("first alert", () => {
  const build = (s: ReturnType<typeof setup>) => buildAlert(s.ctx, getOwner(s.ctx.db, ID)!, "first", s.deps);

  it("takes the best three within the closest distance that has any", async () => {
    const s = setup();
    for (const id of ["a", "b", "c", "d"]) insertLawsuit(s.ctx.db, suit(id));
    insertLawsuit(s.ctx.db, suit("far", milesNorth(4)));
    insertRule(s.ctx.db, rule("proposed", { status: "proposed" }));
    const { input } = await build(s);
    expect(input.items).toHaveLength(3);
    expect(input.items.map((i) => i.record.id)).not.toContain("far");
    expect(input.radius_note).toBeUndefined();
    expect(s.explained).toHaveLength(3);
  });

  it("widens and says how far it looked", async () => {
    const s = setup();
    insertLawsuit(s.ctx.db, suit("six", { ...milesNorth(6), city: "[city]" }));
    insertLawsuit(s.ctx.db, suit("twelve", milesNorth(12)));
    insertRule(s.ctx.db, rule("in-effect"));
    insertRule(s.ctx.db, rule("proposed", { status: "proposed" }));
    const { input } = await build(s);
    expect(input.items.map((i) => i.record.id)).toEqual(["six", "in-effect"]);
    expect(input.radius_note).toBe("We found no matching suits with a known address within 5 miles of you. The closest was about 6.0 miles away in [city].");
  });

  it("never gives a distance for a city-level record", async () => {
    const s = setup();
    insertLawsuit(s.ctx.db, suit("city", { location_precision: "city" }));
    const { input } = await build(s);
    expect(input.items).toHaveLength(1);
    expect(input.radius_note).toContain("can't say how far away");
    expect(input.radius_note).not.toMatch(/\d/);
  });

  it("writes the radius note in the owner's language", () => {
    const note = (owner_language: string) => radiusNote([{ city: "[city]", miles: 12 }], { lat: 1, lng: 1, owner_language })!;
    expect(new Set(["en", "es-MX", "vi", "ko", "zh-CN", "zh-TW"].map(note)).size).toBe(6);
    for (const tag of ["en", "es-MX", "vi", "ko", "zh-CN", "zh-TW"]) expect(note(tag)).toMatch(/10.*(12\.0.*\[city\]|\[city\].*12\.0)/);
    expect(note("xx")).toBe(note("en"));
  });

  it("sends the honest empty version when nothing matches, but not when matches just lack an explanation", async () => {
    const empty = setup(LIVE);
    expect((await dispatchFirst(empty.ctx, empty.deps)).get(ID)).toBe("sent");
    expect(empty.calls[0]!.body.html).toContain("found no suits that match your business");
    const held = setup(LIVE);
    held.unexplained.add("a");
    insertLawsuit(held.ctx.db, suit("a"));
    expect((await dispatchFirst(held.ctx, held.deps)).get(ID)).toBe("not_ready");
    expect(held.calls).toHaveLength(0);
  });

  it("links each check to the page its text was written from, never to a different one", async () => {
    const { ctx, deps, calls } = setup(LIVE);
    const source = (name: string) => ({ title: `[${name}]`, url: `https://placeholder.invalid/${name}`, publisher: "[publisher]" });
    const write = deps.provider.applicabilityFor;
    deps.provider.applicabilityFor = async (req, c) => {
      // The text was written when the record had another first source, so the numbers no longer line up.
      saveSources(c.db, ID, "lawsuit", "a", [source("removed"), source("kept"), source("official")]);
      const text = (await write(req, c))!;
      return { ...text, checks: [{ text: "[check one]", source_index: 0 }, { text: "[check two]", source_index: 1 }, { text: "[check three]", source_index: 2 }] };
    };
    insertLawsuit(ctx.db, suit("a", { sources: [source("kept")] }));
    await dispatchFirst(ctx, deps);
    const html: string = calls[0]!.body.html;
    const one = html.slice(html.indexOf("[check one]"), html.indexOf("[check two]"));
    const two = html.slice(html.indexOf("[check two]"), html.indexOf("[check three]"));
    const three = html.slice(html.indexOf("[check three]"), html.indexOf("[check three]") + 400);
    expect(one).not.toContain("placeholder.invalid/kept");
    expect(two).toContain("placeholder.invalid/kept");
    expect(three).toContain("placeholder.invalid/official");
  });

  it("the job sends it once, to confirmed owners only", async () => {
    const { ctx, deps, calls } = setup({ ...LIVE, NODE_ENV: "production" });
    addOwner(ctx, "unconfirmed", "new@placeholder.invalid");
    ctx.db.prepare("UPDATE businesses SET email_confirmed_at = NULL WHERE id = 'unconfirmed'").run();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const stop = startJobs(ctx, deps);
    expect(calls).toHaveLength(0);
    vi.advanceTimersByTime(60_000);
    // The first run also covers the weekly summary, since the clock says Monday 10am.
    while (calls.length < 2) await new Promise((resolve) => setTimeout(resolve, 10));
    stop();
    expect((await dispatchFirst(ctx, deps)).size).toBe(0);
    expect(emails(ctx).map((e) => [e.kind, e.to_email]).sort()).toEqual([["first", EMAIL], ["weekly", EMAIL]]);
  });
});

describe("weekly summary", () => {
  it("goes out once on Monday, with the empty version when nothing is new", async () => {
    const { ctx, deps, calls, later } = setup(LIVE);
    expect((await dispatchWeekly(ctx, deps)).get(ID)).toBe("sent");
    expect((await dispatchWeekly(ctx, deps)).size).toBe(0);
    later(24);
    expect((await dispatchWeekly(ctx, deps)).size).toBe(0);
    later(24 * 6);
    expect((await dispatchWeekly(ctx, deps)).get(ID)).toBe("sent");
    expect(calls).toHaveLength(2);
  });
});
