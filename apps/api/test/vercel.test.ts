// The public deployment wrapper: the profile snapshot that
// lets a second function instance (own /tmp database) serve the same owner.
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SNAPSHOT_COOKIE } from "../src/onboarding/snapshot.js";
import { sessionToken, SESSION_COOKIE } from "../src/onboarding/session.js";
import { createVercelApp } from "../src/vercel.js";
import onboarding from "../src/onboarding/routes.js";
import { Hono } from "hono";
import { defineModule, type AppEnv } from "../src/modules.js";
import { tempDir } from "./helpers.js";
import { insertBusiness, profile } from "./matching-fixtures.js";

const SECRET = "test-secret-for-the-vercel-wrapper-0123456789";
let saved: string | undefined;
beforeAll(() => {
  saved = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = SECRET;
});
afterAll(() => {
  if (saved === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = saved;
});

function instance(extra: Parameters<typeof createVercelApp>[0] = []) {
  const dir = tempDir();
  return createVercelApp([...extra, onboarding], { bundleDir: dir, databasePath: path.join(dir, "db.sqlite") });
}

const cookieValue = (res: Response, name: string) =>
  res.headers.getSetCookie().find((l) => l.startsWith(`${name}=`))?.split(";")[0]?.slice(name.length + 1);

describe("profile snapshot across instances", () => {
  it("restores the owner's profile on an instance that never saw it", async () => {
    const a = instance();
    const b = instance();
    const p = profile({ id: "biz-snap-1" });
    insertBusiness(a.ctx.db, p);
    const session = sessionToken(a.ctx.env, p.id);

    const first = await a.app.request("/v1/profile", { headers: { cookie: `${SESSION_COOKIE}=${session}` } });
    expect(first.status).toBe(200);
    const snap = cookieValue(first, SNAPSHOT_COOKIE);
    expect(snap).toBeTruthy();
    expect(snap!.length).toBeLessThan(3800);
    expect(first.headers.getSetCookie().join("\n")).toMatch(/HttpOnly/);

    const without = await b.app.request("/v1/profile", { headers: { cookie: `${SESSION_COOKIE}=${session}` } });
    expect(without.status).toBe(404);

    const withSnap = await b.app.request("/v1/profile", {
      headers: { cookie: `${SESSION_COOKIE}=${session}; ${SNAPSHOT_COOKIE}=${snap}` },
    });
    expect(withSnap.status).toBe(200);
    expect(((await withSnap.json()) as { profile: { id: string } }).profile.id).toBe(p.id);
  });

  it("ignores a snapshot that was tampered with or belongs to another profile", async () => {
    const a = instance();
    const b = instance();
    const p = profile({ id: "biz-snap-2" });
    insertBusiness(a.ctx.db, p);
    const res = await a.app.request("/v1/profile", { headers: { cookie: `${SESSION_COOKIE}=${sessionToken(a.ctx.env, p.id)}` } });
    const snap = cookieValue(res, SNAPSHOT_COOKIE)!;

    const otherSession = sessionToken(b.ctx.env, "biz-someone-else");
    const other = await b.app.request("/v1/profile", { headers: { cookie: `${SESSION_COOKIE}=${otherSession}; ${SNAPSHOT_COOKIE}=${snap}` } });
    expect(other.status).toBe(404);

    const forged = snap.replace(/.$/, (ch) => (ch === "A" ? "B" : "A"));
    const bad = await b.app.request("/v1/profile", {
      headers: { cookie: `${SESSION_COOKIE}=${sessionToken(b.ctx.env, p.id)}; ${SNAPSHOT_COOKIE}=${forged}` },
    });
    expect(bad.status).toBe(404);
  });

  it("hides dev routes and keeps responses free of dev links in production", async () => {
    const a = instance();
    const res = await a.app.request("/dev/usage");
    expect(res.status).toBe(404);
    expect(a.ctx.env.NODE_ENV).toBe("production");
  });

  it("lets POST /v1/auth/session right after extract work on another instance", async () => {
    const p = profile({ id: "biz-snap-3" });
    // Stands in for the real extract route: saves the profile, then streams a final event with the session token.
    const fakeExtract = defineModule({
      name: "fake-extract",
      router: new Hono<AppEnv>().post("/v1/onboard/extract", (c) => {
        insertBusiness(c.get("ctx").db, p);
        const token = sessionToken(c.get("ctx").env, p.id);
        return c.body(`{"type":"start","profile_id":"${p.id}"}\n{"type":"final","session_token":"${token}"}\n`, 200, {
          "Content-Type": "application/x-ndjson; charset=UTF-8",
        });
      }),
    });
    const a = instance([fakeExtract]);
    const b = instance();

    const lines = (await (await a.app.request("/v1/onboard/extract", { method: "POST" })).text()).trim().split("\n");
    expect(JSON.parse(lines[0]!).type).toBe("start");
    const final = JSON.parse(lines[1]!) as { session_token: string };

    const res = await b.app.request("/v1/auth/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ session_token: final.session_token }),
    });
    expect(res.status).toBe(204);
    const session = cookieValue(res, SESSION_COOKIE)!;
    expect(session.length).toBeLessThan(400); // the cookie session stays small
    const profileRes = await b.app.request("/v1/profile", { headers: { cookie: `${SESSION_COOKIE}=${session}` } });
    expect(profileRes.status).toBe(200);

    // A plain token (no snapshot) on a third instance still gets the honest 404.
    const c = instance();
    const plain = await c.app.request("/v1/auth/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ session_token: sessionToken(c.ctx.env, p.id) }),
    });
    expect(plain.status).toBe(404);
  });

  it("verifies a magic link on an instance that never saw the request, once per instance", async () => {
    const a = instance();
    const b = instance();
    const p = profile({ id: "biz-snap-4" });
    insertBusiness(a.ctx.db, p);
    const session = sessionToken(a.ctx.env, p.id);
    const sent = await a.app.request("/v1/auth/magic-link", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${session}` },
      body: JSON.stringify({ profile_id: p.id, email: "Owner@Example.com" }),
    });
    expect(sent.status).toBe(202);
    const sentBody = (await sent.json()) as Record<string, unknown>;
    expect(sentBody.dev_link).toBeUndefined(); // never a link in the response
    const mail = a.ctx.db.prepare("SELECT text FROM emails WHERE kind = 'magic_link'").get() as { text: string };
    const link = new URL(mail.text.match(/https?:\/\/\S+\/v1\/auth\/verify\?token=[^\s)]+/)![0]);
    const verifyPath = `${link.pathname}${link.search}`;

    const ok = await b.app.request(verifyPath, { headers: { accept: "application/json" } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ email: "owner@example.com", email_confirmed: true });
    expect(cookieValue(ok, SNAPSHOT_COOKIE)).toBeTruthy();

    const again = await b.app.request(verifyPath, { headers: { accept: "application/json" } });
    expect(again.status).toBe(400);

    // A forged address inside the token breaks the signature.
    const [body, mac] = link.searchParams.get("token")!.split(".");
    const payload = JSON.parse(Buffer.from(body!, "base64url").toString("utf8"));
    const forged = `${Buffer.from(JSON.stringify({ ...payload, email: "x@example.com" })).toString("base64url")}.${mac}`;
    const c = instance();
    const bad = await c.app.request(`/v1/auth/verify?token=${encodeURIComponent(forged)}`, { headers: { accept: "application/json" } });
    expect(bad.status).toBe(400);
  });

  it("refuses a magic link whose address another profile on this instance already has", async () => {
    const a = instance();
    const b = instance();
    const p = profile({ id: "biz-snap-5" });
    insertBusiness(a.ctx.db, p);
    insertBusiness(b.ctx.db, profile({ id: "biz-snap-6" }));
    b.ctx.db.prepare("UPDATE businesses SET email = 'taken@example.com', email_confirmed_at = '2026-01-01T00:00:00Z' WHERE id = 'biz-snap-6'").run();
    await a.app.request("/v1/auth/magic-link", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${sessionToken(a.ctx.env, p.id)}` },
      body: JSON.stringify({ profile_id: p.id, email: "taken@example.com" }),
    });
    const mail = a.ctx.db.prepare("SELECT text FROM emails WHERE kind = 'magic_link'").get() as { text: string };
    const link = new URL(mail.text.match(/https?:\/\/\S+\/v1\/auth\/verify\?token=[^\s)]+/)![0]);
    const res = await b.app.request(`${link.pathname}${link.search}`, { headers: { accept: "application/json" } });
    expect(res.status).toBe(409);
    const owner = b.ctx.db.prepare("SELECT id FROM businesses WHERE email = 'taken@example.com'").all();
    expect(owner).toEqual([{ id: "biz-snap-6" }]);
  });
});
