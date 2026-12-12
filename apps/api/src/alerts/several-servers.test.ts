// The Vercel demo: several servers, each with its own database, one SESSION_SECRET and one Resend.
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listMigrations, migrate } from "../db/index.js";
import { insertLawsuit } from "../../test/matching-fixtures.js";
import { SESSION_COOKIE, sessionToken } from "../onboarding/session.js";
import { retryUnfinished } from "./dispatch.js";
import { getByKey } from "./outbox.js";
import { businessForToken, getOwner, ownerLinks } from "./owners.js";
import { alertedAt, EMAIL, emails, ID, LIVE, MONDAY, setup, suit } from "./test-helpers.js";

const PRODUCTION = { ...LIVE, NODE_ENV: "production", SESSION_SECRET: "test-secret-of-at-least-32-characters", PUBLIC_WEB_URL: "https://placeholder.invalid" };
const pathOf = (url: string) => new URL(url).pathname;
type Server = ReturnType<typeof setup>;

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Two servers that both have the owner, who confirmed an hour ago. The second one words its text differently if asked. */
function twoServers(otherWords = false): [Server, Server] {
  const servers: [Server, Server] = [setup(PRODUCTION), setup(PRODUCTION)];
  const [a, b] = servers;
  b.deps.fetch = a.deps.fetch;
  for (const { ctx } of servers) {
    insertLawsuit(ctx.db, suit("a"));
    ctx.db.prepare("UPDATE businesses SET email_confirmed_at = ?").run(new Date(MONDAY.getTime() - 3_600_000).toISOString());
  }
  if (otherWords) {
    const write = b.deps.provider.applicabilityFor;
    b.deps.provider.applicabilityFor = async (req, c) => ({ ...(await write(req, c))!, why_it_matters: "[other placeholder words]" });
  }
  return servers;
}

const cookie = ({ ctx }: Server) => `${SESSION_COOKIE}=${sessionToken(ctx.env, ID)}`;
const sendFirst = async (s: Server) => {
  const res = await s.app.request("/v1/alerts/send-first", { method: "POST", body: "{}", headers: { "content-type": "application/json", cookie: cookie(s) } });
  return (await res.json()) as { status: string; html: string };
};

describe("first alert", () => {
  it("has the same key and body on both servers, so Resend delivers one", async () => {
    const [a, b] = twoServers();
    await Promise.all([sendFirst(a), sendFirst(b)]);
    expect(a.calls).toHaveLength(2);
    expect(a.calls[1]).toEqual(a.calls[0]);
    expect(a.calls[0]!.key).toMatch(/^curbside-[0-9a-f]{64}$/);
    expect(a.delivered.size).toBe(1);
  });

  it("with other wording stops for good, and the owner still sees an email", async () => {
    const [a, b] = twoServers(true);
    expect((await sendFirst(a)).status).toBe("sent");
    const second = await sendFirst(b);
    expect(second).toMatchObject({ status: "duplicate", html: expect.stringContaining("[other placeholder words]") });
    expect(await sendFirst(b)).toEqual(second);
    b.later(5);
    await retryUnfinished(b.ctx, b.deps);
    expect(a.calls).toHaveLength(2);
    expect(a.delivered.size).toBe(1);
    // Not recorded as sent: this server only knows that the key was used.
    expect(emails(b.ctx)).toMatchObject([{ status: "outbox", provider_id: null }]);
    expect(alertedAt(b.ctx, "a")).toBeNull();
  });

  it("isn't sent once Resend may have forgotten another server's copy", async () => {
    const [a, b] = twoServers();
    await sendFirst(a);
    b.later(23);
    expect(await sendFirst(b)).toMatchObject({ status: "outbox", html: expect.any(String) });
    expect(a.calls).toHaveLength(1);
  });
});

describe("links from another server", () => {
  it.each(["unsubscribe", "delete"] as const)("%s works where the business is, and is honest where it isn't", async (action) => {
    const [a, b] = twoServers();
    const path = pathOf(ownerLinks(a.ctx, ID)[`${action}_url`]);
    expect(pathOf(ownerLinks(b.ctx, ID)[`${action}_url`])).toBe(path);
    expect(await (await b.app.request(path)).text()).toContain("only counts on the one that answers");
    expect(await (await b.app.request(path, { method: "POST" })).text()).toContain("this server");
    expect(getOwner(a.ctx.db, ID)).toMatchObject({ unsubscribed_at: null }); // the other server can't know

    const c = setup(PRODUCTION);
    c.ctx.db.exec("DELETE FROM businesses");
    for (const init of [{}, { method: "POST" }, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" }]) {
      const res = await c.app.request(path, init);
      expect(res.status).toBe(404);
      expect(await res.text()).toContain("Nothing was changed");
    }
  });

  it("can't be used for the other action, another business or with another secret", () => {
    const { ctx } = setup(PRODUCTION);
    const links = ownerLinks(ctx, ID);
    const token = links.unsubscribe_url.split("/").pop()!;
    expect(businessForToken(ctx, "unsubscribe", token)).toBe(ID);
    expect(businessForToken(ctx, "delete", token)).toBeUndefined();
    const forged = `${Buffer.from("someone-else").toString("base64url")}.${token.split(".")[1]}`;
    for (const bad of [forged, `${token}x`, token.slice(0, -1), ".", "", sessionToken(ctx.env, ID)]) expect(businessForToken(ctx, "unsubscribe", bad)).toBeUndefined();
    ctx.env.SESSION_SECRET = "another-test-secret-of-32-characters-or-more";
    expect(businessForToken(ctx, "unsubscribe", token)).toBeUndefined();
  });

  it("delete clears this browser's own session and profile copy, not somebody else's", async () => {
    for (const [pid, cleared] of [[ID, true], ["someone-else", false]] as const) {
      const { ctx, app } = setup(PRODUCTION);
      const res = await app.request(pathOf(ownerLinks(ctx, ID).delete_url), { method: "POST", headers: { cookie: `${SESSION_COOKIE}=${sessionToken(ctx.env, pid)}` } });
      const set = res.headers.getSetCookie().join("\n");
      expect(/curbside_profile=;/.test(set) && /curbside_session=;/.test(set)).toBe(cleared);
    }
  });
});

describe("an existing database", () => {
  it("keeps the key an email may already have been sent with, and its old links", () => {
    const db = new Database(":memory:");
    migrate(db, listMigrations().filter((m) => m.id !== "alerts/002_idempotency_key.sql"));
    db.prepare("INSERT INTO businesses (id, profile) VALUES (?, '{}')").run(ID);
    db.prepare("INSERT INTO emails (id, business_id, kind, to_email, subject, html, text) VALUES ('old-email', ?, 'first', ?, 's', 'h', 't')").run(ID, EMAIL);
    db.prepare("INSERT INTO alert_deliveries (email_id, business_id, dedupe_key, unsubscribe_url, attempts) VALUES ('old-email', ?, 'first:x', 'u', 1)").run(ID);
    db.prepare("INSERT INTO alert_tokens VALUES (?, 'old-unsubscribe', 'old-delete')").run(ID);
    expect(migrate(db)).toEqual(["alerts/002_idempotency_key.sql"]);
    expect(getByKey(db, "first:x")).toMatchObject({ idempotency_key: "old-email", held: null });
    const ctx = { ...setup(PRODUCTION).ctx, db };
    expect(businessForToken(ctx, "unsubscribe", "old-unsubscribe")).toBe(ID);
    expect(businessForToken(ctx, "delete", "old-unsubscribe")).toBeUndefined();
  });

  it("without SESSION_SECRET uses links stored in the database", () => {
    const { ctx } = setup();
    ctx.env.SESSION_SECRET = undefined;
    const links = ownerLinks(ctx, ID);
    expect(ownerLinks(ctx, ID)).toEqual(links);
    const token = links.delete_url.split("/").pop()!;
    expect(businessForToken(ctx, "delete", token)).toBe(ID);
    expect(businessForToken(ctx, "unsubscribe", token)).toBeUndefined();
  });
});
