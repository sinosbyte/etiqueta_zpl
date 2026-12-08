import { apiFetch } from './apiClient';
import type { MessageKey } from '../i18n';
import { formatDay } from './companyAccess';

// The audit log (O6, etapa 2): who did what and when. The server decides what each administrator may see; this only
// asks and turns each event into a sentence.

export interface AuditItem {
  id: number;
  at: string;
  action: string;
  actor: { id: number | null; name: string | null; role: string | null };
  target: { type: string | null; id: string | null; name: string | null };
  details: Record<string, unknown>;
  ip: string | null;
}

/** The events, by group, in the order the filter offers them (the same list as the server's AuditAction) */
export const AUDIT_GROUPS: { group: MessageKey; actions: string[] }[] = [
  { group: 'audit.group.users', actions: ['user.created', 'user.role_changed', 'user.deactivated', 'user.reactivated', 'user.email_changed', 'user.password_reset', 'user.deleted'] },
  { group: 'audit.group.account', actions: ['account.password_changed', 'account.email_changed', 'account.password_reset_by_email'] },
  { group: 'audit.group.companies', actions: ['company.created', 'company.signed_up', 'company.renamed', 'company.deactivated', 'company.reactivated', 'company.deleted', 'company.access_expiry_changed'] },
  { group: 'audit.group.tokens', actions: ['token.created', 'token.revoked', 'token.deleted'] },
  { group: 'audit.group.designs', actions: ['design.renamed', 'design.deleted'] },
  { group: 'audit.group.templates', actions: ['template.created', 'template.updated', 'template.deleted'] },
];
export const AUDIT_ACTIONS = AUDIT_GROUPS.flatMap(g => g.actions);

export type AuditPeriod = '7d' | '30d' | '90d' | 'all';
export const AUDIT_PERIODS: AuditPeriod[] = ['7d', '30d', '90d', 'all'];

/** The start of a period counted back from `now` (undefined = everything kept, the last 12 months) */
export function periodFrom(period: AuditPeriod, now = new Date()): Date | undefined {
  const days = period === '7d' ? 7 : period === '30d' ? 30 : period === '90d' ? 90 : 0;
  return days ? new Date(now.getTime() - days * 24 * 60 * 60 * 1000) : undefined;
}

export interface AuditQuery { companyId?: number; from?: Date; action?: string; limit: number; offset: number }

/** The query string of a request (only what is set) */
export function auditQueryString(q: AuditQuery): string {
  const p = new URLSearchParams();
  if (q.companyId !== undefined) p.set('companyId', String(q.companyId));
  if (q.from) p.set('from', q.from.toISOString());
  if (q.action) p.set('action', q.action);
  p.set('limit', String(q.limit));
  p.set('offset', String(q.offset));
  return p.toString();
}

export const listAudit = (q: AuditQuery) =>
  apiFetch<{ items: AuditItem[]; total: number }>(`/api/audit?${auditQueryString(q)}`);

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

const roleKey = (role: unknown): MessageKey | null =>
  role === 'platform_admin' ? 'admin.role.platform_admin'
    : role === 'company_admin' ? 'admin.role.company_admin'
      : role === 'member' ? 'admin.role.member' : null;
const roleName = (t: Translate, role: unknown) => { const k = roleKey(role); return k ? t(k) : String(role ?? ''); };

/** "ana excluiu o usuário joao", in the language of the screen; an unknown event shows its code */
export function auditText(item: AuditItem, t: Translate): string {
  const actor = item.actor.name ?? t('audit.nobody');
  const target = item.target.name ?? '—';
  if (!AUDIT_ACTIONS.includes(item.action)) return `${actor}: ${item.action}`;
  return t(`audit.action.${item.action}` as MessageKey, { actor, target });
}

/** The complement of an event, when there is one: a role from → to, an old name, what went with a company */
export function auditDetail(item: AuditItem, t: Translate): string | null {
  const d = item.details ?? {};
  if (item.action === 'user.role_changed' && d.from !== undefined) {
    return t('audit.detail.role', { from: roleName(t, d.from), to: roleName(t, d.to) });
  }
  if ((item.action === 'company.renamed' || item.action === 'design.renamed' || item.action === 'template.updated') && typeof d.from === 'string') {
    return t('audit.detail.renamed', { from: d.from });
  }
  if (item.action === 'company.deleted' && typeof d.users === 'number') {
    return t('audit.detail.companyDeleted', { users: d.users, designs: Number(d.designs ?? 0) });
  }
  if (item.action === 'company.access_expiry_changed') {
    const day = (v: unknown) => (typeof v === 'string' ? formatDay(v) : t('admin.access.none'));
    return t('audit.detail.accessExpiry', { from: day(d.from), to: day(d.to) });
  }
  if (item.action === 'user.created' && d.role !== undefined) return t('audit.detail.asRole', { role: roleName(t, d.role) });
  return null;
}

/** The address as people know it: "::ffff:10.1.1.102" (IPv4 seen through IPv6, as older records keep it) is 10.1.1.102 */
export const auditIp = (ip: string | null): string => (ip ? ip.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '') : '—');

/** Date and time on the screen, in the browser's time zone: 30/11/2026 14:05 */
export function auditWhen(iso: string, lang: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(d);
}
