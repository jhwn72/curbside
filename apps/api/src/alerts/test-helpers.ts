// Test-only. Records and businesses are the [placeholders] from packages/emails, reshaped into
// database rows so the matching code scores them. Nothing here is a real or made-up suit.
import type { BusinessProfile, LawsuitRecord, RuleChange } from "@curbside/shared";
import { testContext } from "../../test/helpers.js";
import { insertBusiness } from "../../test/matching-fixtures.js";
import { createApp } from "../app.js";
import type { AppContext } from "../context.js";
import type { ApplicabilityProvider } from "../matching/applicability.js";
import { placeholderInput } from "./emails.js";
import { alertRoutes } from "./routes.js";
import type { AlertDeps } from "./send.js";

export const ID = "placeholder-business";
export const EMAIL = "owner@placeholder.invalid";
export const MONDAY = new Date("2026-12-14T18:00:00Z"); // 10am Pacific
export const LIVE = { RESEND_API_KEY: "test-key", EMAIL_FROM: "alerts@placeholder.invalid" };
const HOME = { lat: 33.7, lng: -117.9 };
export const milesNorth = (miles: number) => ({ lat: HOME.lat + miles / 69.1, lng: HOME.lng });

export const alertOf = (kind: "first" | "instant" | "weekly") => ({ input: placeholderInput(kind) });
export const first = () => alertOf("first");

/** A close match by default: same type, half a mile away, cites parking. */
export const suit = (id: string, over: Partial<LawsuitRecord> = {}): LawsuitRecord => ({
  ...(placeholderInput("instant").items[0]!.record as LawsuitRecord),
  id, business_type: "restaurant", issues: ["parking"], location_precision: "address", ...milesNorth(0.5),
  court: undefined, case_number: undefined, confidence: 0.9, first_seen: MONDAY.toISOString(), last_seen: MONDAY.toISOString(),
  sources: [{ title: "[source title]", url: `https://placeholder.invalid/${id}`, publisher: "[publisher]" }],
  ...over,
});

export const rule = (id: string, over: Partial<RuleChange> = {}): RuleChange => ({
  ...(placeholderInput("instant").items[1]!.record as RuleChange),
  id, title: `[rule title ${id}]`, jurisdiction: "california", affects_business_types: ["restaurant"], affects_features: ["parking"], confidence: 0.9,
  ...over,
});

export function addOwner(ctx: AppContext, id = ID, email = EMAIL, over: Partial<BusinessProfile> = {}) {
  insertBusiness(ctx.db, {
    ...placeholderInput("first").profile, id, business_type: "restaurant", ...HOME, facility: { customer_parking: { has_lot: true } }, ...over,
  });
  ctx.db.prepare("UPDATE businesses SET email = ?, email_confirmed_at = ?, created_at = ? WHERE id = ?").run(email, "2026-12-01T00:00:00Z", "2026-12-01T00:00:00Z", id);
}

/**
 * A server with one confirmed owner, a clock, and a stand-in for Resend that answers with the given
 * statuses in turn ("timeout" = no answer). Like Resend, it delivers each idempotency key once, and
 * answers 409 when the key comes back with another body.
 */
export function setup(env: Record<string, string> = {}, ...answers: (number | "timeout" | [status: number, name: string])[]) {
  const ctx = testContext(env);
  const clock = { now: MONDAY };
  const calls: { key: string; body: any }[] = [];
  const delivered = new Map<string, string>();
  const explained: string[] = [];
  const unexplained = new Set<string>();
  const provider: ApplicabilityProvider = {
    async applicabilityFor({ record }) {
      explained.push(record.id);
      if (unexplained.has(record.id)) throw new Error("no explanation in this test");
      return { ...placeholderInput("instant").items[0]!.applicability, record_id: record.id };
    },
  };
  const deps = {
    provider,
    now: () => clock.now,
    fetch: (async (_url: string, init: RequestInit) => {
      const key = (init.headers as Record<string, string>)["Idempotency-Key"]!;
      calls.push({ key, body: JSON.parse(init.body as string) });
      await new Promise((resolve) => setImmediate(resolve));
      const answer = answers.shift() ?? 200;
      if (answer === "timeout") throw new DOMException("timed out", "TimeoutError");
      // The real message can repeat an address, so a test can check that it's never kept.
      if (Array.isArray(answer)) return new Response(JSON.stringify({ name: answer[1], message: `[message] ${EMAIL}` }), { status: answer[0] });
      if (answer !== 200) return new Response("{}", { status: answer });
      const body = init.body as string;
      if ((delivered.get(key) ?? body) !== body) return new Response(JSON.stringify({ name: "invalid_idempotent_request" }), { status: 409 });
      delivered.set(key, body);
      return new Response(JSON.stringify({ id: "resend-id" }));
    }) as typeof fetch,
  } satisfies AlertDeps;
  addOwner(ctx);
  const app = createApp(ctx, [{ name: "alerts", router: alertRoutes(deps) }]);
  const later = (hours: number) => void (clock.now = new Date(clock.now.getTime() + hours * 3_600_000));
  return { ctx, clock, calls, delivered, explained, unexplained, deps, app, later };
}

export type EmailRow = { id: string; kind: string; status: string; html: string; to_email: string; provider_id: string | null; error: string | null };
export const emails = (ctx: AppContext) => ctx.db.prepare("SELECT * FROM emails ORDER BY created_at").all() as EmailRow[];
export const alertedAt = (ctx: AppContext, id: string) =>
  (ctx.db.prepare("SELECT alerted_at FROM matches WHERE record_id = ?").get(id) as { alerted_at: string | null }).alerted_at;
