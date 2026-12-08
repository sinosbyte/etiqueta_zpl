process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://localhost/etiqueta_test';
process.env.JWT_SECRET = 'test-secret';
process.env.NODE_ENV = 'test';

import request from 'supertest';
import { sql } from 'drizzle-orm';
import app from '../app';
import { initDb, _resetDb, getDb } from '../db/database';
import { _setMailForTests, OutgoingMail } from '../mail/mailer';

/**
 * E-mail confirmation and password recovery (O3). Without e-mail settings nothing changes; with them: the sign-up sends
 * a confirmation link; the password is reset only through a confirmed e-mail; asking never tells whether an e-mail
 * exists; a link works once, in time, for its purpose and only while the e-mail is the same; only its hash is stored.
 */

jest.setTimeout(30000);

const run = (q: ReturnType<typeof sql>) => getDb().execute(q);
const rows = async (q: ReturnType<typeof sql>) => (await run(q)).rows as any[];
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

let outbox: OutgoingMail[] = [];
let failing = false;
const enableMail = () => _setMailForTests({ send: async m => { if (failing) throw new Error('smtp down'); outbox.push(m); } });

/** The background sends finish a moment after the answer */
async function settle(n = 1) {
  for (let i = 0; i < 100 && outbox.length < n; i++) await new Promise(r => setTimeout(r, 20));
  await new Promise(r => setTimeout(r, 50));
}
const tokenOf = (m: OutgoingMail, path: string) => {
  const found = m.text.match(new RegExp(`https://zpl\\.example\\.test${path}#token=([A-Za-z0-9_-]+)`));
  if (!found) throw new Error('no link in: ' + m.text);
  return found[1];
};

const signUp = (over: Record<string, unknown> = {}) => request(app).post('/api/auth/signup')
  .send({ companyName: 'Industria Alfa', username: 'admin.alfa', email: 'ti@alfa.com', password: 'senha-forte-1', ...over });
const login = (username: string, password: string) => request(app).post('/api/auth/login').send({ username, password });
const forgot = (email: string, lang?: string) => request(app).post('/api/auth/forgot-password').send(lang ? { email, lang } : { email });
const confirmVerified = (email: string) => run(sql`UPDATE users SET email_verified_at = now() WHERE email = ${email}`);

beforeAll(async () => { await initDb(); });
beforeEach(async () => {
  for (const t of ['email_tokens', 'audit_events', 'api_tokens', 'refresh_tokens', 'design_test_variants', 'design_versions', 'designs', 'templates', 'users', 'companies']) {
    await run(sql.raw(`DELETE FROM ${t}`));
  }
  outbox = []; failing = false;
  _setMailForTests(null);
});
afterAll(async () => { _setMailForTests(null); await _resetDb(); });

describe('without e-mail settings', () => {
  test('nothing changes: no recovery, no confirmation, the sign-up works as before', async () => {
    expect((await request(app).get('/api/auth/email-features').expect(200)).body).toEqual({ enabled: false });
    await forgot('ti@alfa.com').expect(503);
    const r = await signUp().expect(201);
    await request(app).post('/api/me/email-verification').set(bearer(r.body.token)).send({}).expect(503);
    const me = (await request(app).get('/api/me').set(bearer(r.body.token)).expect(200)).body;
    expect(me.emailVerified).toBe(false);
    expect((await rows(sql`SELECT count(*)::int AS n FROM email_tokens`))[0].n).toBe(0);
  });
});

describe('confirming the e-mail', () => {
  test('the sign-up sends the link; opening it confirms the e-mail; it works once', async () => {
    enableMail();
    expect((await request(app).get('/api/auth/email-features').expect(200)).body).toEqual({ enabled: true });
    const r = await signUp({ lang: 'en' }).expect(201);
    await settle();
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toBe('ti@alfa.com');
    expect(outbox[0].subject).toBe('Confirm your e-mail in ZPL Designer');
    const token = tokenOf(outbox[0], '/confirmar-email');

    expect((await request(app).get('/api/me').set(bearer(r.body.token))).body.emailVerified).toBe(false);
    await request(app).post('/api/auth/confirm-email').send({ token }).expect(204);
    expect((await request(app).get('/api/me').set(bearer(r.body.token))).body.emailVerified).toBe(true);
    expect((await request(app).post('/api/auth/confirm-email').send({ token }).expect(400)).body.error).toBe('Invalid or expired link');
  });

  test('only the hash of the token is stored', async () => {
    enableMail();
    await signUp().expect(201);
    await settle();
    const token = tokenOf(outbox[0], '/confirmar-email');
    const [row] = await rows(sql`SELECT token_hash, purpose, email FROM email_tokens`);
    expect(row.purpose).toBe('verify_email');
    expect(row.email).toBe('ti@alfa.com');
    expect(row.token_hash).not.toContain(token);
    expect(JSON.stringify(await rows(sql`SELECT * FROM email_tokens`))).not.toContain(token);
  });

  test('asking again: Portuguese by default, once a minute, and refused when already confirmed', async () => {
    const r = await signUp().expect(201);
    enableMail();
    await request(app).post('/api/me/email-verification').set(bearer(r.body.token)).send({}).expect(202);
    await request(app).post('/api/me/email-verification').set(bearer(r.body.token)).send({}).expect(202);
    expect(outbox).toHaveLength(1);
    expect(outbox[0].subject).toBe('Confirme seu e-mail no ZPL Designer');
    await request(app).post('/api/auth/confirm-email').send({ token: tokenOf(outbox[0], '/confirmar-email') }).expect(204);
    expect((await request(app).post('/api/me/email-verification').set(bearer(r.body.token)).send({}).expect(409)).body.error)
      .toBe('E-mail already confirmed');
  });

  test('when the e-mail server fails the user is told, and may ask again at once', async () => {
    const r = await signUp().expect(201);
    enableMail();
    failing = true;
    expect((await request(app).post('/api/me/email-verification').set(bearer(r.body.token)).send({}).expect(502)).body.error)
      .toBe('The e-mail could not be sent');
    failing = false;
    await request(app).post('/api/me/email-verification').set(bearer(r.body.token)).send({}).expect(202);
    expect(outbox).toHaveLength(1);
  });

  test('a new e-mail is not confirmed and gets its own link; the old link stops working', async () => {
    enableMail();
    const r = await signUp().expect(201);
    await settle();
    const oldToken = tokenOf(outbox[0], '/confirmar-email');
    await run(sql`UPDATE email_tokens SET created_at = now() - interval '5 minutes'`);
    await request(app).patch('/api/me').set(bearer(r.body.token)).send({ email: 'novo@alfa.com', currentPassword: 'senha-forte-1' }).expect(200);
    await settle(2);
    expect(outbox[1].to).toBe('novo@alfa.com');
    await request(app).post('/api/auth/confirm-email').send({ token: oldToken }).expect(400);
    await request(app).post('/api/auth/confirm-email').send({ token: tokenOf(outbox[1], '/confirmar-email') }).expect(204);

    // ...and changing it again takes the confirmation away
    await request(app).patch('/api/me').set(bearer(r.body.token)).send({ email: 'outro@alfa.com', currentPassword: 'senha-forte-1' }).expect(200);
    expect((await request(app).get('/api/me').set(bearer(r.body.token))).body.emailVerified).toBe(false);
  });

  test('an administrator changing the e-mail of a user takes the confirmation away', async () => {
    const r = await signUp().expect(201);
    const created = await request(app).post('/api/users').set(bearer(r.body.token)).send({ username: 'ana', email: 'ana@alfa.com' }).expect(201);
    await confirmVerified('ana@alfa.com');
    await request(app).patch(`/api/users/${created.body.user?.id ?? created.body.id}`).set(bearer(r.body.token)).send({ email: 'ana2@alfa.com' }).expect(200);
    expect((await rows(sql`SELECT email_verified_at FROM users WHERE username = 'ana'`))[0].email_verified_at).toBeNull();
  });
});

describe('recovering the password', () => {
  async function confirmedAccount() {
    const r = await signUp().expect(201);
    await confirmVerified('ti@alfa.com');
    enableMail();
    return r;
  }

  test('the link sets a new password, ends every session and is recorded', async () => {
    const r = await confirmedAccount();
    const refresh = String(r.headers['set-cookie']).match(/zpl_refresh=([^;]+)/)![1];
    expect((await forgot('TI@alfa.com').expect(202)).body).toEqual({ ok: true });
    await settle();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: 'ti@alfa.com', subject: 'Redefinição de senha do ZPL Designer' });
    expect(outbox[0].text).toContain('admin.alfa');
    const token = tokenOf(outbox[0], '/redefinir-senha');

    await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'nova-senha-2' }).expect(204);
    await login('admin.alfa', 'senha-forte-1').expect(401);
    await login('admin.alfa', 'nova-senha-2').expect(200);
    await request(app).post('/api/auth/refresh').set('Cookie', `zpl_refresh=${refresh}`).expect(401);
    const [event] = await rows(sql`SELECT action, actor_name, target_name FROM audit_events WHERE action = 'account.password_reset_by_email'`);
    expect(event).toEqual({ action: 'account.password_reset_by_email', actor_name: 'admin.alfa', target_name: 'admin.alfa' });
    expect(JSON.stringify(await rows(sql`SELECT * FROM audit_events`))).not.toContain(token);

    await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'outra-senha-3' }).expect(400);
  });

  test('the answer is the same for an unknown e-mail, and nothing is sent', async () => {
    await confirmedAccount();
    const known = await forgot('ti@alfa.com').expect(202);
    const unknown = await forgot('ninguem@alfa.com').expect(202);
    expect(unknown.body).toEqual(known.body);
    await settle();
    expect(outbox.map(m => m.to)).toEqual(['ti@alfa.com']);
  });

  test('an e-mail that was never confirmed receives no link', async () => {
    await signUp().expect(201);
    enableMail();
    await settle();
    outbox = [];
    await forgot('ti@alfa.com').expect(202);
    await settle();
    expect(outbox).toHaveLength(0);
  });

  test('no link for a deactivated user or company', async () => {
    await confirmedAccount();
    await run(sql`UPDATE users SET active = false`);
    await forgot('ti@alfa.com').expect(202);
    await run(sql`UPDATE users SET active = true; UPDATE companies SET active = false`);
    await forgot('ti@alfa.com').expect(202);
    await settle();
    expect(outbox).toHaveLength(0);
  });

  test('one e-mail every two minutes per user, and the new link replaces the old one', async () => {
    await confirmedAccount();
    await forgot('ti@alfa.com').expect(202);
    await settle();
    await forgot('ti@alfa.com').expect(202);
    await settle();
    expect(outbox).toHaveLength(1);
    const first = tokenOf(outbox[0], '/redefinir-senha');
    await run(sql`UPDATE email_tokens SET created_at = now() - interval '3 minutes'`);
    await forgot('ti@alfa.com', 'en').expect(202);
    await settle(2);
    expect(outbox[1].subject).toBe('Reset your ZPL Designer password');
    await request(app).post('/api/auth/reset-password').send({ token: first, newPassword: 'nova-senha-2' }).expect(400);
    await request(app).post('/api/auth/reset-password').send({ token: tokenOf(outbox[1], '/redefinir-senha'), newPassword: 'nova-senha-2' }).expect(204);
  });

  test('an expired link, a link of the other kind and a link for an e-mail changed since do not work', async () => {
    const r = await confirmedAccount();
    await forgot('ti@alfa.com').expect(202);
    await settle();
    const token = tokenOf(outbox[0], '/redefinir-senha');
    await run(sql`UPDATE email_tokens SET expires_at = now() - interval '1 second'`);
    await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'nova-senha-2' }).expect(400);

    // A confirmation link is not a reset link
    await run(sql`UPDATE users SET email_verified_at = NULL`);
    await request(app).post('/api/me/email-verification').set(bearer(r.body.token)).send({}).expect(202);
    const verify = tokenOf(outbox[1], '/confirmar-email');
    await request(app).post('/api/auth/reset-password').send({ token: verify, newPassword: 'nova-senha-2' }).expect(400);

    // The e-mail changes after the link was sent
    await confirmVerified('ti@alfa.com');
    await run(sql`DELETE FROM email_tokens`);
    await forgot('ti@alfa.com').expect(202);
    await settle(3);
    const later = tokenOf(outbox[2], '/redefinir-senha');
    await run(sql`UPDATE users SET email = 'outro@alfa.com'`);
    await request(app).post('/api/auth/reset-password').send({ token: later, newPassword: 'nova-senha-2' }).expect(400);
    await login('admin.alfa', 'senha-forte-1').expect(200);
  });

  test('a temporary password is replaced: no change is asked at the next login', async () => {
    await confirmedAccount();
    await run(sql`UPDATE users SET must_change_password = true`);
    await forgot('ti@alfa.com').expect(202);
    await settle();
    await request(app).post('/api/auth/reset-password').send({ token: tokenOf(outbox[0], '/redefinir-senha'), newPassword: 'nova-senha-2' }).expect(204);
    expect((await login('admin.alfa', 'nova-senha-2').expect(200)).body.mustChangePassword).toBe(false);
  });

  test('bad requests are refused before anything happens', async () => {
    await confirmedAccount();
    await forgot('not-an-email').expect(400);
    await request(app).post('/api/auth/forgot-password').send({ email: 'ti@alfa.com', extra: 1 }).expect(400);
    await request(app).post('/api/auth/reset-password').send({ token: 'short', newPassword: 'nova-senha-2' }).expect(400);
    await request(app).post('/api/auth/reset-password').send({ token: 'x'.repeat(43), newPassword: '1234567' }).expect(400);
    await request(app).post('/api/auth/reset-password').send({ token: 'a'.repeat(30) + '<script>', newPassword: 'nova-senha-2' }).expect(400);
    await request(app).post('/api/auth/confirm-email').send({ token: 'x'.repeat(43) }).expect(400);
    await settle();
    expect(outbox).toHaveLength(0);
  });
});
