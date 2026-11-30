process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://localhost/etiqueta_test';
process.env.JWT_SECRET = 'test-secret';
process.env.NODE_ENV = 'test';

import request from 'supertest';
import { sql } from 'drizzle-orm';
import app from '../app';
import { initDb, _resetDb, getDb } from '../db/database';
import {
  usersTable, companiesTable, designsTable, designVersionsTable, designTestVariantsTable, apiTokensTable, refreshTokensTable,
  labelaryHoldsTable, templatesTable,
} from '../db/schema';
import { registerUser } from '../auth/authService';

/**
 * O7 (2026-11-30): deleting a deactivated user for good (their designs stay in the company with no creator) and a
 * deactivated client company for good, typing its name (everything of it goes).
 */

jest.setTimeout(30000);

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const base = { zpl: '^XA^XZ', elements: [], labelWidth: 800, labelHeight: 600 };
const run = (q: ReturnType<typeof sql>) => getDb().execute(q);
const one = async (q: ReturnType<typeof sql>) => ((await run(q)).rows as any[])[0];
const count = async (q: ReturnType<typeof sql>) => (await one(q)).n as number;

const jwt: Record<string, string> = {};
const login = async (username: string) =>
  (jwt[username] = (await request(app).post('/api/auth/login').send({ username, password: 'password123' }).expect(200)).body.token);
const idOf = async (username: string) => (await one(sql`SELECT id FROM users WHERE username = ${username}`)).id as number;
const companyOf = async (username: string) => (await one(sql`SELECT company_id FROM users WHERE username = ${username}`)).company_id as number;

async function user(username: string, role: 'platform_admin' | 'company_admin' | 'member', companyOfUser?: string) {
  await registerUser(username, 'password123');
  if (companyOfUser) {
    await run(sql`UPDATE users SET company_id = (SELECT company_id FROM users WHERE username = ${companyOfUser}) WHERE username = ${username}`);
    await run(sql`DELETE FROM companies c WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.company_id = c.id)`);
  }
  await run(sql`UPDATE users SET role = ${role}, is_admin = ${role === 'platform_admin'}, email = ${username + '@teste.local'} WHERE username = ${username}`);
}
const deactivate = (username: string) => run(sql`UPDATE users SET active = false WHERE username = ${username}`);
const deleteUser = (actor: string, id: number) => request(app).delete(`/api/users/${id}`).set(bearer(jwt[actor]));
const deleteCompany = (actor: string, id: number, confirmName?: string) =>
  request(app).delete(`/api/companies/${id}`).set(bearer(jwt[actor])).send(confirmName === undefined ? {} : { confirmName });

beforeAll(async () => { await initDb(); });
beforeEach(async () => {
  const db = getDb();
  await db.delete(designTestVariantsTable);
  await db.delete(designVersionsTable);
  await db.delete(designsTable);
  await db.delete(apiTokensTable);
  await db.delete(refreshTokensTable);
  await db.delete(labelaryHoldsTable);
  await db.delete(templatesTable);
  await db.delete(usersTable);
  await db.delete(companiesTable);
  // Platform: sinosbyte, sinosbyte2. Acme: ana (admin), bia (admin), joao (member). Beta: carla (admin).
  await user('sinosbyte', 'platform_admin');
  await run(sql`UPDATE companies SET name = 'Plataforma Sinosbyte', is_platform = true WHERE id = (SELECT company_id FROM users WHERE username = 'sinosbyte')`);
  await user('sinosbyte2', 'platform_admin', 'sinosbyte');
  await user('ana', 'company_admin');
  await run(sql`UPDATE companies SET name = 'Acme' WHERE id = (SELECT company_id FROM users WHERE username = 'ana')`);
  await user('bia', 'company_admin', 'ana');
  await user('joao', 'member', 'ana');
  await user('carla', 'company_admin');
  await run(sql`UPDATE companies SET name = 'Beta' WHERE id = (SELECT company_id FROM users WHERE username = 'carla')`);
  for (const u of ['sinosbyte', 'ana', 'joao', 'carla']) await login(u);
});
afterAll(async () => { await _resetDb(); });

const design = async (who: string, name: string) =>
  (await request(app).post('/api/designs').set(bearer(jwt[who])).send({ name, ...base }).expect(201)).body.designId as number;

describe('deleting a user', () => {
  test('only a deactivated one: an active user is refused and stays', async () => {
    const r = await deleteUser('ana', await idOf('joao')).expect(409);
    expect(r.body.error).toBe('Deactivate the user before deleting');
    expect(await count(sql`SELECT count(*)::int AS n FROM users WHERE username = 'joao'`)).toBe(1);
  });

  test('the designs they created stay in the company with no creator; the colleagues still see them', async () => {
    const d = await design('joao', 'Do Joao');
    await request(app).post(`/api/designs/${d}/variants`).set(bearer(jwt.joao)).send({ name: 'V1', sampleValues: { A: '1' }, records: [] }).expect(201);
    const joao = await idOf('joao');
    await deactivate('joao');
    await deleteUser('ana', joao).expect(204);

    expect(await count(sql`SELECT count(*)::int AS n FROM users WHERE id = ${joao}`)).toBe(0);
    const row = await one(sql`SELECT user_id FROM designs WHERE id = ${d}`);
    expect(row.user_id).toBeNull();
    expect(await count(sql`SELECT count(*)::int AS n FROM design_versions WHERE design_id = ${d}`)).toBe(1);
    expect(await count(sql`SELECT count(*)::int AS n FROM design_test_variants WHERE design_id = ${d}`)).toBe(1);
    const list = (await request(app).get('/api/designs').set(bearer(jwt.ana)).expect(200)).body.items;
    expect(list.find((x: any) => x.id === d).createdBy).toBeNull();
  });

  test('a design with no creator: only an administrator deletes it', async () => {
    await login('bia');
    const d = await design('bia', 'Da Bia');
    const bia = await idOf('bia');
    await deactivate('bia');
    await deleteUser('ana', bia).expect(204);
    // joao (member) is not the creator any more than anyone: refused
    await request(app).delete(`/api/designs/${d}`).set(bearer(jwt.joao)).expect(403);
    await request(app).delete(`/api/designs/${d}`).set(bearer(jwt.ana)).expect(204);
  });

  test('their sessions, their export reservation go; the tokens they generated stay (no generator)', async () => {
    await login('bia');
    const tok = (await request(app).post('/api/tokens').set(bearer(jwt.bia)).send({ name: 'SAP' }).expect(201)).body;
    const bia = await idOf('bia');
    await run(sql`INSERT INTO labelary_holds (id, user_id, slots, created_at, expires_at) VALUES (gen_random_uuid(), ${bia}, 5, now(), now() + interval '10 minutes')`);
    await deactivate('bia');
    await deleteUser('ana', bia).expect(204);
    expect(await count(sql`SELECT count(*)::int AS n FROM refresh_tokens WHERE user_id = ${bia}`)).toBe(0);
    expect(await count(sql`SELECT count(*)::int AS n FROM labelary_holds WHERE user_id = ${bia}`)).toBe(0);
    const t = await one(sql`SELECT user_id, company_id FROM api_tokens WHERE id = ${tok.id}`);
    expect(t.user_id).toBeNull();
    expect(t.company_id).toBe(await companyOf('ana'));
    // the token keeps reading the designs of the company
    await request(app).get('/api/designs').set(bearer(tok.token)).expect(200);
  });

  test('the e-mail and the user name become free', async () => {
    const joao = await idOf('joao');
    await deactivate('joao');
    await deleteUser('ana', joao).expect(204);
    const r = await request(app).post('/api/users').set(bearer(jwt.ana)).send({ username: 'joao', email: 'joao@teste.local', role: 'member' }).expect(201);
    expect(r.body.user.username).toBe('joao');
  });

  test('nobody deletes themselves; another company\'s user is not found; a member deletes nobody', async () => {
    await deactivate('carla');
    await deleteUser('ana', await idOf('carla')).expect(404);
    await deleteUser('joao', await idOf('carla')).expect(403);
    expect((await deleteUser('ana', await idOf('ana')).expect(409)).body.error).toBe('You cannot delete your own account');
  });

  test('a Sinosbyte administrator deletes a deactivated client administrator, not a member', async () => {
    await deactivate('bia');
    await deactivate('joao');
    await deleteUser('sinosbyte', await idOf('joao')).expect(403);
    await deleteUser('sinosbyte', await idOf('bia')).expect(204);
  });

  test('a company administrator cannot reach a Sinosbyte administrator', async () => {
    await run(sql`UPDATE users SET company_id = ${await companyOf('ana')}, active = false WHERE username = 'sinosbyte2'`);
    await deleteUser('ana', await idOf('sinosbyte2')).expect(403);
  });

  test('an integration token deletes nobody', async () => {
    const tok = (await request(app).post('/api/tokens').set(bearer(jwt.ana)).send({ name: 'SAP' }).expect(201)).body.token;
    await deactivate('joao');
    await request(app).delete(`/api/users/${await idOf('joao')}`).set(bearer(tok)).expect(403);
  });
});

describe('deleting a company', () => {
  const deactivateCompany = (name: string) => run(sql`UPDATE companies SET active = false WHERE name = ${name}`);

  test('only a deactivated one, and only typing its exact name', async () => {
    const acme = await companyOf('ana');
    expect((await deleteCompany('sinosbyte', acme, 'Acme').expect(409)).body.error).toBe('Deactivate the company before deleting');
    await deactivateCompany('Acme');
    expect((await deleteCompany('sinosbyte', acme, 'acme').expect(400)).body.error).toBe('The company name does not match');
    await deleteCompany('sinosbyte', acme, 'Acm').expect(400);
    await deleteCompany('sinosbyte', acme).expect(400);
    expect(await count(sql`SELECT count(*)::int AS n FROM companies WHERE id = ${acme}`)).toBe(1);
  });

  test('everything of it goes; the other companies and the templates stay', async () => {
    const acme = await companyOf('ana');
    const d1 = await design('ana', 'A1');
    await design('joao', 'A2');
    await request(app).post(`/api/designs/${d1}/variants`).set(bearer(jwt.ana)).send({ name: 'V', sampleValues: {}, records: [] }).expect(201);
    await request(app).post('/api/tokens').set(bearer(jwt.ana)).send({ name: 'SAP' }).expect(201);
    const betaDesign = await design('carla', 'B1');
    await run(sql`INSERT INTO templates (name, description, zpl, elements_json, label_width, label_height) VALUES ('T', '', '^XA^XZ', '[]', 800, 600)`);
    await deactivateCompany('Acme');

    await deleteCompany('sinosbyte', acme, 'Acme').expect(204);
    expect(await count(sql`SELECT count(*)::int AS n FROM companies WHERE id = ${acme}`)).toBe(0);
    expect(await count(sql`SELECT count(*)::int AS n FROM users WHERE company_id = ${acme}`)).toBe(0);
    expect(await count(sql`SELECT count(*)::int AS n FROM designs WHERE company_id = ${acme}`)).toBe(0);
    expect(await count(sql`SELECT count(*)::int AS n FROM design_versions WHERE design_id = ${d1}`)).toBe(0);
    expect(await count(sql`SELECT count(*)::int AS n FROM design_test_variants WHERE design_id = ${d1}`)).toBe(0);
    expect(await count(sql`SELECT count(*)::int AS n FROM api_tokens WHERE company_id = ${acme}`)).toBe(0);
    expect(await count(sql`SELECT count(*)::int AS n FROM refresh_tokens r JOIN users u ON u.id = r.user_id WHERE u.username IN ('ana','bia','joao')`)).toBe(0);
    // Beta and the templates are untouched; carla still works
    expect(await count(sql`SELECT count(*)::int AS n FROM designs WHERE id = ${betaDesign}`)).toBe(1);
    expect(await count(sql`SELECT count(*)::int AS n FROM templates`)).toBe(1);
    await request(app).get('/api/designs').set(bearer(jwt.carla)).expect(200);
    // the names are free again
    await request(app).post('/api/companies').set(bearer(jwt.sinosbyte)).send({ name: 'Acme', admin: { username: 'ana', email: 'ana@teste.local' } }).expect(201);
  });

  test('the platform company is never deleted; a company administrator deletes no company', async () => {
    const platform = await companyOf('sinosbyte');
    // (deactivating it would lock its own administrator out; the platform is refused before the status is looked at)
    await deleteCompany('sinosbyte', platform, 'Plataforma Sinosbyte').expect(404);
    await deactivateCompany('Beta');
    await deleteCompany('ana', await companyOf('carla'), 'Beta').expect(403);
    expect(await count(sql`SELECT count(*)::int AS n FROM companies WHERE name = 'Beta'`)).toBe(1);
  });

  test('an unknown company is not found; a field other than the name is refused', async () => {
    await deleteCompany('sinosbyte', 999999, 'X').expect(404);
    await deactivateCompany('Beta');
    await request(app).delete(`/api/companies/${await companyOf('carla')}`).set(bearer(jwt.sinosbyte))
      .send({ confirmName: 'Beta', force: true }).expect(400);
  });
});
