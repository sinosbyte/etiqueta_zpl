process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://localhost/etiqueta_test';
process.env.JWT_SECRET = 'test-secret';

import fs from 'fs';
import path from 'path';
import { sql } from 'drizzle-orm';
import { initDb, _resetDb, getDb } from './database';

/**
 * Migration 0015 (O7): the creator of a design becomes optional and is cleared when that user is deleted. No existing
 * row may change, running it twice must change nothing, and deleting a user who created designs must keep the designs.
 */

const dir = path.join(__dirname, '..', '..', 'drizzle');
const migration = fs.readFileSync(path.join(dir, '0015_delete_users.sql'), 'utf8');
const run = (q: ReturnType<typeof sql>) => getDb().execute(q);
const rows = async (q: ReturnType<typeof sql>) => (await run(q)).rows as any[];

async function clean() {
  await run(sql`DELETE FROM design_versions`);
  await run(sql`DELETE FROM designs`);
  await run(sql`DELETE FROM refresh_tokens`);
  await run(sql`DELETE FROM api_tokens`);
  await run(sql`DELETE FROM users`);
  await run(sql`DELETE FROM companies`);
}

/** designs.user_id as it was before 0015: required, and a user with designs could not be deleted */
async function before0015() {
  await run(sql`ALTER TABLE designs DROP CONSTRAINT IF EXISTS designs_user_id_users_id_fk`);
  await run(sql`ALTER TABLE designs DROP CONSTRAINT IF EXISTS designs_user_id_fkey`);
  await run(sql`ALTER TABLE designs ALTER COLUMN user_id SET NOT NULL`);
  await run(sql`ALTER TABLE designs ADD CONSTRAINT designs_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT`);
}

async function seed() {
  await run(sql`INSERT INTO companies (name) VALUES ('Acme')`);
  await run(sql`INSERT INTO users (username, password_hash, role, company_id) VALUES
    ('ana', 'h1', 'company_admin', (SELECT id FROM companies WHERE name = 'Acme')),
    ('joao', 'h2', 'member', (SELECT id FROM companies WHERE name = 'Acme'))`);
  await run(sql`INSERT INTO designs (user_id, company_id, name)
    SELECT u.id, u.company_id, 'Design de ' || u.username FROM users u`);
  await run(sql`INSERT INTO design_versions (design_id, version_number, zpl, elements_json, label_width, label_height)
    SELECT id, 1, '^XA^XZ', '[]', 800, 600 FROM designs`);
}
const designs = () => rows(sql`SELECT id, user_id, company_id, name, created_at, updated_at FROM designs ORDER BY id`);
const rule = async () => (await rows(sql`
  SELECT rc.delete_rule, c.is_nullable FROM information_schema.referential_constraints rc
    JOIN information_schema.key_column_usage k ON k.constraint_name = rc.constraint_name
    JOIN information_schema.columns c ON c.table_name = k.table_name AND c.column_name = k.column_name
   WHERE k.table_name = 'designs' AND k.column_name = 'user_id'`))[0];

beforeAll(async () => { await initDb(); });
beforeEach(async () => { await clean(); await before0015(); });
afterEach(async () => { await clean(); await before0015(); await run(sql.raw(migration)); });   // back to the final shape
afterAll(async () => { await _resetDb(); });

describe('migration 0015', () => {
  test('before it, a user with designs cannot be deleted (what O7 fixes)', async () => {
    await seed();
    await expect(run(sql`DELETE FROM users WHERE username = 'joao'`)).rejects.toThrow();
  });

  test('no design changes; the creator becomes optional and is cleared when the user is deleted', async () => {
    await seed();
    const before = await designs();
    await run(sql.raw(migration));
    expect(await designs()).toEqual(before);
    expect(await rule()).toEqual({ delete_rule: 'SET NULL', is_nullable: 'YES' });

    await run(sql`DELETE FROM users WHERE username = 'joao'`);
    const after = await designs();
    expect(after).toHaveLength(2);
    expect(after.find(d => d.name === 'Design de joao').user_id).toBeNull();
    expect(after.find(d => d.name === 'Design de ana').user_id).not.toBeNull();
    expect((await rows(sql`SELECT count(*)::int AS n FROM design_versions`))[0].n).toBe(2);
  });

  test('running it again changes nothing', async () => {
    await seed();
    await run(sql.raw(migration));
    const once = await designs();
    await run(sql.raw(migration));
    expect(await designs()).toEqual(once);
    expect(await rule()).toEqual({ delete_rule: 'SET NULL', is_nullable: 'YES' });
    const fks = await rows(sql`SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'designs'::regclass AND contype = 'f'
      AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'designs'::regclass AND attname = 'user_id')]`);
    expect(fks[0].n).toBe(1);
  });
});
