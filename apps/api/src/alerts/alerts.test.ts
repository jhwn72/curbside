import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { placeholderInput } from "./emails.ts";
import { createOutbox } from "./outbox.ts";
import { createAlertRoutes } from "./routes.ts";
import { dedupeKey, resendFromEnv, sendAlert } from "./send.ts";

const recipient = { email: "owner@placeholder.invalid", confirmed: true, instant: true, weekly: true };
const start = new Date("2026-12-14T18:00:00Z");
const hoursLater = (h: number) => new Date(start.getTime() + h * 3_600_000);

/** A stand-in for Resend that answers with the given statuses in turn. "drop" means no answer. */
function setup(...answers: (number | "drop")[]) {
  const calls: { key: string; body: any }[] = [];
  const clock = { now: start };
  const fakeFetch = (async (_url: string, init: RequestInit) => {
    calls.push({ key: (init.headers as Record<string, string>)["Idempotency-Key"], body: JSON.parse(init.body as string) });
    const answer = answers.shift() ?? 200;
    if (answer === "drop") throw new Error("network down");
    return new Response("{}", { status: answer });
  }) as typeof fetch;
  const outbox = createOutbox(new DatabaseSync(":memory:"));
  const deps = { outbox, resend: { apiKey: "test", from: "a@b.c", fetch: fakeFetch }, now: () => clock.now };
  return { calls, clock, deps, outbox };
}

test("the same event twice sends one email", async () => {
  const { calls, deps } = setup();
  assert.equal((await sendAlert(placeholderInput("first"), recipient, deps)).status, "sent");
  assert.equal((await sendAlert(placeholderInput("first"), recipient, deps)).status, "duplicate");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].body.text && calls[0].body.headers["List-Unsubscribe"]);
});

test("a refused send retries, and a lost answer retries with the same key and content", async () => {
  const { calls, deps } = setup(429, "drop", 200);
  assert.equal((await sendAlert(placeholderInput("first"), recipient, deps)).status, "retry_later");
  assert.equal((await sendAlert(placeholderInput("first"), recipient, deps)).status, "retry_later");
  assert.equal((await sendAlert(placeholderInput("first"), recipient, deps)).status, "sent");
  assert.equal(new Set(calls.map((c) => c.key)).size, 1);
  assert.deepEqual(calls[2].body, calls[0].body);
});

test("a lost answer is not resent after Resend forgets the key", async () => {
  const { calls, clock, deps } = setup("drop");
  await sendAlert(placeholderInput("first"), recipient, deps);
  clock.now = hoursLater(24);
  assert.equal((await sendAlert(placeholderInput("first"), recipient, deps)).status, "needs_review");
  assert.equal(calls.length, 1);
});

test("instant alerts: one a day, and never the same record again", async () => {
  const { calls, clock, deps } = setup();
  const input = placeholderInput("instant");
  await sendAlert(input, recipient, deps);
  clock.now = hoursLater(24);
  assert.equal((await sendAlert(input, recipient, deps)).status, "skipped");
  const [item] = structuredClone(input.items);
  item.record.id = item.applicability.record_id = "placeholder-new";
  assert.equal((await sendAlert({ ...input, items: [...input.items, item] }, recipient, deps)).status, "sent");
  assert.equal(calls.length, 2);
  item.record.id = item.applicability.record_id = "placeholder-newer";
  assert.equal((await sendAlert({ ...input, items: [item] }, recipient, deps)).status, "duplicate");
});

test("records from a refused email can go out the next day", async () => {
  const { clock, deps } = setup(422);
  await sendAlert(placeholderInput("instant"), recipient, deps);
  clock.now = hoursLater(24);
  assert.equal((await sendAlert(placeholderInput("instant"), recipient, deps)).status, "sent");
});

test("keys use Pacific days and weeks", () => {
  assert.equal(dedupeKey("instant", "b", new Date("2026-12-15T07:30:00Z")), "instant:b:2026-12-14");
  assert.equal(dedupeKey("weekly", "b", new Date("2026-12-21T07:30:00Z")), "weekly:b:2026-12-14");
});

test("unconfirmed or opted-out owners and broken product rules send nothing", async () => {
  const { calls, deps } = setup();
  const input = placeholderInput("weekly");
  assert.equal((await sendAlert(input, { ...recipient, confirmed: false }, deps)).status, "skipped");
  assert.equal((await sendAlert(input, { ...recipient, weekly: false }, deps)).status, "skipped");
  input.items[0].applicability.why_it_matters = "You will be sued.";
  assert.equal((await sendAlert(input, recipient, deps)).status, "rejected");
  assert.equal(calls.length, 0);
});

test("no key or fixture mode means outbox, and /dev/outbox shows the email", async () => {
  assert.equal(resendFromEnv({}), undefined);
  assert.equal(resendFromEnv({ RESEND_API_KEY: "test", CURBSIDE_FIXTURES: "1" }), undefined);
  const { outbox } = setup();
  const loadAlert = async (kind: "first" | "instant" | "weekly") => ({ input: placeholderInput(kind), recipient });
  const routes = createAlertRoutes({ outbox, loadAlert, devOutbox: true });
  const get = (path: string, method = "GET") => routes(new Request(`http://localhost${path}`, { method }));
  assert.equal((await (await get("/v1/alerts/send-first", "POST")).json()).status, "outbox");
  assert.match(await (await get("/dev/outbox")).text(), /owner@placeholder\.invalid/);
  assert.equal(outbox.list().length, 1);
  assert.equal((await get("/v1/alerts/preview?kind=weekly")).status, 200);
  const production = createAlertRoutes({ outbox, loadAlert, devOutbox: false });
  assert.equal((await production(new Request("http://localhost/dev/outbox"))).status, 404);
  outbox.deleteForBusiness("placeholder-business");
  assert.equal(outbox.list().length, 0);
});
