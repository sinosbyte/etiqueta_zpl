// Access validity of a company (2026-12-04) on the screens: the dates of the console, the warning for a past date, the
// account store when the server says the period is over, and the sentences of the audit log. The blocking itself is the
// server's and is tested there.

/* eslint-disable @typescript-eslint/no-explicit-any */
import * as fs from 'fs';
import * as path from 'path';

const storage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
  setItem: (k: string, v: string) => { storage.set(k, v); },
  removeItem: (k: string) => { storage.delete(k); },
};

jest.mock('../src/utils/authClient', () => ({ API_BASE: '', getToken: () => 'jwt', saveToken: jest.fn(), triggerOn401: jest.fn(), refreshAccessToken: jest.fn(async () => null) }));

const meAnswer: any = { current: null };
jest.mock('../src/utils/accountClient', () => ({
  getMe: jest.fn(async () => { if (meAnswer.current instanceof Error) throw meAnswer.current; return meAnswer.current; }),
}));

import { accessKey, blocksNow, createdDay, formatDay, maskDay, parseDay } from '../src/utils/companyAccess';
import { useAccountStore } from '../src/store/useAccountStore';
import { apiFetch, apiFetchBlob } from '../src/utils/apiClient';
import { auditDetail, auditText } from '../src/utils/audit';
import { t, useLangStore } from '../src/i18n';

const SUGGESTED = 'O período de acesso desta empresa expirou. Entre em contato com o administrador para regularizar o acesso.';
const me = (accessExpired: boolean): any => ({ userId: 1, username: 'eu', email: null, role: 'member', company: { id: 10, name: 'Acme', accessExpired }, mustChangePassword: false });
const answer = (status: number, body: unknown) => jest.fn(async () => ({
  status, ok: status < 400, headers: { get: () => null }, text: async () => JSON.stringify(body), json: async () => body,
}));
const refused = { error: 'Company access period has expired', code: 'company-access-expired' };

beforeEach(() => { useLangStore.setState({ lang: 'pt-BR' }); useAccountStore.getState().clear(); meAnswer.current = null; });

describe('the dates of the console', () => {
  test('are written DD/MM/AAAA without passing through a time zone', () => {
    expect(formatDay('2026-12-10')).toBe('10/12/2026');
    expect(formatDay('2027-01-01')).toBe('01/01/2027');
    expect(formatDay(null)).toBe('');
  });

  test('are read back only when they are real days', () => {
    expect(parseDay('10/12/2026')).toBe('2026-12-10');
    expect(parseDay(' 29/02/2028 ')).toBe('2028-02-29');
    for (const bad of ['29/02/2026', '31/04/2026', '10/13/2026', '00/01/2026', '1/1/2026', '2026-12-10', '10/12/26', '10/12/1999', '', 'abc']) {
      expect([bad, parseDay(bad)]).toEqual([bad, null]);
    }
  });

  test('get their slashes while typed', () => {
    expect(['1', '10', '101', '1012', '10122', '10122026', '10/12/2026', '10122026999', 'a1b0'].map(maskDay))
      .toEqual(['1', '10', '10/1', '10/12', '10/12/2', '10/12/2026', '10/12/2026', '10/12/2026', '10']);
  });

  test('warn only when the day is already over in São Paulo', () => {
    const lateOnTheTenth = new Date('2026-12-11T02:59:00Z');
    expect(blocksNow('2026-12-10', lateOnTheTenth)).toBe(false);
    expect(blocksNow('2026-12-09', lateOnTheTenth)).toBe(true);
    expect(blocksNow('2026-12-10', new Date('2026-12-11T03:00:00Z'))).toBe(true);
  });

  test('the creation day of a company is the one of São Paulo, whatever way the server writes the instant', () => {
    expect(createdDay('2026-12-11 01:30:00.123')).toBe('10/12/2026');
    expect(createdDay('2026-12-11T01:30:00.000Z')).toBe('10/12/2026');
    expect(createdDay('2026-12-11 12:00:00+00')).toBe('11/12/2026');
    expect(createdDay('nada')).toBe('');
  });

  test('the three states have their names', () => {
    expect(t(accessKey('none'))).toBe('Sem data definida');
    expect(t(accessKey('active'), { date: '10/12/2026' })).toBe('Ativo até 10/12/2026');
    expect(t(accessKey('expired'), { date: '10/12/2026' })).toBe('Expirado (valeu até 10/12/2026)');
  });
});

describe('an expired company', () => {
  test('is known from "who am I"; check again brings the access back when the server says so', async () => {
    meAnswer.current = me(true);
    await useAccountStore.getState().load();
    expect(useAccountStore.getState().accessExpired).toBe(true);
    expect(await useAccountStore.getState().recheckAccess()).toBe(false);
    meAnswer.current = me(false);
    expect(await useAccountStore.getState().recheckAccess()).toBe(true);
    expect(useAccountStore.getState().accessExpired).toBe(false);
  });

  test('a failed check changes nothing', async () => {
    useAccountStore.setState({ accessExpired: true, me: me(true) });
    meAnswer.current = new Error('offline');
    expect(await useAccountStore.getState().recheckAccess()).toBe(false);
    expect(useAccountStore.getState().accessExpired).toBe(true);
  });

  test('any call refused for it brings the screen, with the message in the language on screen', async () => {
    (globalThis as any).fetch = answer(403, refused);
    await expect(apiFetch('/api/designs')).rejects.toThrow(SUGGESTED);
    expect(useAccountStore.getState().accessExpired).toBe(true);
    useAccountStore.getState().clear();
    expect(useAccountStore.getState().accessExpired).toBe(false);
    await expect(apiFetchBlob('/api/preview')).rejects.toThrow(SUGGESTED);
    expect(useAccountStore.getState().accessExpired).toBe(true);
  });

  test('other refusals do not', async () => {
    (globalThis as any).fetch = answer(403, { error: 'Administrator access required' });
    await expect(apiFetch('/api/companies')).rejects.toThrow();
    expect(useAccountStore.getState().accessExpired).toBe(false);
  });

  test('sees its screen in place of every page, after the temporary password; and no tutorial over it', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.tsx'), 'utf8');
    const order = ['!token)', 'mustChangePassword) {', 'accessExpired) {', "currentView === 'platform'", "currentView === 'my-designs'"];
    const branches = app.slice(app.indexOf('let content'));
    const positions = order.map(s => branches.indexOf(s));
    expect(positions.every(p => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(app).toContain('if (mustChangePassword || accessExpired || (token && !me)) return;');
  });
});

describe('the audit log', () => {
  const event = (from: string | null, to: string | null): any => ({
    id: 1, at: '2026-12-04T15:00:00Z', action: 'company.access_expiry_changed', actor: { id: 1, name: 'sinos', role: 'platform_admin' },
    target: { type: 'company', id: '10', name: 'Acme' }, details: { from, to }, ip: null,
  });

  test('says who changed it, and from which date to which', () => {
    expect(auditText(event(null, '2026-12-31'), t)).toBe('sinos alterou a validade do acesso da empresa Acme');
    expect(auditDetail(event(null, '2026-12-31'), t)).toBe('De Sem data definida para 31/12/2026');
    expect(auditDetail(event('2026-12-31', null), t)).toBe('De 31/12/2026 para Sem data definida');
  });
});
