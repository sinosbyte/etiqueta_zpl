-- Deleting users and companies from the screen (O7, 2026-11-30). A user could only be deactivated: the designs they
-- created pointed at them with ON DELETE RESTRICT. From here on a deactivated user can be deleted for good, and the
-- designs they created stay in the company with no creator ("usuário removido"), exactly like the integration tokens
-- they generated (0013) and the templates they published (0003). Only `designs.user_id` changes:
--   it becomes optional and becomes NULL when that user is deleted. No row is changed by this migration.
--
-- Rollback (designs without a creator would need one first, e.g. an administrator of their company):
--   UPDATE "designs" d SET "user_id" = (SELECT u."id" FROM "users" u WHERE u."company_id" = d."company_id"
--     AND u."role" IN ('company_admin', 'platform_admin') ORDER BY u."id" LIMIT 1) WHERE d."user_id" IS NULL;
--   ALTER TABLE "designs" DROP CONSTRAINT IF EXISTS "designs_user_id_users_id_fk";
--   ALTER TABLE "designs" ADD CONSTRAINT "designs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT;
--   ALTER TABLE "designs" ALTER COLUMN "user_id" SET NOT NULL;

-- Whatever the name of the current constraint on designs.user_id, replace it
DO $$
DECLARE c text;
BEGIN
  FOR c IN
    SELECT con.conname FROM pg_constraint con
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
     WHERE con.conrelid = '"designs"'::regclass AND con.contype = 'f' AND a.attname = 'user_id'
  LOOP
    EXECUTE format('ALTER TABLE "designs" DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE "designs" ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "designs" ADD CONSTRAINT "designs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL;
