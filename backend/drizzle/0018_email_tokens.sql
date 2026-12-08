-- E-mail confirmation and password recovery by e-mail (O3, 2026-12-08). Additive: one optional column and one new
-- table; no existing row changes. Nothing is sent unless the server has the e-mail settings (MAIL_SMTP_HOST, see the
-- README); without them the application behaves as before.
--
-- users.email_verified_at: when the user proved the e-mail is theirs (opened the confirmation link, or reset the
-- password by a link sent to it). NULL = not confirmed. Cleared when the e-mail changes.
-- email_tokens: the links sent by e-mail. Only the SHA-256 of the token is kept; a token is used once (deleted when
-- used), belongs to one purpose and is valid only for the address it was sent to.
--
-- Rollback (the older server ignores both, so they may also simply stay):
--   DROP TABLE IF EXISTS "email_tokens";
--   ALTER TABLE "users" DROP COLUMN IF EXISTS "email_verified_at";

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email_verified_at" timestamp;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "email_tokens" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "purpose" text NOT NULL CHECK ("purpose" IN ('verify_email', 'reset_password')),
  "token_hash" text NOT NULL UNIQUE,
  "email" text NOT NULL,
  "expires_at" timestamp NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_email_tokens_user" ON "email_tokens" ("user_id", "purpose");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_email_tokens_expires" ON "email_tokens" ("expires_at");
