import { apiFetch } from './apiClient';
import { saveToken } from './authClient';
import { useLangStore } from '../i18n';

// The account of who is signed in, and the administration of users and companies (Fase 05, etapa 4).
// The server decides who may do what; these calls only ask.

export type Role = 'platform_admin' | 'company_admin' | 'member';

export interface Me {
  userId: number;
  username: string;
  email: string | null;
  role: Role;
  /** isPlatform: the company of the Sinosbyte administrators (Fase 06): no designs, no tokens */
  company: { id: number; name: string; isPlatform?: boolean; accessExpired?: boolean };
  mustChangePassword: boolean;
  /** The e-mail was confirmed with the link sent to it */
  emailVerified?: boolean;
}

export interface UserSummary {
  id: number;
  username: string;
  email: string | null;
  role: Role;
  active: boolean;
  mustChangePassword: boolean;
  companyId: number;
  createdAt: string;
}

export interface CompanySummary {
  id: number;
  name: string;
  active: boolean;
  createdAt: string;
  userCount: number;
  designCount: number;
  /** Last day of access (YYYY-MM-DD) or null, and what it means today (said by the server) */
  accessExpiresOn: string | null;
  accessStatus: AccessStatus;
  /** Registered itself on the sign-up page */
  selfSignedUp: boolean;
}

export type AccessStatus = 'none' | 'active' | 'expired';

/** A password made by the server for a new or reset user: shown once, never again */
export interface WithTemporaryPassword { temporaryPassword: string }

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const getMe = () => apiFetch<Me>('/api/me');

/** Changes the own password; the server ends the other sessions and answers a fresh one for this browser */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const r = await apiFetch<{ token: string }>('/api/auth/change-password', { ...json('POST', { currentPassword, newPassword }), credentials: 'include' });
  saveToken(r.token);
}

/** Changes the own e-mail (it also signs in), confirmed with the current password */
export const updateMyEmail = (email: string, currentPassword: string) =>
  apiFetch<{ email: string }>('/api/me', json('PATCH', { email, currentPassword, lang: useLangStore.getState().lang }));

export const listUsers = (companyId?: number) =>
  apiFetch<{ items: UserSummary[] }>(`/api/users${companyId ? `?companyId=${companyId}` : ''}`).then(r => r.items);

export const createUser = (input: { username: string; email: string; role: Role; companyId?: number }) =>
  apiFetch<{ user: UserSummary } & WithTemporaryPassword>('/api/users', json('POST', input));

export const updateUser = (id: number, changes: { email?: string; role?: Role; active?: boolean }) =>
  apiFetch<UserSummary>(`/api/users/${id}`, json('PATCH', changes));

export const resetPassword = (id: number) =>
  apiFetch<{ user: UserSummary } & WithTemporaryPassword>(`/api/users/${id}/reset-password`, json('POST'));

export const listCompanies = () => apiFetch<{ items: CompanySummary[] }>('/api/companies').then(r => r.items);

export const createCompany = (input: { name: string; admin: { username: string; email: string } }) =>
  apiFetch<{ company: CompanySummary; user: UserSummary } & WithTemporaryPassword>('/api/companies', json('POST', input));

export const updateCompany = (id: number, changes: { name?: string; active?: boolean; accessExpiresOn?: string | null }) =>
  apiFetch<CompanySummary>(`/api/companies/${id}`, json('PATCH', changes));

/** Deletes a deactivated user for good (O7): the designs they created stay in the company */
export const deleteUser = (id: number) => apiFetch<void>(`/api/users/${id}`, { method: 'DELETE' });

/** Deletes a deactivated company for good, with everything of it; `confirmName` must be its exact name */
export const deleteCompany = (id: number, confirmName: string) =>
  apiFetch<void>(`/api/companies/${id}`, json('DELETE', { confirmName }));
