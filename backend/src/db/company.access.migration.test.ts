process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://localhost/etiqueta_test';
process.env.JWT_SECRET = 'test-secret';

import fs from 'fs';
import path from 'path';
import { sql } from 'drizzle-orm';
import { initDb, _resetDb, getDb } from './database';

/**
 * Migration 0017: the optional last day of access of a company. Existing rows only gain the empty column, running it
 * twice changes nothing, and its rollback leaves the table as before.
 */

const dir = path.join(__dirname, '..', '..', 'drizzle');
const migration = fs.readFileSync(path.join(dir, '0017_company_access_expiry.sql'), 'utf8');
const run = (q: ReturnType<typeof sql>) => getDb().execute(q);
const rows = async (q: ReturnType<typeof sql>) => (await run(q)).rows as any[];
const rollback = () => run(sql`ALTER TABLE companies DROP COLUMN IF EXISTS access_expires_on`);   // as written in the file

async function clean() {
  for (const t of ['design_versions', 'designs', 'refresh_tokens', 'api_tokens', 'users', 'companies']) await run(sql.raw(`DELETE FROM ${t}`));
}
const companies = () => rows(sql`SELECT id, name, active, is_platform, created_at FROM companies ORDER BY id`);
const column = () => rows(sql`SELECT data_type, is_nullable, column_default FROM information_schema.columns
  WHERE table_name = 'companies' AND column_name = 'access_expires_on'`);

beforeAll(async () => { await initDb(); });
beforeEach(async () => {
  await clean();
  await rollback();
  await run(sql`INSERT INTO companies (name, active) VALUES ('Acme', true), ('Parada', false)`);
  await run(sql`INSERT INTO users (username, password_hash, role, company_id) SELECT 'u' || id, 'h', 'company_admin', id FROM companies`);
});
afterAll(async () => { await clean(); await run(sql.raw(migration)); await _resetDb(); });   // back to the final shape

describe('migration 0017', () => {
  test('adds an optional date without default; no company changes and none gets a date', async () => {
    const before = await companies();
    await run(sql.raw(migration));
    expect(await companies()).toEqual(before);
    expect(await column()).toEqual([{ data_type: 'date', is_nullable: 'YES', column_default: null }]);
    expect((await rows(sql`SELECT count(*)::int AS n FROM companies WHERE access_expires_on IS NOT NULL`))[0].n).toBe(0);
    expect((await rows(sql`SELECT count(*)::int AS n FROM users`))[0].n).toBe(2);
  });

  test('running it again keeps the dates already set; the rollback removes only the column', async () => {
    await run(sql.raw(migration));
    await run(sql`UPDATE companies SET access_expires_on = '2027-01-31' WHERE name = 'Acme'`);
    await run(sql.raw(migration));
    expect((await rows(sql`SELECT access_expires_on::text AS d FROM companies ORDER BY id`)).map(r => r.d)).toEqual(['2027-01-31', null]);
    const before = await companies();
    await rollback();
    expect(await column()).toEqual([]);
    expect(await companies()).toEqual(before);
  });
});
