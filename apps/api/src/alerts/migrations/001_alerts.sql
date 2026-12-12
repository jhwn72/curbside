-- Extra state for alert emails. The email itself lives in the core `emails` table, which also
-- holds sign-in emails. Only emails with a row in alert_deliveries are ours to send or retry.

-- state: pending = claimed, or handed to Resend without a clear answer
--        failed  = Resend refused it, so it did not go out
--        outbox  = saved instead of sent; final
--        sent    = accepted by Resend; final
CREATE TABLE alert_deliveries (
  email_id          TEXT PRIMARY KEY REFERENCES emails(id) ON DELETE CASCADE,
  business_id       TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  dedupe_key        TEXT NOT NULL UNIQUE,       -- one per email an owner may get, see time.ts
  unsubscribe_url   TEXT NOT NULL,
  state             TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'failed', 'outbox', 'sent')),
  attempts          INTEGER NOT NULL DEFAULT 0,
  last_attempt_at   TEXT,
  unconfirmed_since TEXT,                       -- first attempt that may have gone out without us knowing
  lease_until       TEXT                        -- someone is sending it right now
);
CREATE INDEX alert_deliveries_business ON alert_deliveries(business_id);

-- Which records each email told the owner about.
CREATE TABLE alert_email_records (
  email_id    TEXT NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  record_kind TEXT NOT NULL CHECK (record_kind IN ('lawsuit', 'rule')),
  record_id   TEXT NOT NULL,
  proposed    INTEGER NOT NULL DEFAULT 0,       -- the rule was only proposed at the time
  PRIMARY KEY (email_id, record_kind, record_id)
);

-- Unguessable links for the email footer. Two tokens, so the unsubscribe link that mail
-- providers see in the headers can't be used to delete a profile.
CREATE TABLE alert_tokens (
  business_id       TEXT PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  unsubscribe_token TEXT NOT NULL UNIQUE,
  delete_token      TEXT NOT NULL UNIQUE
);
