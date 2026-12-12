// Who may be emailed, and the unsubscribe and delete links.
import { randomBytes } from "node:crypto";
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
  if (!owner) return "business not found";
  if (!owner.email || !owner.email_confirmed_at) return "email address not confirmed";
  if (owner.unsubscribed_at) return "unsubscribed";
  if (kind === "instant" && !owner.alert_instant) return "instant alerts are turned off";
  if (kind === "weekly" && !owner.alert_weekly) return "weekly alerts are turned off";
}

export type LinkAction = "unsubscribe" | "delete";

/** The footer links for one business. Tokens are made once and reused in every email. */
export function ownerLinks({ db, env }: AppContext, businessId: string): { unsubscribe_url: string; delete_url: string } {
  const token = () => randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO alert_tokens (business_id, unsubscribe_token, delete_token) VALUES (?, ?, ?) ON CONFLICT (business_id) DO NOTHING").run(
    businessId, token(), token(),
  );
  const row = db.prepare("SELECT * FROM alert_tokens WHERE business_id = ?").get(businessId) as { unsubscribe_token: string; delete_token: string };
  // Like the magic link, these go through the web origin, which passes /v1 on to this server.
  const base = env.PUBLIC_WEB_URL.replace(/\/+$/, "");
  return {
    unsubscribe_url: `${base}/v1/alerts/unsubscribe/${row.unsubscribe_token}`,
    delete_url: `${base}/v1/alerts/delete/${row.delete_token}`,
  };
}

export function businessForToken(db: DB, action: LinkAction, token: string): string | undefined {
  const row = db.prepare(`SELECT business_id FROM alert_tokens WHERE ${action}_token = ?`).get(token) as { business_id: string } | undefined;
  return row?.business_id;
}

export const unsubscribe = (db: DB, id: string, now: Date) =>
  db.prepare("UPDATE businesses SET unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE id = ?").run(now.toISOString(), id);

/** Foreign keys remove everything that belongs to the business, our tables included. */
export const deleteBusiness = (db: DB, id: string) => db.prepare("DELETE FROM businesses WHERE id = ?").run(id);
