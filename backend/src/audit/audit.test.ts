process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://localhost/etiqueta_test';
process.env.JWT_SECRET = 'test-secret';
process.env.NODE_ENV = 'test';

import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { sql } from 'drizzle-orm';
import app from '../app';
import { initDb, _resetDb, getDb } from '../db/database';
import {
  usersTable, companiesTable, designsTable, designVersionsTable, designTestVariantsTable, apiTokensTable, refreshTokensTable,
  labelaryHoldsTable, templatesTable, auditEventsTable,
} from '../db/schema';
import { registerUser } from '../auth/authService';
import { plainIp, purgeOldAuditEvents, recordAudit } from './auditService';

/**
 * O6 (2026-11-30): the audit log. Every administrative or security action writes one event in the same transaction
 * (a failed action writes none), with who did it (name copied), what, on what, and from where; nothing sensitive is
 * kept; each administrator sees only what they may; a deleted company takes its events; events go after 12 months.
 */

jest.setTimeout(60000);

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const base = { zpl: '^XA^FO10,10^FDSEGREDO-ZPL^FS^XZ', elements: [], labelWidth: 800, labelHeight: 600 };
const run = (q: ReturnType<typeof sql>) => getDb().execute(q);
const rows = async (q: ReturnType<typeof sql>) => (await run(q)).rows as any[];
const one = async (q: ReturnType<typeof sql>) => (await rows(q))[0];

const jwt: Record<string, string> = {};
const login = async (username: string, password = 'password123') =>
  (jwt[username] = (await request(app).post('/api/auth/login').send({ username, password }).expect(200)).body.token);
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

/** The events written so far, oldest first */
const events = () => rows(sql`SELECT * FROM audit_events ORDER BY id`);
const last = async () => (await events()).at(-1);
const audit = (who: string, query = '') => request(app).get(`/api/audit${query}`).set(bearer(jwt[who]));

beforeAll(async () => { await initDb(); });
beforeEach(async () => {
  const db = getDb();
  await db.delete(auditEventsTable);
  await db.delete(designTestVariantsTable);
  await db.delete(designVersionsTable);
  await db.delete(designsTable);
  await db.delete(apiTokensTable);
  await db.delete(refreshTokensTable);
  await db.delete(labelaryHoldsTable);
  await db.delete(templatesTable);
  await db.delete(usersTable);
  await db.delete(companiesTable);
  // Platform: sinosbyte. Acme: ana (admin), joao (member). Beta: carla (admin).
  await user('sinosbyte', 'platform_admin');
  await run(sql`UPDATE companies SET name = 'Plataforma Sinosbyte', is_platform = true WHERE id = (SELECT company_id FROM users WHERE username = 'sinosbyte')`);
  await user('ana', 'company_admin');
  await run(sql`UPDATE companies SET name = 'Acme' WHERE id = (SELECT company_id FROM users WHERE username = 'ana')`);
  await user('joao', 'member', 'ana');
  await user('carla', 'company_admin');
  await run(sql`UPDATE companies SET name = 'Beta' WHERE id = (SELECT company_id FROM users WHERE username = 'carla')`);
  for (const u of ['sinosbyte', 'ana', 'joao', 'carla']) await login(u);
  await getDb().delete(auditEventsTable);   // only what the tests do
});
afterAll(async () => { await _resetDb(); });

describe('each action writes one event: who, what, on what, from where', () => {
  test('users: created, role changed, deactivated, reactivated, password reset, deleted', async () => {
    const acme = await companyOf('ana');
    const created = (await request(app).post('/api/users').set(bearer(jwt.ana)).send({ username: 'bia', email: 'bia@teste.local', role: 'member' }).expect(201)).body;
    const bia = created.user.id;
    await request(app).patch(`/api/users/${bia}`).set(bearer(jwt.ana)).send({ role: 'company_admin' }).expect(200);
    await request(app).patch(`/api/users/${bia}`).set(bearer(jwt.ana)).send({ active: false }).expect(200);
    await request(app).patch(`/api/users/${bia}`).set(bearer(jwt.ana)).send({ active: true }).expect(200);
    await request(app).post(`/api/users/${bia}/reset-password`).set(bearer(jwt.ana)).expect(200);
    await request(app).patch(`/api/users/${bia}`).set(bearer(jwt.ana)).send({ active: false }).expect(200);
    await request(app).delete(`/api/users/${bia}`).set(bearer(jwt.ana)).expect(204);

    const ev = await events();
    expect(ev.map(e => e.action)).toEqual([
      'user.created', 'user.role_changed', 'user.deactivated', 'user.reactivated', 'user.password_reset', 'user.deactivated', 'user.deleted',
    ]);
    for (const e of ev) {
      expect(e).toMatchObject({ company_id: acme, actor_id: await idOf('ana'), actor_name: 'ana', actor_role: 'company_admin',
        target_type: 'user', target_id: String(bia), target_name: 'bia' });
      expect(e.ip).toBeTruthy();
    }
    expect(ev[0].details).toEqual({ role: 'member' });
    expect(ev[1].details).toEqual({ from: 'member', to: 'company_admin' });
    // the user is gone; the record still says who it was
    expect(await one(sql`SELECT count(*)::int AS n FROM users WHERE id = ${bia}`)).toEqual({ n: 0 });
  });

  test('the own password and e-mail', async () => {
    await request(app).patch('/api/me').set(bearer(jwt.joao)).send({ email: 'novo@teste.local', currentPassword: 'password123' }).expect(200);
    await request(app).post('/api/auth/change-password').set(bearer(jwt.joao)).send({ currentPassword: 'password123', newPassword: 'outraSenha123' }).expect(200);
    const ev = await events();
    expect(ev.map(e => e.action)).toEqual(['account.email_changed', 'account.password_changed']);
    expect(ev.every(e => e.actor_name === 'joao' && e.target_name === 'joao')).toBe(true);
  });

  test('integration tokens: created, revoked, deleted (the name, never the token)', async () => {
    const t = (await request(app).post('/api/tokens').set(bearer(jwt.ana)).send({ name: 'SAP produção' }).expect(201)).body;
    await request(app).delete(`/api/tokens/${t.id}`).set(bearer(jwt.ana)).expect(204);
    await request(app).delete(`/api/tokens/${t.id}/permanent`).set(bearer(jwt.ana)).expect(204);
    const ev = await events();
    expect(ev.map(e => e.action)).toEqual(['token.created', 'token.revoked', 'token.deleted']);
    expect(ev.every(e => e.target_name === 'SAP produção' && e.target_type === 'token')).toBe(true);
    expect(JSON.stringify(ev)).not.toContain(t.token);
  });

  test('designs: renamed (from → to) and deleted; saving is not recorded', async () => {
    const d = (await request(app).post('/api/designs').set(bearer(jwt.joao)).send({ name: 'Etiqueta', ...base }).expect(201)).body.designId;
    await request(app).post(`/api/designs/${d}/versions`).set(bearer(jwt.joao)).send(base).expect(201);
    expect(await events()).toEqual([]);
    await request(app).patch(`/api/designs/${d}`).set(bearer(jwt.joao)).send({ name: 'Etiqueta UC' }).expect(200);
    await request(app).delete(`/api/designs/${d}`).set(bearer(jwt.ana)).expect(204);
    const ev = await events();
    expect(ev.map(e => e.action)).toEqual(['design.renamed', 'design.deleted']);
    expect(ev[0].details).toEqual({ from: 'Etiqueta', to: 'Etiqueta UC' });
    expect(ev[1]).toMatchObject({ actor_name: 'ana', target_name: 'Etiqueta UC', company_id: await companyOf('ana') });
  });

  test('templates (Sinosbyte): created, updated, deleted, in the platform company', async () => {
    const t = (await request(app).post('/api/templates').set(bearer(jwt.sinosbyte)).send({ name: 'Modelo', description: '', ...base }).expect(201)).body.id;
    await request(app).patch(`/api/templates/${t}`).set(bearer(jwt.sinosbyte)).send({ name: 'Modelo 2' }).expect(200);
    await request(app).delete(`/api/templates/${t}`).set(bearer(jwt.sinosbyte)).expect(204);
    const ev = await events();
    expect(ev.map(e => e.action)).toEqual(['template.created', 'template.updated', 'template.deleted']);
    expect(ev.every(e => e.company_id === null || e.company_id === undefined)).toBe(false);
    expect(new Set(ev.map(e => e.company_id))).toEqual(new Set([await companyOf('sinosbyte')]));
    expect(ev[1].details).toMatchObject({ from: 'Modelo', to: 'Modelo 2' });
  });

  test('companies: created (with its first administrator), renamed, deactivated, reactivated, signed up', async () => {
    const c = (await request(app).post('/api/companies').set(bearer(jwt.sinosbyte))
      .send({ name: 'Gama', admin: { username: 'gil', email: 'gil@teste.local' } }).expect(201)).body.company.id;
    await request(app).patch(`/api/companies/${c}`).set(bearer(jwt.sinosbyte)).send({ name: 'Gama S.A.' }).expect(200);
    await request(app).patch(`/api/companies/${c}`).set(bearer(jwt.sinosbyte)).send({ active: false }).expect(200);
    await request(app).patch(`/api/companies/${c}`).set(bearer(jwt.sinosbyte)).send({ active: true }).expect(200);
    await request(app).post('/api/auth/signup').send({ companyName: 'Delta', username: 'dora', email: 'dora@teste.local', password: 'password123', website: '' }).expect(201);
    const ev = await events();
    expect(ev.map(e => e.action)).toEqual(['company.created', 'user.created', 'company.renamed', 'company.deactivated', 'company.reactivated', 'company.signed_up']);
    expect(ev.slice(0, 5).every(e => e.company_id === c && e.actor_name === 'sinosbyte')).toBe(true);
    expect(ev[5]).toMatchObject({ actor_name: 'dora', actor_role: 'company_admin', target_name: 'Delta' });
  });
});

describe('a failed action writes nothing', () => {
  test('refused or invalid actions leave no event', async () => {
    await request(app).post('/api/users').set(bearer(jwt.ana)).send({ username: 'joao', email: 'x@teste.local', role: 'member' }).expect(409);
    await request(app).delete(`/api/users/${await idOf('joao')}`).set(bearer(jwt.ana)).expect(409);          // active
    await request(app).patch(`/api/users/${await idOf('ana')}`).set(bearer(jwt.ana)).send({ active: false }).expect(409);   // self
    await request(app).delete('/api/designs/999999').set(bearer(jwt.ana)).expect(404);
    await request(app).delete(`/api/companies/${await companyOf('carla')}`).set(bearer(jwt.sinosbyte)).send({ confirmName: 'Beta' }).expect(409);
    expect(await events()).toEqual([]);
  });

  test('if writing the event fails, the action is undone too (same transaction)', async () => {
    await run(sql`ALTER TABLE audit_events ADD CONSTRAINT audit_events_no_insert CHECK (false) NOT VALID`);
    try {
      await request(app).patch(`/api/users/${await idOf('joao')}`).set(bearer(jwt.ana)).send({ active: false }).expect(500);
      expect((await one(sql`SELECT active FROM users WHERE username = 'joao'`)).active).toBe(true);
    } finally {
      await run(sql`ALTER TABLE audit_events DROP CONSTRAINT audit_events_no_insert`);
    }
  });
});

describe('nothing sensitive is kept', () => {
  test('no password, temporary password, token or ZPL in any event', async () => {
    const created = (await request(app).post('/api/users').set(bearer(jwt.ana)).send({ username: 'bia', email: 'bia@teste.local', role: 'member' }).expect(201)).body;
    const reset = (await request(app).post(`/api/users/${created.user.id}/reset-password`).set(bearer(jwt.ana)).expect(200)).body;
    const tok = (await request(app).post('/api/tokens').set(bearer(jwt.ana)).send({ name: 'SAP' }).expect(201)).body;
    await request(app).post('/api/auth/change-password').set(bearer(jwt.joao)).send({ currentPassword: 'password123', newPassword: 'outraSenha123' }).expect(200);
    const t = (await request(app).post('/api/templates').set(bearer(jwt.sinosbyte)).send({ name: 'M', description: '', ...base }).expect(201)).body.id;
    await request(app).patch(`/api/templates/${t}`).set(bearer(jwt.sinosbyte)).send(base).expect(200);
    const all = JSON.stringify(await events());
    for (const secret of [created.temporaryPassword, reset.temporaryPassword, tok.token, 'password123', 'outraSenha123', 'SEGREDO-ZPL']) {
      expect(all).not.toContain(secret);
    }
  });

  test('details with a key that looks sensitive are refused', async () => {
    await expect(recordAudit(getDb(), { action: 'user.created', companyId: 1, details: { password: 'x' } })).rejects.toThrow();
    await expect(recordAudit(getDb(), { action: 'token.created', companyId: 1, details: { tokenValue: 'x' } })).rejects.toThrow();
  });
});

describe('who sees what', () => {
  async function seed() {
    // Acme: ana creates a member and an administrator; the Sinosbyte resets ana's password; Beta: carla makes a token
    await request(app).post('/api/users').set(bearer(jwt.ana)).send({ username: 'bia', email: 'bia@teste.local', role: 'member' }).expect(201);
    await request(app).post('/api/users').set(bearer(jwt.ana)).send({ username: 'caio', email: 'caio@teste.local', role: 'company_admin' }).expect(201);
    await request(app).post(`/api/users/${await idOf('caio')}/reset-password`).set(bearer(jwt.sinosbyte)).expect(200);
    await request(app).post('/api/tokens').set(bearer(jwt.carla)).send({ name: 'SAP Beta' }).expect(201);
    const t = (await request(app).post('/api/templates').set(bearer(jwt.sinosbyte)).send({ name: 'M', description: '', ...base }).expect(201)).body.id;
    return t;
  }

  test('a company administrator sees only their company, newest first', async () => {
    await seed();
    const r = (await audit('ana').expect(200)).body;
    expect(r.items.map((i: any) => i.action)).toEqual(['user.password_reset', 'user.created', 'user.created']);
    expect(r.items.map((i: any) => i.target.name)).toEqual(['caio', 'caio', 'bia']);
    expect(r.items[0].actor).toMatchObject({ name: 'sinosbyte', role: 'platform_admin' });
    expect(r.total).toBe(3);
    await audit('ana', `?companyId=${await companyOf('carla')}`).expect(403);
  });

  test('a member and an integration token see nothing', async () => {
    await audit('joao').expect(403);
    const tok = (await request(app).post('/api/tokens').set(bearer(jwt.ana)).send({ name: 'SAP' }).expect(201)).body.token;
    await request(app).get('/api/audit').set(bearer(tok)).expect(403);
  });

  test('the Sinosbyte sees all of the platform and, of a client, only administrators and what it did', async () => {
    await seed();
    const platform = (await audit('sinosbyte').expect(200)).body.items.map((i: any) => i.action);
    expect(platform).toEqual(['template.created']);
    const acme = (await audit('sinosbyte', `?companyId=${await companyOf('ana')}`).expect(200)).body.items;
    // the member bia is not shown; the administrator caio and what the Sinosbyte did are
    expect(acme.map((i: any) => `${i.action}:${i.target.name}`)).toEqual(['user.password_reset:caio', 'user.created:caio']);
    const beta = (await audit('sinosbyte', `?companyId=${await companyOf('carla')}`).expect(200)).body.items;
    expect(beta).toEqual([]);   // a token of the client is the client's business
  });

  test('filters and pages: action, who acted, period', async () => {
    await seed();
    expect((await audit('ana', '?action=user.created').expect(200)).body.total).toBe(2);
    expect((await audit('ana', `?actorId=${await idOf('sinosbyte')}`).expect(200)).body.total).toBe(1);
    const p = (await audit('ana', '?limit=2&offset=2').expect(200)).body;
    expect(p.items).toHaveLength(1);
    expect(p.total).toBe(3);
    expect((await audit('ana', `?from=${encodeURIComponent(new Date(Date.now() + 60000).toISOString())}`).expect(200)).body.total).toBe(0);
    await audit('ana', '?action=DROP TABLE').expect(400);
    await audit('ana', '?limit=1000').expect(400);
  });
});

describe('the address is kept as people know it', () => {
  test('an IPv4 address seen through IPv6 is kept as IPv4; anything else as it came', () => {
    expect(plainIp('::ffff:10.1.1.102')).toBe('10.1.1.102');
    expect(plainIp('::FFFF:192.168.0.7')).toBe('192.168.0.7');
    expect(plainIp('10.1.1.102')).toBe('10.1.1.102');
    expect(plainIp('::1')).toBe('::1');
    expect(plainIp('2001:db8::ffff:1')).toBe('2001:db8::ffff:1');
    expect(plainIp('::ffff:abcd')).toBe('::ffff:abcd');
    expect(plainIp(undefined)).toBeNull();
  });
});

describe('deleting a company and the 12 months', () => {
  test('a deleted company takes its events; the platform keeps one record of the deletion', async () => {
    const beta = await companyOf('carla');
    await request(app).post('/api/tokens').set(bearer(jwt.carla)).send({ name: 'SAP Beta' }).expect(201);
    await request(app).patch(`/api/companies/${beta}`).set(bearer(jwt.sinosbyte)).send({ active: false }).expect(200);
    await request(app).delete(`/api/companies/${beta}`).set(bearer(jwt.sinosbyte)).send({ confirmName: 'Beta' }).expect(204);
    expect(await rows(sql`SELECT * FROM audit_events WHERE company_id = ${beta}`)).toEqual([]);
    const e = await last();
    expect(e).toMatchObject({ action: 'company.deleted', company_id: await companyOf('sinosbyte'), target_name: 'Beta', actor_name: 'sinosbyte' });
    expect(e.details).toEqual({ users: 1, designs: 0 });
  });

  test('events older than 12 months are purged; newer ones stay', async () => {
    const acme = await companyOf('ana');
    await run(sql`INSERT INTO audit_events (company_id, action, at) VALUES
      (${acme}, 'user.created', now() - interval '13 months'),
      (${acme}, 'user.created', now() - interval '11 months'),
      (${acme}, 'user.created', now())`);
    expect(await purgeOldAuditEvents()).toBe(1);
    expect((await rows(sql`SELECT * FROM audit_events`)).length).toBe(2);
  });

  test('the migration only adds the table: running it again changes nothing', async () => {
    const migration = fs.readFileSync(path.join(__dirname, '..', '..', 'drizzle', '0016_audit_events.sql'), 'utf8');
    await run(sql`INSERT INTO audit_events (company_id, action) VALUES (1, 'user.created')`);
    await run(sql.raw(migration));
    expect((await rows(sql`SELECT * FROM audit_events`)).length).toBe(1);
  });
});
