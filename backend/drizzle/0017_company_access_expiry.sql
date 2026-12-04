-- Commercial access control, first step (2026-12-04): the last day a company may use the application. Additive: one
-- optional column; no existing row changes. NULL = no date set, the company is never blocked. The company is blocked
-- from 00:00 of the following day in America/Sao_Paulo (the rule lives in backend/src/auth/companyAccess.ts). Set and
-- removed only by a Sinosbyte administrator; nothing sets it automatically.
--
-- Rollback (the older server ignores the column, so it may also simply stay):
--   ALTER TABLE "companies" DROP COLUMN IF EXISTS "access_expires_on";

ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "access_expires_on" date;
