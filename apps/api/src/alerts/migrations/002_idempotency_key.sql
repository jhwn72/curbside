-- For hosting where several servers each have their own database, see "Several servers" in README.md.

-- What Resend knows the email by. New emails get one made from dedupe_key, so every server uses the
-- same one. Older emails keep the key they may already have been sent with.
ALTER TABLE alert_deliveries ADD COLUMN idempotency_key TEXT;
UPDATE alert_deliveries SET idempotency_key = email_id;

-- Why this email isn't retried every few minutes:
-- taken   = Resend already had this key with another body, so it can never be sent
-- refused = Resend will keep saying no until someone fixes the setup or the quota resets
ALTER TABLE alert_deliveries ADD COLUMN held TEXT CHECK (held IN ('taken', 'refused'));
