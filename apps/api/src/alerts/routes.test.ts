import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testContext } from "../../test/helpers.js";
import { insertLawsuit } from "../../test/matching-fixtures.js";
import { createApp } from "../app.js";
import type { AppContext } from "../context.js";
import { discoverModules } from "../modules.js";
import { sendMagicLink } from "../onboarding/mailer.js";
import { sessionToken } from "../onboarding/session.js";
import { getOwner, ownerLinks } from "./owners.js";
import { sendAlert } from "./send.js";
import { alertedAt, EMAIL, emails, first, ID, LIVE, MONDAY, setup, suit } from "./test-helpers.js";

beforeEach(() => {
  vi.stubEnv("ALERTS_TEST_TO", EMAIL);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** What the web app sends: an empty JSON body and the session cookie. */
const signedIn = (ctx: AppContext, id = ID) => ({
  method: "POST",
  body: "{}",
  headers: { "content-type": "application/json", cookie: `curbside_session=${sessionToken(ctx.env, id)}` },
});
const sendFirst = async (s: ReturnType<typeof setup>, init: RequestInit = signedIn(s.ctx)) => {
  const res = await s.app.request("/v1/alerts/send-first", init);
  return { code: res.status, body: (await res.json()) as Record<string, string> };
};

it("the real server starts with this module and serves it", async () => {
  const ctx = testContext();
  const app = createApp(ctx, await discoverModules());
  const health = (await (await app.request("/health")).json()) as { modules: string[] };
  expect(health.modules).toContain("alerts");
  expect((await app.request("/dev/outbox")).status).toBe(200);
  expect((await app.request("/v1/alerts/send-first", { method: "POST" })).status).toBe(401);
});

describe("POST /v1/alerts/send-first", () => {
  it("returns the email, then the same stored email as a duplicate", async () => {
    const s = setup(LIVE);
    insertLawsuit(s.ctx.db, suit("a"));
    const one = await sendFirst(s);
    expect(one).toMatchObject({ code: 200, body: { status: "sent", subject: expect.any(String), html: expect.stringContaining("/#/map"), text: expect.any(String) } });
    expect(await sendFirst(s)).toEqual({ code: 200, body: { ...one.body, status: "duplicate" } });
    expect(s.calls).toHaveLength(1);
  });

  it("answers two requests at once with the same email", async () => {
    const s = setup(LIVE);
    insertLawsuit(s.ctx.db, suit("a"));
    const [one, two] = await Promise.all([sendFirst(s), sendFirst(s)]);
    expect(one!.body.html).toBe(two!.body.html);
    expect(s.calls).toHaveLength(1);
    expect(s.explained).toHaveLength(1);
  });

  it("says outbox for an email that is saved but not delivered yet", async () => {
    expect((await sendFirst(setup())).body.status).toBe("outbox");
    expect((await sendFirst(setup(LIVE, 500))).body).toMatchObject({ status: "outbox", html: expect.any(String) });
  });

  it("answers 404 only when there is nothing to send yet", async () => {
    const s = setup(LIVE);
    s.unexplained.add("a");
    insertLawsuit(s.ctx.db, suit("a"));
    expect(await sendFirst(s)).toMatchObject({ code: 404, body: { error: "not_ready" } });
    expect((await sendFirst(s, { method: "POST" })).code).toBe(401);
    expect((await sendFirst(s, signedIn(s.ctx, "unknown"))).code).toBe(401);
    s.ctx.db.exec("UPDATE businesses SET email_confirmed_at = NULL");
    expect(await sendFirst(s)).toEqual({ code: 409, body: { error: "email_not_confirmed" } });
  });

  it("in production ignores ?business_id= and needs the signed session", async () => {
    const s = setup({ ...LIVE, NODE_ENV: "production", SESSION_SECRET: "test-secret-of-at-least-32-characters" });
    expect((await s.app.request(`/v1/alerts/send-first?business_id=${ID}`, { method: "POST" })).status).toBe(401);
    expect((await s.app.request(`/v1/alerts/preview?kind=weekly&business_id=${ID}`)).status).toBe(401);
    expect((await sendFirst(s)).body.status).toBe("sent");
  });
});

it("preview saves no email and marks nothing as alerted", async () => {
  const { ctx, app } = setup(LIVE);
  insertLawsuit(ctx.db, suit("a"));
  for (const kind of ["instant", "weekly"]) {
    const res = await app.request(`/v1/alerts/preview?kind=${kind}&business_id=${ID}`);
    expect(await res.text()).toContain("placeholder.invalid/a");
  }
  expect(emails(ctx)).toHaveLength(0);
  expect(alertedAt(ctx, "a")).toBeNull();
  expect((await app.request(`/v1/alerts/preview?kind=first&business_id=${ID}`)).status).toBe(400);
});

describe("/dev/outbox", () => {
  it("lists alerts and sign-in emails, escaped and script-free", async () => {
    const { ctx, deps, app } = setup();
    await sendAlert(ctx, first(), deps);
    const { id } = emails(ctx)[0]!;
    ctx.db.prepare("UPDATE emails SET subject = '<script>x</script>', text = '<b>text</b>'").run();
    await sendMagicLink(ctx, { businessId: ID, to: EMAIL, link: "https://placeholder.invalid/verify", lang: "en" });
    for (const path of ["/dev/outbox", `/dev/outbox/${id}`]) {
      const res = await app.request(path);
      const html = await res.text();
      expect(html).toContain("&#60;script&#62;");
      expect(html).not.toMatch(/<script|<b>/);
      expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    }
    expect(await (await app.request("/dev/outbox")).text()).toContain("magic_link");
    const link = emails(ctx).find((e) => e.kind === "magic_link")!;
    expect(await (await app.request(`/dev/outbox/${link.id}?format=text`)).text()).toContain("https://placeholder.invalid/verify");
    expect((await app.request(`/dev/outbox/${id}?format=html`)).headers.get("content-security-policy")).toContain("sandbox");
    expect((await app.request("/dev/outbox/unknown")).status).toBe(404);
  });

  it("doesn't exist in production", async () => {
    const { ctx, deps, app } = setup({ NODE_ENV: "production" });
    await sendAlert(ctx, first(), deps);
    for (const path of ["/dev/outbox", `/dev/outbox/${emails(ctx)[0]!.id}`]) expect((await app.request(path)).status).toBe(404);
  });
});

describe("email links", () => {
  const pathOf = (url: string) => new URL(url).pathname;

  it("change nothing until the button is pressed", async () => {
    const { ctx, app } = setup();
    const links = ownerLinks(ctx, ID);
    expect(links.unsubscribe_url).toMatch(/^http:\/\/localhost:5173\/v1\/alerts\/unsubscribe\/[\w-]+\.[\w-]{43}$/);
    for (const url of [links.unsubscribe_url, links.delete_url]) {
      const res = await app.request(pathOf(url));
      expect(await res.text()).toContain('<form method="post">');
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    }
    expect(getOwner(ctx.db, ID)).toMatchObject({ unsubscribed_at: null });
  });

  it("unsubscribe works from the page and from a mail app's one-click post", async () => {
    const { ctx, app, later } = setup();
    const path = pathOf(ownerLinks(ctx, ID).unsubscribe_url);
    const oneClick = await app.request(path, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click",
    });
    expect([oneClick.status, await oneClick.text()]).toEqual([200, ""]);
    later(1);
    expect(await (await app.request(path, { method: "POST" })).text()).toContain("unsubscribed");
    expect(getOwner(ctx.db, ID)!.unsubscribed_at).toBe(MONDAY.toISOString());
  });

  it("still says unsubscribed when the form that came with it is broken", async () => {
    const { ctx, app } = setup();
    const res = await app.request(pathOf(ownerLinks(ctx, ID).unsubscribe_url), {
      method: "POST", headers: { "content-type": "multipart/form-data; boundary=x" }, body: "not a form",
    });
    expect(res.status).toBe(200);
    expect(getOwner(ctx.db, ID)!.unsubscribed_at).not.toBeNull();
  });

  it("delete removes everything, and the unsubscribe token can't do it", async () => {
    const { ctx, deps, app } = setup();
    insertLawsuit(ctx.db, suit("a"));
    await sendAlert(ctx, first(), deps);
    const links = ownerLinks(ctx, ID);
    const path = pathOf(links.delete_url);
    expect((await app.request(pathOf(links.unsubscribe_url).replace("unsubscribe", "delete"), { method: "POST" })).status).toBe(404);
    expect((await app.request(path, { method: "POST" })).status).toBe(200);
    for (const table of ["businesses", "emails", "matches", "alert_deliveries", "alert_email_records", "alert_tokens"]) {
      expect(ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
    expect((await app.request(path, { method: "POST" })).status).toBe(404);
  });
});
