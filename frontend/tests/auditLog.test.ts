// O6, etapa 2 (01/12/2026): the Registro tab turns each event of the audit log into a sentence, with filters by period
// and type. These test the logic behind it; the screen itself was checked in the browser.
import * as fs from 'fs';
import * as path from 'path';

jest.mock('../src/utils/authClient', () => ({ API_BASE: '', getToken: () => null, saveToken: jest.fn(), triggerOn401: jest.fn(), refreshAccessToken: jest.fn(async () => null) }));

import {
  AUDIT_ACTIONS, AuditItem, auditDetail, auditIp, auditQueryString, auditText, auditWhen, periodFrom,
} from '../src/utils/audit';
import { t, useLangStore } from '../src/i18n';
import { en } from '../src/i18n/en';
import { ptBR } from '../src/i18n/pt-BR';

const item = (over: Partial<AuditItem>): AuditItem => ({
  id: 1, at: '2026-11-30T17:05:00.000Z', action: 'user.deleted',
  actor: { id: 2, name: 'ana', role: 'company_admin' }, target: { type: 'user', id: '3', name: 'joao' }, details: {}, ip: '10.1.1.5',
  ...over,
});

beforeEach(() => useLangStore.setState({ lang: 'pt-BR' }));

describe('the events the screen knows', () => {
  test('are exactly the events the server writes', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'backend', 'src', 'audit', 'auditService.ts'), 'utf8');
    const block = src.slice(src.indexOf('export type AuditAction'), src.indexOf('export interface AuditActor'));
    const server = [...block.matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(m => m[1]).sort();
    expect([...AUDIT_ACTIONS].sort()).toEqual(server);
  });

  test('each has a name for the filter and a sentence, in both languages', () => {
    for (const a of AUDIT_ACTIONS) {
      for (const dict of [en, ptBR] as Record<string, string>[]) {
        expect(dict[`audit.kind.${a}`]).toBeTruthy();
        expect(dict[`audit.action.${a}`]).toContain('{actor}');
      }
    }
  });
});

describe('the sentence of an event', () => {
  test('who did what to whom, in the language of the screen', () => {
    expect(auditText(item({}), t)).toBe('ana excluiu o usuário joao');
    useLangStore.setState({ lang: 'en' });
    expect(auditText(item({}), t)).toBe('ana deleted the user joao');
  });

  test('without a person behind it, "Sistema"; an unknown event shows its code', () => {
    expect(auditText(item({ action: 'account.password_changed', actor: { id: null, name: null, role: null } }), t)).toBe('Sistema trocou a própria senha');
    expect(auditText(item({ action: 'other.thing' }), t)).toBe('ana: other.thing');
  });

  test('the complement: role from → to, the old name, what went with a company, the role of a new user', () => {
    expect(auditDetail(item({ action: 'user.role_changed', details: { from: 'member', to: 'company_admin' } }), t)).toBe('De Usuário para Administrador da empresa');
    expect(auditDetail(item({ action: 'design.renamed', details: { from: 'Etiqueta', to: 'Etiqueta UC' } }), t)).toBe('Nome anterior: Etiqueta');
    expect(auditDetail(item({ action: 'company.deleted', details: { users: 3, designs: 7 } }), t)).toBe('Junto foram 3 usuário(s) e 7 design(s)');
    expect(auditDetail(item({ action: 'user.created', details: { role: 'member' } }), t)).toBe('Como Usuário');
    expect(auditDetail(item({ action: 'user.deleted' }), t)).toBeNull();
  });
});

describe('filters and the request', () => {
  test('a period counts back from now; "12 months" sends no start', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    expect(periodFrom('7d', now)?.toISOString()).toBe('2026-11-24T12:00:00.000Z');
    expect(periodFrom('90d', now)?.toISOString()).toBe('2026-09-02T12:00:00.000Z');
    expect(periodFrom('all', now)).toBeUndefined();
  });

  test('the query sends only what is set', () => {
    expect(auditQueryString({ limit: 50, offset: 0 })).toBe('limit=50&offset=0');
    expect(auditQueryString({ companyId: 7, from: new Date('2026-11-24T12:00:00Z'), action: 'user.deleted', limit: 50, offset: 50 }))
      .toBe('companyId=7&from=2026-11-24T12%3A00%3A00.000Z&action=user.deleted&limit=50&offset=50');
  });

  test('the address without the IPv6 prefix of an IPv4 address (also in records written before)', () => {
    expect(auditIp('::ffff:10.1.1.102')).toBe('10.1.1.102');
    expect(auditIp('10.1.1.102')).toBe('10.1.1.102');
    expect(auditIp('::1')).toBe('::1');
    expect(auditIp(null)).toBe('—');
  });

  test('date and time as day/month/year and hour:minute', () => {
    const text = auditWhen('2026-11-30T17:05:00.000Z', 'pt-BR');
    expect(text).toMatch(/^\d{2}\/\d{2}\/\d{4},? \d{2}:\d{2}$/);
    expect(text).toContain('/2026');
  });
});
