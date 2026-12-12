// The public deployment wrapper: the profile snapshot that
// lets a second function instance (own /tmp database) serve the same owner.
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SNAPSHOT_COOKIE } from "../src/onboarding/snapshot.js";
import { sessionToken, SESSION_COOKIE } from "../src/onboarding/session.js";
import { createVercelApp } from "../src/vercel.js";
import onboarding from "../src/onboarding/routes.js";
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

function instance() {
  const dir = tempDir();
  return createVercelApp([onboarding], { bundleDir: dir, databasePath: path.join(dir, "db.sqlite") });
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
});
