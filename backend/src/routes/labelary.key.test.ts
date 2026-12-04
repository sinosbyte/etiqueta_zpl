process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://localhost/etiqueta_test';
process.env.JWT_SECRET = 'test-secret';
process.env.NODE_ENV = 'test';
// A paid plan, with a pretend host and key
process.env.LABELARY_BASE_URL = 'https://plan.example.test/v1/printers/8dpmm/labels';
process.env.LABELARY_API_KEY = 'test-key-123';

import request from 'supertest';
import app from '../app';
import { initDb, _resetDb, getDb } from '../db/database';
import { labelaryBlockTable, labelaryHoldsTable, labelaryRequestsTable, usersTable } from '../db/schema';
import { labelaryGate } from '../labelary';
import { registerUser } from '../auth/authService';

let fetchMock: jest.SpyInstance;
let auth: { Authorization: string };

beforeAll(async () => {
  await initDb();
  const db = getDb();
  await db.delete(usersTable);
  await db.delete(labelaryRequestsTable);
  await db.delete(labelaryHoldsTable);
  await db.delete(labelaryBlockTable);
  await registerUser('paid', 'password123');
  const res = await request(app).post('/api/auth/login').send({ username: 'paid', password: 'password123' }).expect(200);
  auth = { Authorization: `Bearer ${res.body.token}` };
  fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(Buffer.from([1, 2, 3]), { status: 200 }));
});

afterAll(async () => {
  fetchMock.mockRestore();
  labelaryGate.resetForTests();
  delete process.env.LABELARY_BASE_URL;
  delete process.env.LABELARY_API_KEY;
  await _resetDb();
});

test('the request goes to the host of the plan with the key, and a redirect is not followed', async () => {
  await request(app).post('/api/preview').set(auth).send({ zpl: '^XA^XZ', labelWidth: 800, labelHeight: 600 }).expect(200);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(String(url)).toMatch(/^https:\/\/plan\.example\.test\//);
  expect(init.headers['X-API-Key']).toBe('test-key-123');
  expect(init.redirect).toBe('error');
});
