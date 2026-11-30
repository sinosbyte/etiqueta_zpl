// O7 (30/11/2026): Delete is offered only for a deactivated user the actor may manage, and only for a deactivated company
// that is not the actor's own, after its exact name is typed. The server checks the same; this keeps the screen from
// offering what would be refused.
import { canDeleteCompany, canDeleteUser, companyNameConfirmed } from '../src/utils/admin';
import type { Me, UserSummary } from '../src/utils/accountClient';
import { apiMessage, useLangStore } from '../src/i18n';
import { ptBR } from '../src/i18n/pt-BR';
import { en } from '../src/i18n/en';

const me = (role: Me['role'], userId = 1): Me => ({
  userId, username: 'eu', email: null, role, company: { id: 10, name: 'Acme', isPlatform: role === 'platform_admin' }, mustChangePassword: false,
} as Me);
const user = (over: Partial<UserSummary>): UserSummary => ({
  id: 2, username: 'joao', email: null, role: 'member', active: false, mustChangePassword: false, companyId: 10, createdAt: 'x', ...over,
} as UserSummary);

describe('who sees Delete on a user', () => {
  test('only a deactivated user', () => {
    expect(canDeleteUser(me('company_admin'), user({ active: false }))).toBe(true);
    expect(canDeleteUser(me('company_admin'), user({ active: true }))).toBe(false);
  });
  test('never oneself, and a company administrator never a Sinosbyte administrator', () => {
    expect(canDeleteUser(me('company_admin', 2), user({ id: 2 }))).toBe(false);
    expect(canDeleteUser(me('company_admin'), user({ role: 'platform_admin' }))).toBe(false);
    expect(canDeleteUser(me('platform_admin'), user({ role: 'company_admin' }))).toBe(true);
  });
});

describe('who sees Delete on a company', () => {
  test('only a deactivated company that is not the own', () => {
    expect(canDeleteCompany(10, { id: 20, active: false })).toBe(true);
    expect(canDeleteCompany(10, { id: 20, active: true })).toBe(false);
    expect(canDeleteCompany(20, { id: 20, active: false })).toBe(false);
  });
  test('the name typed must be exactly the name: case, accents and spaces count', () => {
    expect(companyNameConfirmed('INBETTA S.A.', 'INBETTA S.A.')).toBe(true);
    expect(companyNameConfirmed('inbetta s.a.', 'INBETTA S.A.')).toBe(false);
    expect(companyNameConfirmed('INBETTA S.A. ', 'INBETTA S.A.')).toBe(false);
    expect(companyNameConfirmed('', 'INBETTA S.A.')).toBe(false);
    expect(companyNameConfirmed('Logística', 'Logistica')).toBe(false);
  });
});

describe('texts', () => {
  test('the new texts exist in both languages', () => {
    for (const key of ['admin.delete', 'admin.deleteUserTitle', 'admin.deleteUserConfirm', 'admin.deleted', 'admin.companyDeleteTitle',
      'admin.companyDeleteIntro', 'admin.companyDeleted', 'admin.companyDeleteType', 'admin.companyDeleteButton', 'designs.createdByRemoved',
      'api.deleteActiveUser', 'api.deleteSelf', 'api.deleteActiveCompany', 'api.companyNameMismatch'] as const) {
      expect((ptBR as Record<string, string>)[key]).toBeTruthy();
      expect((en as Record<string, string>)[key]).toBeTruthy();
    }
  });
  test('the messages of the server are translated', () => {
    useLangStore.setState({ lang: 'pt-BR' });
    expect(apiMessage('Deactivate the user before deleting', 'api.requestFailed')).toBe('Desative o usuário antes de excluí-lo.');
    expect(apiMessage('You cannot delete your own account', 'api.requestFailed')).toBe('Você não pode excluir a sua própria conta.');
    expect(apiMessage('Deactivate the company before deleting', 'api.requestFailed')).toBe('Desative a empresa antes de excluí-la.');
    expect(apiMessage('The company name does not match', 'api.requestFailed')).toBe('O nome digitado não é o nome da empresa.');
  });
});
