// Who gets an alert now. The jobs can run as often as they like: every email has a once-only key.
import type { AppContext } from "../context.js";
import { buildAlert } from "./build.js";
import { logError } from "./log.js";
import { listUnfinished, needsReview } from "./outbox.js";
import { confirmedOwners, getOwner } from "./owners.js";
import { clock, deliver, precheck, sendAlert, type AlertDeps, type SendResult } from "./send.js";
import { dedupeKey, weeklyIsDue, type AlertKind } from "./time.js";

const MINUTE = 60_000;

/** The web app and the job can ask for the same first alert at once. Sharing the work avoids paying for its text twice. */
const running = new WeakMap<AppContext["db"], Map<string, Promise<SendResult>>>();

/** Builds and sends one alert. Text is only written once every free check has passed. */
export function alertOwner(ctx: AppContext, businessId: string, kind: AlertKind, deps: AlertDeps = {}): Promise<SendResult> {
  const jobs = running.get(ctx.db) ?? new Map<string, Promise<SendResult>>();
  running.set(ctx.db, jobs);
  const key = `${kind}:${businessId}`;
  const current = jobs.get(key) ?? buildAndSend(ctx, businessId, kind, deps).finally(() => jobs.delete(key));
  jobs.set(key, current);
  return current;
}

async function buildAndSend(ctx: AppContext, businessId: string, kind: AlertKind, deps: AlertDeps): Promise<SendResult> {
  const check = precheck(ctx, businessId, kind, clock(deps));
  if (check) return "skip" in check ? { status: "skipped", reason: check.skip } : deliver(ctx, check.existing.id, deps);
  const alert = await buildAlert(ctx, getOwner(ctx.db, businessId)!, kind, deps);
  if (!alert.input.items.length) {
    if (kind === "instant") return { status: alert.withheld ? "not_ready" : "skipped", reason: "nothing new to send" };
    // The empty templates say nothing matched, which isn't true here.
    if (alert.withheld) return { status: "not_ready", reason: "records matched, but none has an explanation that can be sent" };
  }
  return sendAlert(ctx, alert, deps);
}

export type DispatchResults = Map<string, SendResult["status"] | "error">;
/** Business -> when to look again, after an alert that couldn't be written. Saves repeating paid calls every minute. */
type Pauses = Map<string, number>;

async function dispatch(ctx: AppContext, kind: AlertKind, deps: AlertDeps, pauses: Pauses = new Map()): Promise<DispatchResults> {
  const results: DispatchResults = new Map();
  for (const { id } of confirmedOwners(ctx.db)) {
    const now = clock(deps);
    if ((pauses.get(id) ?? 0) > now.getTime() || precheck(ctx, id, kind, now)) continue;
    let status: SendResult["status"] | "error" = "error";
    try {
      const result = await alertOwner(ctx, id, kind, deps);
      if (result.status === "rejected") logError(`${kind} alert for business ${id} was blocked`, new Error(result.reason));
      status = result.status;
    } catch (error) {
      logError(`${kind} alert for business ${id}`, error);
    }
    if (["error", "rejected", "not_ready"].includes(status)) pauses.set(id, now.getTime() + 15 * MINUTE);
    results.set(id, status);
  }
  return results;
}

/** Confirmed owners who never had a first alert, in case the web app didn't ask for it. */
export const dispatchFirst = (ctx: AppContext, deps: AlertDeps = {}, pauses?: Pauses) => dispatch(ctx, "first", deps, pauses);

/** One email per business per Pacific day, with everything new that closely matches. */
export const dispatchInstant = (ctx: AppContext, deps: AlertDeps = {}) => dispatch(ctx, "instant", deps);

/** Does nothing except on Monday from 8am Pacific. */
export const dispatchWeekly = async (ctx: AppContext, deps: AlertDeps = {}): Promise<DispatchResults> =>
  weeklyIsDue(clock(deps)) ? dispatch(ctx, "weekly", deps) : new Map();

/**
 * Tries unfinished emails again, waiting twice as long each time: 1 minute, 2, 4 and so on.
 * When Resend gave a lasting refusal, such as an unverified domain or a full quota, it waits a day.
 */
export async function retryUnfinished(ctx: AppContext, deps: AlertDeps = {}) {
  for (const email of listUnfinished(ctx.db)) {
    const now = clock(deps);
    const waited = email.last_attempt_at ? now.getTime() - Date.parse(email.last_attempt_at) : Infinity;
    const wait = email.held === "refused" ? 24 * 60 * MINUTE : MINUTE * 2 ** (email.attempts - 1);
    // Records from an older refused email are picked up by the next new one instead.
    const stale = email.state === "failed" && email.dedupe_key !== dedupeKey(email.kind, email.business_id, now);
    if (stale || needsReview(email, now) || waited < wait) continue;
    try {
      await deliver(ctx, email.id, deps);
    } catch (error) {
      logError(`retrying email ${email.id}`, error);
    }
  }
}

/**
 * Every minute: retries and first alerts. Every 15 minutes: instant and weekly.
 * The first run waits a minute, so the matching job has scored the records by then.
 */
export function startJobs(ctx: AppContext, deps: AlertDeps = {}): () => void {
  const pauses: Pauses = new Map();
  const everyMinute = [retryUnfinished, (c: AppContext, d: AlertDeps) => dispatchFirst(c, d, pauses)];
  let minute = 0;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    for (const job of minute++ % 15 === 0 ? [...everyMinute, dispatchInstant, dispatchWeekly] : everyMinute) {
      await job(ctx, deps).catch((error: unknown) => logError("job", error));
    }
    busy = false;
  };
  const timer = setInterval(() => void tick(), MINUTE);
  timer.unref();
  return () => clearInterval(timer);
}
