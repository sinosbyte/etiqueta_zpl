process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://localhost/etiqueta_test';
process.env.JWT_SECRET = 'test-secret';
process.env.NODE_ENV = 'test';

import request from 'supertest';
import { sql } from 'drizzle-orm';
import app from '../app';
import { initDb, _resetDb, getDb } from '../db/database';
import { registerUser } from '../auth/authService';
import { _setAccessClock } from '../auth/companyAccess';

/**
 * Access validity of a company, end to end: what an expired company can and cannot do with a session and with its
 * integration token (the requests the SAP capture sends), who may change the date, and the audit. The clock is fixed.
 */

// Every test signs up and logs in several users (bcrypt each): on the slower CI runner that passes 5 s
jest.setTimeout(30000);

const EXPIRED = 'Company access period has expired';
const CODE = 'company-access-expired';
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
/** The header the SAP sends: HTTP Basic, any user, the token as the password (SM59 destination) */
const sapAuth = (token: string) => ({ Authorization: 'Basic ' + Buffer.from(`SAP:${token}`).toString('base64') });
const payload = { zpl: '^XA^FO10,10^A0N,30,30^FDX^FS^XZ', elements: [], labelWidth: 800, labelHeight: 600 };
const run = (q: ReturnType<typeof sql>) => getDb().execute(q);
const rows = async (q: ReturnType<typeof sql>) => (await run(q)).rows as any[];
const setClock = (iso: string) => _setAccessClock(() => new Date(iso));

const login = (username: string, password = 'password123') => request(app).post('/api/auth/login').send({ username, password });
const jwtOf = async (username: string) => (await login(username).expect(200)).body.token as string;
const companyId = async (username: string) => (await rows(sql`SELECT company_id AS id FROM users WHERE username = ${username}`))[0].id as number;

let plat: string, acme: string, other: string;
let acmeId: number, otherId: number, platId: number;
let designId: number, sapToken: string, otherToken: string;

const setDate = (id: number, accessExpiresOn: string | null, as = plat) =>
  request(app).patch(`/api/companies/${id}`).set(bearer(as)).send({ accessExpiresOn });
const storedDate = async (id: number) => (await rows(sql`SELECT access_expires_on::text AS d FROM companies WHERE id = ${id}`))[0].d;

beforeAll(async () => { await initDb(); });
beforeEach(async () => {
  setClock('2026-12-04T15:00:00Z');
  for (const t of ['audit_events', 'api_tokens', 'refresh_tokens', 'design_test_variants', 'design_versions', 'designs', 'templates', 'users', 'companies']) {
    await run(sql.raw(`DELETE FROM ${t}`));
  }
  await registerUser('plataforma', 'password123');
  await run(sql`UPDATE users SET role = 'platform_admin', is_admin = true WHERE username = 'plataforma'`);
  await run(sql`UPDATE companies SET name = 'Plataforma Sinosbyte', is_platform = true WHERE name = 'plataforma'`);
  await registerUser('acme', 'password123');
  await registerUser('outra', 'password123');
  [plat, acme, other] = [await jwtOf('plataforma'), await jwtOf('acme'), await jwtOf('outra')];
  [platId, acmeId, otherId] = [await companyId('plataforma'), await companyId('acme'), await companyId('outra')];
  designId = (await request(app).post('/api/designs').set(bearer(acme)).send({ name: 'Palete', ...payload }).expect(201)).body.designId;
  sapToken = (await request(app).post('/api/tokens').set(bearer(acme)).send({ name: 'SAP' }).expect(201)).body.token;
  otherToken = (await request(app).post('/api/tokens').set(bearer(other)).send({ name: 'SAP' }).expect(201)).body.token;
});
afterEach(() => _setAccessClock());
afterAll(async () => { await _resetDb(); });

/** One request for every protected area */
const protectedCalls = (t: string): [string, () => request.Test][] => [
  ['list designs', () => request(app).get('/api/designs').set(bearer(t))],
  ['open a design', () => request(app).get(`/api/designs/${designId}`).set(bearer(t))],
  ['create a design', () => request(app).post('/api/designs').set(bearer(t)).send({ name: 'Novo', ...payload })],
  ['save a version', () => request(app).post(`/api/designs/${designId}/versions`).set(bearer(t)).send(payload)],
  ['overwrite a version', () => request(app).put(`/api/designs/${designId}/versions/1`).set(bearer(t)).send(payload)],
  ['rename a design', () => request(app).patch(`/api/designs/${designId}`).set(bearer(t)).send({ name: 'Outro nome' })],
  ['delete a design', () => request(app).delete(`/api/designs/${designId}`).set(bearer(t))],
  ['test variants', () => request(app).get(`/api/designs/${designId}/variants`).set(bearer(t))],
  ['templates', () => request(app).get('/api/templates').set(bearer(t))],
  ['users', () => request(app).get('/api/users').set(bearer(t))],
  ['create a user', () => request(app).post('/api/users').set(bearer(t)).send({ username: 'novo.u', email: 'novo@acme.com' })],
  ['tokens', () => request(app).get('/api/tokens').set(bearer(t))],
  ['create a token', () => request(app).post('/api/tokens').set(bearer(t)).send({ name: 'Mais um' })],
  ['audit log', () => request(app).get('/api/audit').set(bearer(t))],
  ['labelary quota', () => request(app).get('/api/labelary/status').set(bearer(t))],
  ['generate ZPL', () => request(app).post('/api/generate-zpl').set(bearer(t)).send({ elements: [], labelWidth: 800, labelHeight: 600 })],
  ['parse ZPL', () => request(app).post('/api/parse-zpl').set(bearer(t)).send({ zpl: '^XA^XZ' })],
  ['companies', () => request(app).get('/api/companies').set(bearer(t))],
  ['change the own e-mail', () => request(app).patch('/api/me').set(bearer(t)).send({ email: 'x@acme.com', currentPassword: 'password123' })],
];

describe('a company without a date, or within it', () => {
  test('existing companies have no date and work as before, whatever the day', async () => {
    setClock('2099-01-01T12:00:00Z');
    await request(app).get('/api/designs').set(bearer(await jwtOf('acme'))).expect(200);
    await request(app).get(`/api/designs/${designId}`).set(sapAuth(sapToken)).expect(200);
    expect((await rows(sql`SELECT count(*)::int AS n FROM companies WHERE access_expires_on IS NOT NULL`))[0].n).toBe(0);
  });

  test('the last day allows everything until 23:59:59 of São Paulo (already the next day in UTC)', async () => {
    await setDate(acmeId, '2026-12-10').expect(200);
    await request(app).get('/api/designs').set(bearer(acme)).expect(200);
    setClock('2026-12-11T02:59:59Z');
    const jwt = await jwtOf('acme');
    await request(app).get('/api/designs').set(bearer(jwt)).expect(200);
    await request(app).post(`/api/designs/${designId}/versions`).set(bearer(jwt)).send(payload).expect(201);
    await request(app).put(`/api/designs/${designId}/versions/2`).set(bearer(jwt)).send(payload).expect(200);
    await request(app).get(`/api/designs/${designId}`).set(sapAuth(sapToken)).expect(200);
    expect((await request(app).get('/api/me').set(bearer(jwt)).expect(200)).body.company.accessExpired).toBe(false);
  });
});

describe('an expired company, session', () => {
  beforeEach(async () => {
    await setDate(acmeId, '2026-12-10').expect(200);
    setClock('2026-12-11T03:00:00Z');   // 00:00 of the 11th in São Paulo
    acme = await jwtOf('acme');
  });

  test('every protected call is refused with the same clear answer, and nothing changes', async () => {
    const count = () => rows(sql`SELECT (SELECT count(*) FROM users)::int AS u, (SELECT count(*) FROM designs)::int AS d,
      (SELECT count(*) FROM design_versions)::int AS v, (SELECT count(*) FROM api_tokens WHERE revoked_at IS NULL)::int AS t,
      (SELECT name FROM designs LIMIT 1) AS name, (SELECT bool_and(active) FROM companies) AS active`);
    const before = await count();
    for (const [what, call] of protectedCalls(acme)) {
      const res = await call();
      expect([what, res.status, res.body.error, res.body.code]).toEqual([what, 403, EXPIRED, CODE]);
    }
    expect(await count()).toEqual(before);
  });

  test('login, refresh, "who am I" and logout still work, and say why', async () => {
    const agent = request.agent(app);
    const logged = await agent.post('/api/auth/login').send({ username: 'acme', password: 'password123' }).expect(200);
    const refreshed = await agent.post('/api/auth/refresh').set('Origin', 'http://localhost:5173').expect(200);
    for (const t of [logged.body.token, refreshed.body.token]) {
      const me = (await request(app).get('/api/me').set(bearer(t)).expect(200)).body;
      expect(me.company).toEqual({ id: acmeId, name: 'acme', isPlatform: false, accessExpired: true });
      // The refreshed session is as blocked as the first
      await request(app).get('/api/designs').set(bearer(t)).expect(403);
    }
    await agent.post('/api/auth/logout').set('Origin', 'http://localhost:5173').expect(204);
  });

  test('changing the own password works and the new session stays blocked', async () => {
    const res = await request(app).post('/api/auth/change-password').set(bearer(acme))
      .send({ currentPassword: 'password123', newPassword: 'outrasenha456' }).expect(200);
    expect((await request(app).get('/api/designs').set(bearer(res.body.token)).expect(403)).body.code).toBe(CODE);
  });

  test('a temporary password: it is changed first, and the company stays blocked', async () => {
    await run(sql`UPDATE users SET must_change_password = true WHERE username = 'acme'`);
    expect((await request(app).get('/api/designs').set(bearer(acme)).expect(403)).body.error).toBe('Password change required');
    const res = await request(app).post('/api/auth/change-password').set(bearer(acme))
      .send({ currentPassword: 'password123', newPassword: 'outrasenha456' }).expect(200);
    expect((await request(app).get('/api/designs').set(bearer(res.body.token)).expect(403)).body.code).toBe(CODE);
  });

  test('nothing sent in the request changes which company is looked at', async () => {
    // Built one at a time: a request created and never sent keeps its server open, and Jest would not end after a failure
    const calls = [
      () => request(app).get(`/api/designs?companyId=${otherId}`),
      () => request(app).get(`/api/users?companyId=${otherId}`),
      () => request(app).get('/api/designs').set('X-Company-Id', String(otherId)),
      () => request(app).post('/api/designs').send({ name: 'Novo', companyId: otherId, accessExpiresOn: null, ...payload }),
    ];
    for (const call of calls) expect((await call().set(bearer(acme)).expect(403)).body.code).toBe(CODE);
  });

  test('another company is not affected, even naming the expired one', async () => {
    await request(app).get('/api/designs').set(bearer(other)).expect(200);
    await request(app).get(`/api/designs?companyId=${acmeId}`).set(bearer(other)).expect(200);
    await request(app).get('/api/designs').set(sapAuth(otherToken)).expect(200);
  });

  test('the Sinosbyte console keeps working on it', async () => {
    const list = (await request(app).get('/api/companies').set(bearer(plat)).expect(200)).body.items;
    expect(list.find((c: any) => c.id === acmeId)).toMatchObject({ accessExpiresOn: '2026-12-10', accessStatus: 'expired', active: true });
    expect(list.find((c: any) => c.id === otherId)).toMatchObject({ accessExpiresOn: null, accessStatus: 'none' });
    await request(app).get(`/api/users?companyId=${acmeId}`).set(bearer(plat)).expect(200);
    await request(app).patch(`/api/companies/${acmeId}`).set(bearer(plat)).send({ name: 'Acme Ltda' }).expect(200);
    await request(app).get('/api/templates').set(bearer(plat)).expect(200);
  });

  test('moving the date forward, or removing it, gives everything back at once, to the same session and token', async () => {
    for (const date of ['2027-12-10', null]) {
      await setDate(acmeId, '2026-12-10').expect(200);
      await request(app).get('/api/designs').set(bearer(acme)).expect(403);
      await setDate(acmeId, date).expect(200);
      expect((await request(app).get('/api/designs').set(bearer(acme)).expect(200)).body.items).toHaveLength(1);
      await request(app).get(`/api/designs/${designId}`).set(sapAuth(sapToken)).expect(200);
    }
  });

  test('a deactivated company is still refused as before, expired or not', async () => {
    await request(app).patch(`/api/companies/${acmeId}`).set(bearer(plat)).send({ active: false }).expect(200);
    expect((await request(app).get('/api/designs').set(bearer(acme)).expect(401)).body.error).toBe('Account disabled');
    await request(app).get('/api/designs').set(sapAuth(sapToken)).expect(401);
  });
});

describe('the SAP capture (integration token, HTTP Basic as the SM59 destination sends it)', () => {
  /** The calls of the SAP: the list, one design, one version of it and the templates */
  const sapCalls = () => ['/api/designs', `/api/designs/${designId}`, `/api/designs/${designId}/versions/1`, '/api/templates'];

  test('a valid company: the same answers as before', async () => {
    await setDate(acmeId, '2026-12-10').expect(200);
    for (const path of sapCalls()) await request(app).get(path).set(sapAuth(sapToken)).expect(200);
  });

  test('turns into 403 (not 401) at 00:00 of São Paulo, in both forms of sending the token', async () => {
    await setDate(acmeId, '2026-12-10').expect(200);
    setClock('2026-12-11T02:59:59Z');
    await request(app).get('/api/designs').set(sapAuth(sapToken)).expect(200);
    setClock('2026-12-11T03:00:00Z');
    for (const path of sapCalls()) {
      for (const header of [sapAuth(sapToken), bearer(sapToken)]) {
        const res = await request(app).get(path).set(header);
        expect([path, res.status, res.body]).toEqual([path, 403, { error: EXPIRED, code: CODE }]);
      }
    }
  });

  test('the token is kept (not revoked) and an invalid one still answers 401', async () => {
    await setDate(acmeId, '2026-12-01').expect(200);
    await request(app).get('/api/designs').set(sapAuth(sapToken)).expect(403);
    expect((await rows(sql`SELECT count(*)::int AS n FROM api_tokens WHERE company_id = ${acmeId} AND revoked_at IS NULL`))[0].n).toBe(1);
    expect((await request(app).get('/api/designs').set(sapAuth('zpd_invalido')).expect(401)).body.error).toBe('Invalid or revoked API token');
  });

  test('an expired company token reaches neither "who am I" nor the password change', async () => {
    await setDate(acmeId, '2026-12-01').expect(200);
    await request(app).get('/api/me').set(sapAuth(sapToken)).expect(403);
    await request(app).post('/api/auth/change-password').set(sapAuth(sapToken)).send({ currentPassword: 'a', newPassword: 'bbbbbbbb' }).expect(403);
  });
});

describe('who may change the date', () => {
  test('the Sinosbyte administrator sets, changes and removes it, and it is kept', async () => {
    for (const date of ['2027-03-31', '2027-06-30', null]) {
      const res = (await setDate(acmeId, date).expect(200)).body;
      expect(res).toMatchObject({ accessExpiresOn: date, accessStatus: date ? 'active' : 'none' });
      expect(await storedDate(acmeId)).toBe(date);
    }
  });

  test('changing something else keeps the date', async () => {
    await setDate(acmeId, '2027-03-31').expect(200);
    const res = (await request(app).patch(`/api/companies/${acmeId}`).set(bearer(plat)).send({ name: 'Acme Ltda' }).expect(200)).body;
    expect(res.accessExpiresOn).toBe('2027-03-31');
  });

  test('nobody of a client company reads or changes any validity, its own included; neither does a token', async () => {
    await setDate(acmeId, '2027-03-31').expect(200);
    const created = (await request(app).post('/api/users').set(bearer(acme)).send({ username: 'comum', email: 'c@acme.com' }).expect(201)).body;
    const temp = (await login('comum', created.temporaryPassword).expect(200)).body.token;
    const member = (await request(app).post('/api/auth/change-password').set(bearer(temp))
      .send({ currentPassword: created.temporaryPassword, newPassword: 'senhadomembro1' }).expect(200)).body.token;
    for (const who of [acme, member, other, sapToken]) {
      await request(app).get('/api/companies').set(bearer(who)).expect(403);
      for (const id of [acmeId, otherId]) await setDate(id, '2099-01-01', who).expect(403);
    }
    expect([await storedDate(acmeId), await storedDate(otherId)]).toEqual(['2027-03-31', null]);
    // "who am I" tells only about the own company, and no date
    const me = (await request(app).get(`/api/me?companyId=${otherId}`).set(bearer(acme)).expect(200)).body;
    expect(me.company).toEqual({ id: acmeId, name: 'acme', isPlatform: false, accessExpired: false });
  });

  test('an expired company administrator cannot give its access back by any request', async () => {
    await setDate(acmeId, '2026-12-01').expect(200);
    await setDate(acmeId, '2099-01-01', acme).expect(403);
    await request(app).patch('/api/me').set(bearer(acme)).send({ accessExpiresOn: '2099-01-01' }).expect(403);
    await request(app).post('/api/auth/change-password').set(bearer(acme))
      .send({ currentPassword: 'password123', newPassword: 'outrasenha456', accessExpiresOn: '2099-01-01' }).expect(200);
    expect(await storedDate(acmeId)).toBe('2026-12-01');
  });

  test('the platform company takes no date', async () => {
    await setDate(platId, '2026-01-01').expect(404);
  });

  test.each(['2026-02-30', '31/12/2026', '2026-12-31T00:00:00Z', '1999-01-01', '', 20261231])('refuses %p', async value => {
    await request(app).patch(`/api/companies/${acmeId}`).set(bearer(plat)).send({ accessExpiresOn: value }).expect(400);
    expect(await storedDate(acmeId)).toBeNull();
  });
});

describe('companies being born', () => {
  test('neither the self sign-up nor the console gives a date; the sign-up is told apart', async () => {
    const form = { companyName: 'Nova SA', username: 'nova.admin', email: 'a@nova.com', password: 'senhaforte1' };
    await request(app).post('/api/auth/signup').send({ ...form, accessExpiresOn: '2099-01-01' }).expect(400);
    await request(app).post('/api/auth/signup').send(form).expect(201);
    const byHand = (await request(app).post('/api/companies').set(bearer(plat))
      .send({ name: 'Manual SA', accessExpiresOn: '2020-01-01', admin: { username: 'manual', email: 'm@manual.com' } }).expect(201)).body.company;
    expect(byHand).toMatchObject({ accessExpiresOn: null, accessStatus: 'none', selfSignedUp: false });
    const list = (await request(app).get('/api/companies').set(bearer(plat)).expect(200)).body.items;
    expect(list.find((c: any) => c.name === 'Nova SA')).toMatchObject({ accessExpiresOn: null, accessStatus: 'none', selfSignedUp: true });
    expect(list.find((c: any) => c.name === 'Manual SA')).toMatchObject({ accessExpiresOn: null, selfSignedUp: false });
  });
});

describe('the audit log', () => {
  const events = () => rows(sql`SELECT company_id, actor_name, target_name, details, platform_visible, at FROM audit_events
    WHERE action = 'company.access_expiry_changed' ORDER BY id`);

  test('records the company, the previous and the new date, who and when; only when it changes', async () => {
    await setDate(acmeId, '2027-03-31').expect(200);
    await setDate(acmeId, '2027-03-31').expect(200);   // the same: no event
    await setDate(acmeId, null).expect(200);
    await setDate(acmeId, null).expect(200);
    const list = await events();
    expect(list.map(e => e.details)).toEqual([{ from: null, to: '2027-03-31' }, { from: '2027-03-31', to: null }]);
    expect(list[0]).toMatchObject({ company_id: acmeId, actor_name: 'plataforma', target_name: 'acme', platform_visible: true });
    expect(list[0].at).toBeTruthy();
  });

  test('a refused change leaves no record; only the company itself sees its own', async () => {
    await setDate(acmeId, '2099-01-01', acme).expect(403);
    await request(app).patch(`/api/companies/${acmeId}`).set(bearer(plat)).send({ accessExpiresOn: 'x' }).expect(400);
    expect(await events()).toHaveLength(0);
    await setDate(acmeId, '2027-03-31').expect(200);
    const q = '/api/audit?action=company.access_expiry_changed';
    expect((await request(app).get(q).set(bearer(acme)).expect(200)).body.items).toHaveLength(1);
    expect((await request(app).get(q).set(bearer(other)).expect(200)).body.items).toHaveLength(0);
  });
});
