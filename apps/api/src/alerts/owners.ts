// Who may be emailed, and the unsubscribe and delete links.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AppContext } from "../context.js";
import type { DB } from "../db/index.js";
import type { AlertKind } from "./time.js";

export type Owner = {
  id: string;
  email: string | null;
  email_confirmed_at: string | null;
  alert_instant: number;
  alert_weekly: number;
  unsubscribed_at: string | null;
  created_at: string;
};

const SELECT = "SELECT id, email, email_confirmed_at, alert_instant, alert_weekly, unsubscribed_at, created_at FROM businesses";

export const getOwner = (db: DB, id: string) => db.prepare(`${SELECT} WHERE id = ?`).get(id) as Owner | undefined;
export const confirmedOwners = (db: DB) =>
  db.prepare(`${SELECT} WHERE email_confirmed_at IS NOT NULL AND unsubscribed_at IS NULL ORDER BY created_at`).all() as Owner[];

/** Why this owner must not get this kind of email, or undefined when it's fine. */
export function blockedReason(owner: Owner | undefined, kind: AlertKind): string | undefined {
  if (!owner) return "business_not_found";
  if (!owner.email || !owner.email_confirmed_at) return "email_not_confirmed";
  if (owner.unsubscribed_at) return "unsubscribed";
  if (kind === "instant" && !owner.alert_instant) return "instant_alerts_off";
  if (kind === "weekly" && !owner.alert_weekly) return "weekly_alerts_off";
}

export type LinkAction = "unsubscribe" | "delete";

/**
 * The business id plus a signature, so any server with the same SESSION_SECRET can check the link.
 * The action is signed too: an unsubscribe link, which mail providers see, can't delete anything.
 * It never expires, because unsubscribe links in old emails have to keep working.
 */
function signedToken(secret: string, action: LinkAction, id: string): string {
  const mac = createHmac("sha256", secret).update(`alerts:${action}:${id}`).digest("base64url");
  return `${Buffer.from(id).toString("base64url")}.${mac}`;
}

/** The footer links for one business, the same in every email. */
export function ownerLinks({ db, env }: AppContext, businessId: string): { unsubscribe_url: string; delete_url: string } {
  const token = (action: LinkAction) => (env.SESSION_SECRET ? signedToken(env.SESSION_SECRET, action, businessId) : storedToken(db, action, businessId));
  // Like the magic link, these go through the web origin, which passes /v1 on to this server.
  const base = env.PUBLIC_WEB_URL.replace(/\/+$/, "");
  return {
    unsubscribe_url: `${base}/v1/alerts/unsubscribe/${token("unsubscribe")}`,
    delete_url: `${base}/v1/alerts/delete/${token("delete")}`,
  };
}

/** Without SESSION_SECRET (development only), random tokens in the database still work after a restart. */
function storedToken(db: DB, action: LinkAction, businessId: string): string {
  const random = () => randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO alert_tokens (business_id, unsubscribe_token, delete_token) VALUES (?, ?, ?) ON CONFLICT (business_id) DO NOTHING").run(
    businessId, random(), random(),
  );
  return (db.prepare(`SELECT ${action}_token AS token FROM alert_tokens WHERE business_id = ?`).get(businessId) as { token: string }).token;
}

/** The business a link was made for, or undefined for a bad link. This server may not have that business. */
export function businessForToken({ db, env }: AppContext, action: LinkAction, token: string): string | undefined {
  if (env.SESSION_SECRET && token.includes(".")) {
    const id = Buffer.from(token.split(".")[0]!, "base64url").toString();
    const expected = Buffer.from(signedToken(env.SESSION_SECRET, action, id));
    const given = Buffer.from(token);
    return given.length === expected.length && timingSafeEqual(given, expected) ? id : undefined;
  }
  const row = db.prepare(`SELECT business_id FROM alert_tokens WHERE ${action}_token = ?`).get(token) as { business_id: string } | undefined;
  return row?.business_id;
}

/** False when this server doesn't have the business, so nothing was recorded. */
export const unsubscribe = (db: DB, id: string, now: Date): boolean =>
  db.prepare("UPDATE businesses SET unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE id = ?").run(now.toISOString(), id).changes === 1;

/** Foreign keys remove everything that belongs to the business, our tables included. False when there was nothing to delete. */
export const deleteBusiness = (db: DB, id: string): boolean => db.prepare("DELETE FROM businesses WHERE id = ?").run(id).changes === 1;
