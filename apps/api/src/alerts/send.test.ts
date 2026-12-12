import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendMagicLink } from "../onboarding/mailer.js";
import { insertLawsuit, insertRule } from "../../test/matching-fixtures.js";
import { alertOwner, retryUnfinished } from "./dispatch.js";
import { listUnfinished } from "./outbox.js";
import { sendAlert } from "./send.js";
import { sendTestEmail } from "./test-email.js";
import { alertOf, EMAIL, emails, first, ID, LIVE, rule, setup, suit } from "./test-helpers.js";

beforeEach(() => {
  vi.stubEnv("ALERTS_TEST_TO", EMAIL);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("no duplicates", () => {
  it("sends the same alert once, with text, html and both unsubscribe headers", async () => {
    const { ctx, deps, calls } = setup(LIVE);
    expect((await sendAlert(ctx, first(), deps)).status).toBe("sent");
    expect((await sendAlert(ctx, first(), deps)).status).toBe("duplicate");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toMatchObject({ from: LIVE.EMAIL_FROM, to: [EMAIL], text: expect.stringMatching(/./), html: expect.stringMatching(/./) });
    expect(calls[0]!.body.headers).toEqual({ "List-Unsubscribe": "<https://placeholder.invalid/unsubscribe>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    expect(emails(ctx)[0]).toMatchObject({ status: "sent", provider_id: "resend-id" });
  });

  it("several callers at once send one email", async () => {
    const { ctx, deps, calls, explained } = setup(LIVE);
    insertLawsuit(ctx.db, suit("a"));
    await Promise.all([alertOwner(ctx, ID, "first", deps), alertOwner(ctx, ID, "first", deps), sendAlert(ctx, first(), deps), sendAlert(ctx, first(), deps)]);
    expect(calls).toHaveLength(1);
    expect(emails(ctx)).toHaveLength(1);
    expect(explained).toEqual(["a"]);
  });

  it("a crash after sending but before saving the result delivers once", async () => {
    const { ctx, deps, calls, delivered, later } = setup(LIVE);
    ctx.db.exec("CREATE TRIGGER crash BEFORE UPDATE OF status ON emails WHEN NEW.status = 'sent' BEGIN SELECT RAISE(ABORT, 'crash'); END");
    await expect(sendAlert(ctx, first(), deps)).rejects.toThrow("crash");
    ctx.db.exec("DROP TRIGGER crash");
    later(1);
    await retryUnfinished(ctx, deps);
    expect(calls).toHaveLength(2);
    expect(delivered.size).toBe(1);
    expect(emails(ctx)).toMatchObject([{ status: "sent" }]);
  });

  it.each([[429], [500], [503], [409], ["timeout" as const]])("after %s it retries with the same key and the stored copy", async (answer) => {
    const { ctx, deps, calls, delivered } = setup(LIVE, answer);
    expect((await sendAlert(ctx, first(), deps)).status).toBe("retry_later");
    expect((await sendAlert(ctx, { input: { ...first().input, items: [] } }, deps)).status).toBe("sent");
    expect(calls[1]).toEqual(calls[0]);
    expect(delivered.size).toBe(1);
  });

  it("holds a lost send for review after 23 hours, even if a later try was refused", async () => {
    const { ctx, deps, calls, later } = setup(LIVE, "timeout", 429);
    await sendAlert(ctx, first(), deps);
    later(22);
    await sendAlert(ctx, first(), deps);
    later(2);
    expect((await sendAlert(ctx, first(), deps)).status).toBe("needs_review");
    await retryUnfinished(ctx, deps);
    expect(calls).toHaveLength(2);
  });

  it("counts the 23 hours from the first unclear answer, not from a refusal", async () => {
    const { ctx, deps, later } = setup(LIVE, 429, "timeout");
    await sendAlert(ctx, first(), deps);
    later(30);
    await sendAlert(ctx, first(), deps);
    later(1);
    expect((await sendAlert(ctx, first(), deps)).status).toBe("sent");
  });

  it.each([
    [400, "validation_error"], [401, "missing_api_key"], [403, "validation_error"], [422, "missing_required_field"],
    [429, "daily_quota_exceeded"], [429, "monthly_quota_exceeded"],
  ])("after a lasting refusal (%i %s) waits a day and keeps the reason, not the message", async (status, name) => {
    const { ctx, deps, calls, later } = setup(LIVE, [status, name]);
    await sendAlert(ctx, first(), deps);
    expect(emails(ctx)).toMatchObject([{ status: "failed", error: `Resend answered ${status} ${name}` }]);
    later(23);
    await retryUnfinished(ctx, deps);
    expect(calls).toHaveLength(1);
    later(1);
    await retryUnfinished(ctx, deps);
    expect(emails(ctx)).toMatchObject([{ status: "sent", error: null }]);
  });

  it("retries soon when Resend is still handling the same key, or asks to slow down", async () => {
    const { ctx, deps, calls, later } = setup(LIVE, [409, "concurrent_idempotent_requests"], [429, "rate_limit_exceeded"]);
    await sendAlert(ctx, first(), deps);
    for (let i = 0; i < 2; i++) {
      later(0.05);
      await retryUnfinished(ctx, deps);
    }
    expect(calls).toHaveLength(3);
    expect(emails(ctx)[0]!.status).toBe("sent");
  });

  it("waits longer between retries each time", async () => {
    const { ctx, deps, calls, later } = setup(LIVE, 500, 500);
    await sendAlert(ctx, first(), deps);
    await retryUnfinished(ctx, deps);
    expect(calls).toHaveLength(1);
    later(1 / 60);
    await retryUnfinished(ctx, deps);
    later(1 / 60);
    await retryUnfinished(ctx, deps);
    expect(calls).toHaveLength(2);
    later(1 / 60);
    await retryUnfinished(ctx, deps);
    expect(calls).toHaveLength(3);
  });
});

describe("who gets email", () => {
  it.each([
    ["no key", { EMAIL_FROM: LIVE.EMAIL_FROM }],
    ["fixture mode", { ...LIVE, CURBSIDE_FIXTURES: "1" }],
  ])("%s keeps the email in the outbox", async (_name, env) => {
    const { ctx, deps, calls } = setup(env);
    expect((await sendAlert(ctx, first(), deps)).status).toBe("outbox");
    expect(emails(ctx)[0]!.status).toBe("outbox");
    expect(calls).toHaveLength(0);
  });

  it("only the test inbox outside production, and anyone in production", async () => {
    for (const inbox of ["someone-else@placeholder.invalid", ""]) {
      vi.stubEnv("ALERTS_TEST_TO", inbox);
      const dev = setup(LIVE);
      expect((await sendAlert(dev.ctx, first(), dev.deps)).status).toBe("outbox");
      expect(dev.calls).toHaveLength(0);
    }
    const production = setup({ ...LIVE, NODE_ENV: "production" });
    expect((await sendAlert(production.ctx, first(), production.deps)).status).toBe("sent");
  });

  it("falls back to Resend's test sender without EMAIL_FROM", async () => {
    const { ctx, deps, calls } = setup({ RESEND_API_KEY: "test-key" });
    await sendAlert(ctx, first(), deps);
    expect(calls[0]!.body.from).toContain("<onboarding@resend.dev>");
  });

  it("nobody in production without EMAIL_FROM, and says so once", async () => {
    for (let i = 0; i < 2; i++) {
      const { ctx, deps, calls } = setup({ RESEND_API_KEY: "test-key", NODE_ENV: "production", SESSION_SECRET: "test-secret-of-at-least-32-characters" });
      expect((await sendAlert(ctx, first(), deps)).status).toBe("outbox");
      expect(calls).toHaveLength(0);
    }
    expect(vi.mocked(console.error).mock.calls.filter(([line]) => String(line).includes("EMAIL_FROM is not set"))).toHaveLength(1);
  });

  it("leaves out the unsubscribe headers when the link isn't https", async () => {
    const { ctx, deps, calls } = setup(LIVE);
    const alert = first();
    alert.input.unsubscribe_url = "http://placeholder.invalid/unsubscribe";
    await sendAlert(ctx, alert, deps);
    expect(calls[0]!.body.headers).toBeUndefined();
  });

  it("nobody, when the text breaks a product rule", async () => {
    const { ctx, deps } = setup(LIVE);
    const alert = first();
    alert.input.items[0]!.applicability.why_it_matters = "You will be sued.";
    expect((await sendAlert(ctx, alert, deps)).status).toBe("rejected");
    expect(emails(ctx)).toHaveLength(0);
  });

  it.each([
    ["unconfirmed", "email_confirmed_at = NULL"],
    ["unsubscribed", "unsubscribed_at = '2026-12-02'"],
  ])("not an %s owner, not even a retry", async (_name, change) => {
    const { ctx, deps, calls, later } = setup(LIVE, 429);
    await sendAlert(ctx, first(), deps);
    ctx.db.exec(`UPDATE businesses SET ${change}`);
    later(1);
    await retryUnfinished(ctx, deps);
    for (const kind of ["first", "instant", "weekly"] as const) expect((await sendAlert(ctx, alertOf(kind), deps)).status).toBe("skipped");
    expect(calls).toHaveLength(1);
  });

  it("never touches sign-in emails", async () => {
    const { ctx, deps, calls, later } = setup();
    await sendMagicLink(ctx, { businessId: ID, to: EMAIL, link: "https://placeholder.invalid/verify", lang: "en" });
    ctx.db.exec("UPDATE emails SET status = 'failed'");
    ctx.env.RESEND_API_KEY = LIVE.RESEND_API_KEY;
    expect(listUnfinished(ctx.db)).toEqual([]);
    later(5);
    await retryUnfinished(ctx, deps);
    expect(calls).toHaveLength(0);
    expect(emails(ctx)).toMatchObject([{ kind: "magic_link", status: "failed" }]);
  });
});

describe("the test email script", () => {
  const run = async (s: ReturnType<typeof setup>) => {
    const lines: string[] = [];
    const ok = await sendTestEmail(s.ctx, s.deps, (line) => lines.push(line));
    return { ok, said: lines.join(" ") };
  };

  it("sends a stored match once and says so on the second run", async () => {
    const s = setup(LIVE);
    insertLawsuit(s.ctx.db, suit("a"));
    const one = await run(s);
    expect(one).toMatchObject({ ok: true, said: expect.stringContaining("Sent") });
    expect(await run(s)).toMatchObject({ ok: true, said: expect.stringContaining("No duplicate") });
    expect(s.calls).toHaveLength(1);
    expect(one.said).not.toContain(EMAIL);
  });

  it("explains a 403 in plain words, without the address", async () => {
    const s = setup(LIVE, [403, "validation_error"]);
    insertLawsuit(s.ctx.db, suit("a"));
    const { ok, said } = await run(s);
    expect(ok).toBe(false);
    expect(said).toContain("only delivers to the address the Resend account was opened with");
    expect(said).not.toContain(EMAIL);
  });

  it("sends an alert that was saved before there was a key", async () => {
    const s = setup();
    insertLawsuit(s.ctx.db, suit("a"));
    await alertOwner(s.ctx, ID, "first", s.deps);
    s.ctx.env.RESEND_API_KEY = LIVE.RESEND_API_KEY;
    expect((await run(s)).ok).toBe(true);
    expect((await run(s)).ok).toBe(true);
    expect(s.calls).toHaveLength(1);
  });

  it("makes one labeled test shop when asked, never in production or for an address in use", async () => {
    const shops = (s: ReturnType<typeof setup>) => (s.ctx.db.prepare("SELECT profile FROM businesses").all() as { profile: string }[]).map((b) => JSON.parse(b.profile).name);
    const withShop = (s: ReturnType<typeof setup>) => sendTestEmail(s.ctx, s.deps, () => {}, "Tustin");
    const s = setup(LIVE);
    s.ctx.db.exec("DELETE FROM businesses");
    insertRule(s.ctx.db, rule("a", { jurisdiction: "california", affects_features: ["parking", "restroom"] }));
    expect(await withShop(s)).toBe(true);
    expect(await withShop(s)).toBe(true);
    expect(shops(s)).toEqual(["Test shop (not a real business)"]);
    expect(s.calls).toHaveLength(1);

    const prod = setup({ ...LIVE, NODE_ENV: "production", SESSION_SECRET: "test-secret-of-at-least-32-characters" });
    prod.ctx.db.exec("DELETE FROM businesses");
    expect(await withShop(prod)).toBe(false);
    expect(shops(prod)).toEqual([]);

    const left = setup(LIVE);
    left.ctx.db.exec("UPDATE businesses SET unsubscribed_at = '2026-12-02'");
    expect(await withShop(left)).toBe(false);
    expect(shops(left)).toHaveLength(1);
  });

  it("sends nothing without a match, an owner, a key or ALERTS_TEST_TO", async () => {
    const s = setup(LIVE);
    expect(await run(s)).toMatchObject({ ok: false, said: expect.stringContaining("no stored match") });
    insertLawsuit(s.ctx.db, suit("a"));
    expect((await run(setup())).said).toContain("RESEND_API_KEY is not set");
    vi.stubEnv("ALERTS_TEST_TO", "someone-else@placeholder.invalid");
    expect((await run(s)).said).toContain("No business has confirmed");
    vi.stubEnv("ALERTS_TEST_TO", "");
    expect((await run(s)).said).toContain("ALERTS_TEST_TO is not set");
    expect(s.calls).toHaveLength(0);
    expect(emails(s.ctx)).toHaveLength(0);
  });
});
