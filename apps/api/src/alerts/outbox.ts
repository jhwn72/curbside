// The emails table: an outbox when there is no Resend key, and the sent log when there is.
import { randomUUID } from "node:crypto";

/** The small part of a SQLite client used here. node:sqlite and better-sqlite3 both fit. */
export type Db = {
  exec(sql: string): unknown;
  prepare(sql: string): { run(...args: any[]): { changes: number | bigint }; get(...args: any[]): unknown; all(...args: any[]): unknown[] };
};

/**
 * pending: handed to Resend, result not confirmed. failed: Resend refused it, so it did not go out.
 * outbox: saved here instead of sent. sent: accepted by Resend.
 */
export type EmailStatus = "pending" | "sent" | "failed" | "outbox";

export type StoredEmail = {
  id: string;
  dedupe_key: string;
  business_id: string;
  kind: string;
  to_email: string;
  subject: string;
  html: string;
  text: string;
  unsubscribe_url: string;
  status: EmailStatus;
  error: string | null;
  created_at: string;
};

export type NewEmail = Omit<StoredEmail, "id" | "status" | "error" | "created_at"> & { record_ids: string[] };

export type Outbox = ReturnType<typeof createOutbox>;

export function createOutbox(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS emails (
      id TEXT PRIMARY KEY, dedupe_key TEXT NOT NULL UNIQUE, business_id TEXT NOT NULL, kind TEXT NOT NULL,
      to_email TEXT NOT NULL, subject TEXT NOT NULL, html TEXT NOT NULL, text TEXT NOT NULL,
      unsubscribe_url TEXT NOT NULL, status TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS email_records (
      email_id TEXT NOT NULL, record_id TEXT NOT NULL, PRIMARY KEY (email_id, record_id)
    );
  `);
  const getByKey = (key: string) => db.prepare("SELECT * FROM emails WHERE dedupe_key = ?").get(key) as StoredEmail | undefined;

  return {
    getByKey,
    get: (id: string) => db.prepare("SELECT * FROM emails WHERE id = ?").get(id) as StoredEmail | undefined,
    list: () => db.prepare("SELECT * FROM emails ORDER BY created_at DESC LIMIT 100").all() as StoredEmail[],

    /** Saves the email under its key. The UNIQUE key means a second caller gets the first one's row. */
    claim(email: NewEmail, now: Date): { email: StoredEmail; isNew: boolean } {
      const id = randomUUID();
      db.exec("BEGIN IMMEDIATE");
      try {
        const { changes } = db
          .prepare(
            `INSERT INTO emails (id, dedupe_key, business_id, kind, to_email, subject, html, text, unsubscribe_url, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?) ON CONFLICT (dedupe_key) DO NOTHING`,
          )
          .run(id, email.dedupe_key, email.business_id, email.kind, email.to_email, email.subject, email.html, email.text, email.unsubscribe_url, now.toISOString());
        const isNew = Number(changes) === 1;
        if (isNew) {
          const add = db.prepare("INSERT OR IGNORE INTO email_records (email_id, record_id) VALUES (?, ?)");
          for (const recordId of email.record_ids) add.run(id, recordId);
        }
        db.exec("COMMIT");
        return { email: getByKey(email.dedupe_key)!, isNew };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },

    setStatus(id: string, status: EmailStatus, error: string | null = null) {
      db.prepare("UPDATE emails SET status = ?, error = ? WHERE id = ?").run(status, error, id);
    },

    /** Records this business was already told about. Refused emails don't count; unconfirmed ones do. */
    emailedRecordIds(businessId: string): Set<string> {
      const rows = db
        .prepare(
          `SELECT r.record_id FROM email_records r JOIN emails e ON e.id = r.email_id
           WHERE e.business_id = ? AND e.status != 'failed'`,
        )
        .all(businessId) as { record_id: string }[];
      return new Set(rows.map((r) => r.record_id));
    },

    /** For the "delete my profile and emails" link. */
    deleteForBusiness(businessId: string) {
      db.prepare("DELETE FROM email_records WHERE email_id IN (SELECT id FROM emails WHERE business_id = ?)").run(businessId);
      db.prepare("DELETE FROM emails WHERE business_id = ?").run(businessId);
    },
  };
}
