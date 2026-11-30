-- Audit log (O6, 2026-11-30): who did what and when, for the administrative and security actions (users, the own
-- password and e-mail, companies, integration tokens, renaming and deleting designs, templates). Additive: a new table
-- and its indexes; nothing existing changes.
--  - company_id / actor_id have no foreign key: the record must outlive the user who acted (names are copied at the
--    time). The events of a company are deleted with the company (done by the application).
--  - platform_visible: the event may be seen by a Sinosbyte administrator looking at that client company (it involves
--    an administrator, or the Sinosbyte did it, or it is about the company itself).
--  - Kept 12 months; the server deletes older rows. Never holds passwords, tokens, ZPL or test data.
--
-- Rollback:
--   DROP TABLE IF EXISTS "audit_events";

CREATE TABLE IF NOT EXISTS "audit_events" (
  "id" bigserial PRIMARY KEY,
  "at" timestamptz NOT NULL DEFAULT now(),
  "company_id" integer,
  "actor_id" integer,
  "actor_name" text,
  "actor_role" text,
  "action" text NOT NULL,
  "target_type" text,
  "target_id" text,
  "target_name" text,
  "details" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "ip" text,
  "platform_visible" boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS "idx_audit_events_company_at" ON "audit_events" ("company_id", "at" DESC);
CREATE INDEX IF NOT EXISTS "idx_audit_events_at" ON "audit_events" ("at");
