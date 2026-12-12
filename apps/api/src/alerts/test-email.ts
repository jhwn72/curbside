// Sends one real email to ALERTS_TEST_TO, to check delivery by hand. Steps are in README.md.
//   pnpm --filter @curbside/api script src/alerts/test-email.ts
// It sends the first alert of the business that confirmed that address, so it uses real stored
// matches and the same code as the app. Run it again to see that nothing goes out twice.
import { pathToFileURL } from "node:url";
import { WEEKLY_SUMMARY_THRESHOLD } from "@curbside/shared";
import { createContext, type AppContext } from "../context.js";
import { loadEnv } from "../env.js";
import { getMatchesFor, matchBusiness } from "../matching/job.js";
import { alertOwner } from "./dispatch.js";
import { getByKey, reopenSaved } from "./outbox.js";
import { confirmedOwners } from "./owners.js";
import { clock, type AlertDeps } from "./send.js";
import { dedupeKey } from "./time.js";

/** Returns true when the email went out, now or on an earlier run. Never prints the address or the key. */
export async function sendTestEmail(ctx: AppContext, deps: AlertDeps = {}, say: (line: string) => void = console.log): Promise<boolean> {
  const { db, env } = ctx;
  const stop = (line: string) => (say(line), say("Nothing was sent."), false);

  const inbox = process.env.ALERTS_TEST_TO?.trim().toLowerCase();
  if (!inbox) return stop("ALERTS_TEST_TO is not set. Set it to your own inbox first.");
  if (!env.RESEND_API_KEY) return stop("RESEND_API_KEY is not set.");
  if (env.CURBSIDE_FIXTURES === "1") return stop("CURBSIDE_FIXTURES=1 keeps every email in the outbox. Turn it off first.");
  const owner = confirmedOwners(db).find((o) => o.email?.trim().toLowerCase() === inbox);
  if (!owner) return stop("No business has confirmed the ALERTS_TEST_TO address. Onboard in the app with that address and open the sign-in link.");

  const key = dedupeKey("first", owner.id, clock(deps));
  const earlier = getByKey(db, key);
  if (earlier?.state === "sent") {
    say(`This email already went out at ${earlier.last_attempt_at}, so it was not sent again. No duplicate.`);
    return true;
  }
  if (earlier) {
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM alert_email_records WHERE email_id = ?").get(earlier.id) as { n: number };
    if (!n) return stop("The first alert for this business was written before any record matched it, so it has no stored match in it.");
    // Written while the server had no key. It never reached Resend, so sending it now can't be a duplicate.
    reopenSaved(db, earlier.id);
  } else {
    matchBusiness(db, owner.id, clock(deps));
    if (!getMatchesFor(db, owner.id, { threshold: WEEKLY_SUMMARY_THRESHOLD, now: clock(deps) }).length) {
      return stop("There is no stored match for this business yet. Run the lawsuit radar first.");
    }
  }

  const result = await alertOwner(ctx, owner.id, "first", deps);
  if (!("email" in result)) return stop(`The alert could not be written: ${result.reason}.`);
  if (result.status !== "sent") {
    say(`Not confirmed as sent: ${"reason" in result ? result.reason : `it is marked ${result.status}`}. Running this again is safe.`);
    return false;
  }
  say(`Sent "${result.email.subject}" to ALERTS_TEST_TO. Run this again to check that no duplicate goes out.`);
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ctx = createContext(loadEnv());
  process.exitCode = (await sendTestEmail(ctx)) ? 0 : 1;
  ctx.db.close();
}
