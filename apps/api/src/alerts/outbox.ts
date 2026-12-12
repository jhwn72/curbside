// Storage for alert emails: the core `emails` row plus our delivery state for it.
// Every query joins alert_deliveries, so sign-in emails in the same table are never touched.
import { randomUUID } from "node:crypto";
import type { AlertItem } from "@curbside/shared";
import type { DB } from "../db/index.js";
import { markAlerted } from "../matching/alerts.js";
import { hoursBefore, idempotencyKey, pacificDay, type AlertKind } from "./time.js";

export type StoredEmail = {
  id: string;
  business_id: string;
  kind: AlertKind;
  to_email: string;
  subject: string;
  html: string;
  text: string;
  error: string | null;
  created_at: string;
  dedupe_key: string;
  unsubscribe_url: string;
  state: "pending" | "failed" | "outbox" | "sent";
  attempts: number;
  last_attempt_at: string | null;
  unconfirmed_since: string | null;
  idempotency_key: string;
  held: "taken" | "refused" | null;
};

export type NewEmail = Pick<StoredEmail, "business_id" | "kind" | "to_email" | "subject" | "html" | "text" | "dedupe_key" | "unsubscribe_url"> & {
  items: AlertItem[];
};

type RecordRef = Pick<AlertItem, "kind" | "record">;

const LEASE_MS = 60_000; // longer than the Resend timeout
const SELECT = `SELECT e.id, e.business_id, e.kind, e.to_email, e.subject, e.html, e.text, e.error, e.created_at,
  d.dedupe_key, d.unsubscribe_url, d.state, d.attempts, d.last_attempt_at, d.unconfirmed_since,
  d.idempotency_key, d.held
  FROM emails e JOIN alert_deliveries d ON d.email_id = e.id`;

export const getEmail = (db: DB, id: string) => db.prepare(`${SELECT} WHERE e.id = ?`).get(id) as StoredEmail | undefined;
export const getByKey = (db: DB, key: string) => db.prepare(`${SELECT} WHERE d.dedupe_key = ?`).get(key) as StoredEmail | undefined;
export const listUnfinished = (db: DB) => db.prepare(`${SELECT} WHERE d.state IN ('pending', 'failed') AND d.held IS NOT 'taken' ORDER BY e.created_at`).all() as StoredEmail[];

/** Resend forgets an idempotency key after 24 hours, so an unconfirmed email is held a little before that. */
export const needsReview = (email: Pick<StoredEmail, "state" | "unconfirmed_since">, now: Date) =>
  email.state === "pending" && email.unconfirmed_since !== null && Date.parse(email.unconfirmed_since) < hoursBefore(now, 23).getTime();

/** True when an earlier day's instant alert is still being retried, or went out late, today. */
export function instantInProgress(db: DB, businessId: string, now: Date): boolean {
  const recent = db
    .prepare(`${SELECT} WHERE e.business_id = ? AND e.kind = 'instant' AND d.state IN ('pending', 'sent') ORDER BY e.created_at DESC LIMIT 10`)
    .all(businessId) as StoredEmail[];
  return recent.some((e) =>
    e.state === "pending" ? !needsReview(e, now) : e.last_attempt_at !== null && pacificDay(new Date(e.last_attempt_at)) === pacificDay(now),
  );
}

/**
 * Names a record in the "already emailed" list. A proposed rule gets its own name, so the
 * owner can still be told when it becomes law.
 */
export const recordKey = ({ kind, record }: RecordRef) =>
  `${kind}:${record.id}${"status" in record && record.status === "proposed" ? ":proposed" : ""}`;

/** Records this business was already told about. Refused emails don't count; unconfirmed ones do. */
export function emailedRecords(db: DB, businessId: string, kinds: AlertKind[] = ["first", "instant", "weekly"]): Set<string> {
  const rows = db
    .prepare(
      `SELECT r.record_kind || ':' || r.record_id || CASE r.proposed WHEN 1 THEN ':proposed' ELSE '' END AS key
       FROM alert_email_records r JOIN emails e ON e.id = r.email_id JOIN alert_deliveries d ON d.email_id = e.id
       WHERE e.business_id = ? AND d.state != 'failed' AND e.kind IN (SELECT value FROM json_each(?))`,
    )
    .all(businessId, JSON.stringify(kinds)) as { key: string }[];
  return new Set(rows.map((r) => r.key));
}

/**
 * Saves the email under its key, all or nothing. A second caller gets the first one's row.
 * Undefined means a record in this instant alert was emailed while it was being written.
 */
export function claim(db: DB, email: NewEmail, now: Date): StoredEmail | undefined {
  return db
    .transaction(() => {
      const existing = getByKey(db, email.dedupe_key);
      if (existing) return existing;
      if (email.kind === "instant") {
        const known = emailedRecords(db, email.business_id);
        if (email.items.some((i) => known.has(recordKey(i)))) return undefined;
      }
      const id = randomUUID();
      db.prepare(
        `INSERT INTO emails (id, business_id, kind, to_email, subject, html, text, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'outbox', ?)`,
      ).run(id, email.business_id, email.kind, email.to_email, email.subject, email.html, email.text, now.toISOString());
      db.prepare("INSERT INTO alert_deliveries (email_id, business_id, dedupe_key, unsubscribe_url, idempotency_key) VALUES (?, ?, ?, ?, ?)").run(
        id, email.business_id, email.dedupe_key, email.unsubscribe_url, idempotencyKey(email.dedupe_key),
      );
      const add = db.prepare("INSERT INTO alert_email_records (email_id, record_kind, record_id, proposed) VALUES (?, ?, ?, ?)");
      for (const i of email.items) add.run(id, i.kind, i.record.id, i.kind === "rule" && i.record.status === "proposed" ? 1 : 0);
      return getEmail(db, id);
    })
    .immediate();
}

/** Takes the right to send this email now. Undefined when someone else has it or it's finished. */
export function beginAttempt(db: DB, id: string, now: Date): { maybeSentBefore: boolean } | undefined {
  return db
    .transaction(() => {
      const before = getEmail(db, id);
      const { changes } = db
        .prepare(
          `UPDATE alert_deliveries SET attempts = attempts + 1, last_attempt_at = @now, lease_until = @lease,
             unconfirmed_since = COALESCE(unconfirmed_since, @now)
           WHERE email_id = @id AND state IN ('pending', 'failed') AND (lease_until IS NULL OR lease_until <= @now)`,
        )
        .run({ id, now: now.toISOString(), lease: new Date(now.getTime() + LEASE_MS).toISOString() });
      return changes ? { maybeSentBefore: before!.unconfirmed_since !== null } : undefined;
    })
    .immediate();
}

/** Records that an attempt didn't succeed. `refused` means it certainly didn't go out. */
export function markUnsent(db: DB, id: string, refused: boolean, error: string, held: StoredEmail["held"] = null) {
  db.transaction(() => {
    db.prepare(
      `UPDATE alert_deliveries SET state = ?, held = ?, lease_until = NULL, unconfirmed_since = CASE WHEN ? THEN NULL ELSE unconfirmed_since END
       WHERE email_id = ?`,
    ).run(refused ? "failed" : "pending", held, refused ? 1 : 0, id);
    db.prepare("UPDATE emails SET status = ?, error = ? WHERE id = ?").run(refused ? "failed" : "outbox", error, id);
  })();
}

/** Keeps the email in the outbox for good. Nothing went out, so its matches aren't marked alerted. */
export function markSaved(db: DB, id: string) {
  db.transaction(() => {
    db.prepare("UPDATE alert_deliveries SET state = 'outbox' WHERE email_id = ?").run(id);
    db.prepare("UPDATE emails SET status = 'outbox', error = NULL WHERE id = ?").run(id);
  })();
}

/** Lets an email that was only ever saved be sent after all. False when Resend may already have it. */
export const reopenSaved = (db: DB, id: string): boolean =>
  db.prepare("UPDATE alert_deliveries SET state = 'pending' WHERE email_id = ? AND state = 'outbox' AND attempts = 0").run(id).changes === 1;

/** Resend accepted the email, so its matches count as alerted. */
export function markSent(db: DB, email: StoredEmail, now: Date, providerId: string | null) {
  db.transaction(() => {
    db.prepare("UPDATE alert_deliveries SET state = 'sent', lease_until = NULL WHERE email_id = ?").run(email.id);
    db.prepare("UPDATE emails SET status = 'sent', provider_id = ?, sent_at = ?, error = NULL WHERE id = ?").run(providerId, now.toISOString(), email.id);
    const rows = db.prepare("SELECT record_kind, record_id FROM alert_email_records WHERE email_id = ?").all(email.id) as { record_kind: string; record_id: string }[];
    // markAlerted only reads the kind and id, which is all a stored email still has.
    markAlerted(db, email.business_id, rows.map((r) => ({ kind: r.record_kind, record: { id: r.record_id } })) as RecordRef[], now);
  })();
}
