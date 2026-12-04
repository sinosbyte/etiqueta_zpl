process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://localhost/etiqueta_test';
process.env.JWT_SECRET = 'test-secret';
process.env.NODE_ENV = 'test';

import { eq } from 'drizzle-orm';
import request from 'supertest';
import app from '../app';
import { initDb, _resetDb, getDb } from '../db/database';
import { designsTable, designVersionsTable, templatesTable, usersTable } from '../db/schema';
import { registerUser } from '../auth/authService';
import { generateZpl } from './generator';
import { MAX_ELEMENTS, MAX_TABLE_CELLS, TABLE_MAX_CAPACITY, TABLE_MAX_COLUMNS, tableCells } from './table';
import { Element } from './types';

const text = (i: number): Element => ({ id: `e${i}`, type: 'text', x: 10, y: 10, width: 100, height: 30, value: 'A' });
const texts = (n: number) => Array.from({ length: n }, (_, i) => text(i));

const table = (columns: number, rowsPerPage: number, headerRow?: boolean): Element => ({
  id: 't', type: 'table', x: 0, y: 0, width: 0, height: 0,
  columns: Array.from({ length: columns }, (_, i) => ({ header: 'H', field: `F${i}`, width: 20, align: 'L' as const })),
  rowsPerPage,
  ...(headerRow === undefined ? {} : { headerRow }),
});

// 10 tables of 10 columns x (49 records + header) = exactly the limit
const atCellLimit = () => Array.from({ length: 10 }, () => table(10, 49));
const overCellLimit = () => [...atCellLimit(), table(1, 1, false)];

const label = { labelWidth: 800, labelHeight: 600 };
const saved = { ...label, zpl: '^XA^XZ' };

let auth: { Authorization: string };

beforeAll(async () => { await initDb(); });

beforeEach(async () => {
  const db = getDb();
  await db.delete(designVersionsTable);
  await db.delete(designsTable);
  await db.delete(usersTable);
  await registerUser('limits', 'password123');
  auth = await signIn('limits');
});

async function signIn(username: string) {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'password123' }).expect(200);
  return { Authorization: `Bearer ${res.body.token}` };
}

afterAll(async () => { await _resetDb(); });

const post = (url: string, body: object) => request(app).post(url).set(auth).send(body);

describe('tableCells', () => {
  test('counts the header row, which is there unless turned off, and ignores other elements', () => {
    expect(tableCells([table(3, 4)])).toBe(15);
    expect(tableCells([table(3, 4, false)])).toBe(12);
    expect(tableCells([text(1), table(2, 1, true)])).toBe(4);
    expect(tableCells(overCellLimit())).toBe(MAX_TABLE_CELLS + 1);
  });

  test('two tables of the largest size are far below the limit', () => {
    const largest = table(TABLE_MAX_COLUMNS, TABLE_MAX_CAPACITY);
    expect(tableCells([largest, largest])).toBeLessThan(MAX_TABLE_CELLS / 3);
  });
});

describe.each(['/api/generate-zpl', '/api/expand-zpl'])('%s', url => {
  test('accepts the limit of elements and refuses one more', async () => {
    await post(url, { ...label, elements: texts(MAX_ELEMENTS) }).expect(200);
    const res = await post(url, { ...label, elements: texts(MAX_ELEMENTS + 1) }).expect(400);
    expect(JSON.stringify(res.body)).toContain('Too many elements');
  });

  test('refuses more table cells than the limit', async () => {
    const res = await post(url, { ...label, elements: overCellLimit() }).expect(400);
    expect(JSON.stringify(res.body)).toContain('Too many table cells');
  });
});

test('generate-zpl accepts exactly the limit of table cells', async () => {
  await post('/api/generate-zpl', { ...label, elements: atCellLimit() }).expect(200);
});

describe('saving', () => {
  test('a design over a limit is refused and nothing is stored', async () => {
    await post('/api/designs', { ...saved, name: 'many', elements: texts(MAX_ELEMENTS + 1) }).expect(400);
    await post('/api/designs', { ...saved, name: 'cells', elements: overCellLimit() }).expect(400);
    expect(await getDb().select().from(designsTable)).toHaveLength(0);
  });

  test('a new version and a change of a version are held to the same limits', async () => {
    const { designId } = (await post('/api/designs', { ...saved, name: 'ok', elements: texts(1) }).expect(201)).body;
    await post(`/api/designs/${designId}/versions`, { ...saved, elements: overCellLimit() }).expect(400);
    await request(app).put(`/api/designs/${designId}/versions/1`).set(auth)
      .send({ ...saved, elements: overCellLimit() }).expect(400);
    expect(await getDb().select().from(designVersionsTable)).toHaveLength(1);
  });

  test('a template over a limit is refused', async () => {
    await registerUser('platform', 'password123');
    await getDb().update(usersTable).set({ isAdmin: true, role: 'platform_admin' }).where(eq(usersTable.username, 'platform'));
    await request(app).post('/api/templates').set(await signIn('platform'))
      .send({ ...saved, name: 'big', elements: overCellLimit() }).expect(400);
    expect(await getDb().select().from(templatesTable).where(eq(templatesTable.name, 'big'))).toHaveLength(0);
  });
});

test('the generator itself draws nothing for a table with more columns than allowed', () => {
  const zpl = generateZpl({ ...label, elements: [table(TABLE_MAX_COLUMNS + 1, 1)] });
  expect(zpl).not.toContain('^FD');
  expect(zpl).not.toContain('^GB');
});
