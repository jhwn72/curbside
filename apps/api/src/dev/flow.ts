// The core owner flow (brief 3, acceptance "onboarding → map → first alert"), driven through
// the same HTTP routes the web app calls. Used by `pnpm record-fixtures` (live, saving every
// provider response) and by test/offline-flow.test.ts (CURBSIDE_FIXTURES=1, network blocked).
//
//   1. POST /v1/onboard/extract       streaming profile from the ramble (Claude), geocoded address
//   2. GET  /v1/map/lawsuits          the OC map
//   3. POST /v1/auth/magic-link       email step (outbox without Resend; dev_link needs CURBSIDE_DEV_LINKS=1)
//   4. GET  /v1/auth/verify           confirm the email, session
//   5. GET  /v1/feed/near-me          matches near the business with "how this applies to you" (Claude)
//   6. first alert                    alert items (matching + applicability) rendered with @curbside/emails
//
// Step 6 calls the matching and email libraries directly because POST /v1/alerts/send-first
// (Jerry's src/alerts) isn't on main yet; switch to that route once it is.
import type { Hono } from "hono";
import { renderAlertEmail, type RenderedEmail } from "@curbside/emails";
import type { AlertItem, BusinessProfile } from "@curbside/shared";
import type { AppContext, AppEnv } from "../context.js";
import { alertItemsFor, type HeldItem } from "../matching/alerts.js";
import { matchBusiness } from "../matching/job.js";

export type FlowStep = { step: string; ok: boolean; detail: string };

export type FlowResult = {
  ok: boolean;
  steps: FlowStep[];
  profile?: BusinessProfile;
  followup_question?: string;
  map_features: number;
  near_me: { record_id: string; score: number; applicability_status: string }[];
  alert?: { items: AlertItem[]; held: HeldItem[]; email?: RenderedEmail };
};

type FinalEvent = {
  type: "final";
  profile: BusinessProfile;
  missing_fields: string[];
  followup_question?: string;
  session_token: string;
};

export type FlowOptions = {
  /** Made-up address for the email step; only goes to the local outbox. */
  email?: string;
  /** Items in the first alert (default 3). */
  alertLimit?: number;
  log?: (msg: string) => void;
};

export async function runOwnerFlow(
  app: Hono<AppEnv>,
  ctx: AppContext,
  ramble: string,
  opts: FlowOptions = {},
): Promise<FlowResult> {
  const log = opts.log ?? (() => {});
  const result: FlowResult = { ok: false, steps: [], map_features: 0, near_me: [] };
  const step = (name: string, ok: boolean, detail: string) => {
    result.steps.push({ step: name, ok, detail });
    log(`  ${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
    return ok;
  };
  const json = { "content-type": "application/json" };

  // 1. Onboarding extraction (NDJSON stream).
  const res = await app.request("/v1/onboard/extract", { method: "POST", headers: json, body: JSON.stringify({ text: ramble }) });
  const lines = (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l) as { type: string; message?: string });
  const partials = lines.filter((l) => l.type === "partial").length;
  const final = lines.find((l) => l.type === "final") as FinalEvent | undefined;
  const error = lines.find((l) => l.type === "error");
  if (!step("onboard/extract", Boolean(final), final ? `${final.profile.name ?? "(no name)"}, ${final.profile.city ?? "?"}; ${partials} partials; geocoded ${final.profile.lat != null}` : `${res.status} ${error?.message ?? "no final event"}`)) return result;
  const { profile, session_token } = final!;
  result.profile = profile;
  result.followup_question = final!.followup_question;
  const auth = { ...json, authorization: `Bearer ${session_token}` };

  // 2. Map.
  const map = await app.request("/v1/map/lawsuits");
  const fc = map.ok ? ((await map.json()) as { features: unknown[] }) : { features: [] };
  result.map_features = fc.features.length;
  if (!step("map/lawsuits", map.ok && fc.features.length > 0, `${map.status}, ${fc.features.length} lawsuits on the map`)) return result;

  // 3-4. Email confirmation.
  const email = opts.email ?? `owner-${profile.id.slice(0, 8)}@example.com`;
  const ml = await app.request("/v1/auth/magic-link", { method: "POST", headers: auth, body: JSON.stringify({ profile_id: profile.id, email }) });
  const mlBody = (await ml.json()) as { status: string; dev_link?: string };
  if (!step("auth/magic-link", ml.status === 202 && Boolean(mlBody.dev_link), `${ml.status} ${mlBody.status}${mlBody.dev_link ? "" : " (no dev_link: set CURBSIDE_DEV_LINKS=1)"}`)) return result;
  const token = new URL(mlBody.dev_link!).searchParams.get("token")!;
  const verify = await app.request(`/v1/auth/verify?token=${encodeURIComponent(token)}`);
  if (!step("auth/verify", verify.ok, `${verify.status}`)) return result;

  // 5. Near me (fills applicability for the top matches).
  const near = await app.request("/v1/feed/near-me", { headers: auth });
  const nearBody = near.ok
    ? ((await near.json()) as { items: { record: { id: string }; score: number; applicability_status: string }[] })
    : { items: [] };
  result.near_me = nearBody.items.map((i) => ({ record_id: i.record.id, score: i.score, applicability_status: i.applicability_status }));
  const ready = result.near_me.filter((i) => i.applicability_status === "ready").length;
  if (!step("feed/near-me", near.ok, `${near.status}, ${result.near_me.length} matches, ${ready} with applicability`)) return result;

  // 6. First alert.
  matchBusiness(ctx.db, profile.id);
  const alert = await alertItemsFor(ctx, profile.id, { tier: "first", limit: opts.alertLimit ?? 3 });
  if (!alert) return (step("first alert", false, "profile not found"), result);
  result.alert = { items: alert.items, held: alert.held };
  if (alert.items.length) {
    const web = ctx.env.PUBLIC_WEB_URL.replace(/\/$/, "");
    result.alert.email = await renderAlertEmail(
      { kind: "first", profile: alert.profile, items: alert.items, unsubscribe_url: `${web}/#/settings`, delete_url: `${web}/#/settings` },
      { dashboardUrl: `${web}/#/map` },
    );
  }
  const heldWhy = alert.held.map((h) => h.reason).join(", ");
  step(
    "first alert",
    true,
    alert.items.length
      ? `"${result.alert.email!.subject}" with ${alert.items.length} item(s)${heldWhy ? `, held: ${heldWhy}` : ""}`
      : `no items over the alert threshold${heldWhy ? ` (held: ${heldWhy})` : ""}`,
  );
  result.ok = result.steps.every((s) => s.ok);
  return result;
}
