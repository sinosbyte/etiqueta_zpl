import { AsyncLocalStorage } from 'async_hooks';
import { Request, Response, NextFunction } from 'express';
import { and, count, desc, eq, gte, lt, sql, SQL } from 'drizzle-orm';
import { getDb } from '../db/database';
import { auditEventsTable } from '../db/schema';
import type { RequestUser } from '../auth/account';

/**
 * Audit log (O6): who did what and when, for the administrative and security actions. Each event is written by the
 * service that does the action, IN THE SAME TRANSACTION (an action that fails leaves no record; an action that happens
 * always has one). Who acted and from where come from the request being served (see `auditContextMiddleware`), so the
 * services keep their signatures. Never holds passwords, tokens, ZPL or test data.
 */

export const AUDIT_RETENTION_MONTHS = 12;

export type AuditAction =
  | 'user.created' | 'user.role_changed' | 'user.deactivated' | 'user.reactivated' | 'user.email_changed'
  | 'user.password_reset' | 'user.deleted'
  | 'account.password_changed' | 'account.email_changed' | 'account.password_reset_by_email'
  | 'company.created' | 'company.signed_up' | 'company.renamed' | 'company.deactivated' | 'company.reactivated'
  | 'company.deleted' | 'company.access_expiry_changed'
  | 'token.created' | 'token.revoked' | 'token.deleted'
  | 'design.renamed' | 'design.deleted'
  | 'template.created' | 'template.updated' | 'template.deleted';

export interface AuditActor { id: number; username: string; role: string }

export interface AuditEvent {
  action: AuditAction;
  companyId: number | null;
  target?: { type: 'user' | 'company' | 'token' | 'design' | 'template'; id?: number | string | null; name?: string | null };
  /** Small facts only (e.g. a role from/to, counts). Keys that look sensitive are refused. */
  details?: Record<string, string | number | boolean | null>;
  /** The event may be seen by a Sinosbyte administrator looking at that client company (always true when they acted) */
  platformVisible?: boolean;
  /** Who acted when it is not the signed-in user of the request (e.g. the self-service sign-up) */
  actor?: AuditActor | null;
}

// ---------- who is acting, from where ----------

interface Context { req?: Pick<Request, 'ip'> & { user?: RequestUser } }
const context = new AsyncLocalStorage<Context>();

/** Keeps the request being served reachable from the services (the user is set later, by `authenticate`). */
export function auditContextMiddleware(req: Request, _res: Response, next: NextFunction): void {
  context.run({ req }, next);
}

/** The signed-in person of the request, if any (an integration token is not a person) */
export function currentActor(): AuditActor | null {
  const u = context.getStore()?.req?.user;
  return u && !u.viaToken ? { id: u.userId, username: u.username, role: u.role } : null;
}
export const currentCompanyId = (): number | null => context.getStore()?.req?.user?.companyId ?? null;
/** An IPv4 address seen through IPv6 ("::ffff:10.1.1.102") is kept as the IPv4 address ("10.1.1.102") */
export const plainIp = (ip: string | null | undefined): string | null => (ip ? ip.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '') : null);
const currentIp = (): string | null => plainIp(context.getStore()?.req?.ip);

// ---------- writing ----------

const SENSITIVE = /pass|token|hash|secret|zpl|record|sample/i;

type Writer = Pick<ReturnType<typeof getDb>, 'insert'>;

/** Writes one event with the given database handle (pass the transaction of the action). */
export async function recordAudit(db: Writer, e: AuditEvent): Promise<void> {
  const details = e.details ?? {};
  const bad = Object.keys(details).find(k => SENSITIVE.test(k));
  if (bad) throw new Error(`Audit details must not hold "${bad}"`);
  const actor = e.actor !== undefined ? e.actor : currentActor();
  await db.insert(auditEventsTable).values({
    companyId: e.companyId,
    actorId: actor?.id ?? null,
    actorName: actor?.username ?? null,
    actorRole: actor?.role ?? null,
    action: e.action,
    targetType: e.target?.type ?? null,
    targetId: e.target?.id === undefined || e.target?.id === null ? null : String(e.target.id),
    targetName: e.target?.name ?? null,
    details,
    ip: currentIp(),
    platformVisible: !!e.platformVisible || actor?.role === 'platform_admin',
  });
}

/** Deletes the events older than the retention (12 months). Returns how many went. */
export async function purgeOldAuditEvents(): Promise<number> {
  const rows = await getDb().delete(auditEventsTable)
    .where(lt(auditEventsTable.at, sql`now() - (${AUDIT_RETENTION_MONTHS} * interval '1 month')`))
    .returning({ id: auditEventsTable.id });
  return rows.length;
}

// ---------- reading ----------

export class AuditError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = 'AuditError'; }
}

export interface AuditQuery {
  companyId?: number;
  from?: Date;
  to?: Date;
  action?: string;
  actorId?: number;
  limit: number;
  offset: number;
}

export interface AuditItem {
  id: number;
  at: string;
  action: string;
  actor: { id: number | null; name: string | null; role: string | null };
  target: { type: string | null; id: string | null; name: string | null };
  details: Record<string, unknown>;
  ip: string | null;
}

/**
 * The events an administrator may see. A company administrator: those of their own company. A Sinosbyte administrator:
 * those of the platform company (all of them) and, of a client company, only the ones marked visible to the platform
 * (they involve an administrator, the Sinosbyte did them, or they are about the company itself).
 */
export async function listAuditEvents(viewer: RequestUser, q: AuditQuery): Promise<{ items: AuditItem[]; total: number }> {
  let scope: SQL;
  if (viewer.role === 'company_admin') {
    if (q.companyId !== undefined && q.companyId !== viewer.companyId) throw new AuditError(403, 'Administrator access required');
    scope = eq(auditEventsTable.companyId, viewer.companyId);
  } else if (viewer.role === 'platform_admin') {
    const company = q.companyId ?? viewer.companyId;
    scope = company === viewer.companyId
      ? eq(auditEventsTable.companyId, company)
      : and(eq(auditEventsTable.companyId, company), eq(auditEventsTable.platformVisible, true))!;
  } else {
    throw new AuditError(403, 'Administrator access required');
  }
  const where = and(
    scope,
    q.from ? gte(auditEventsTable.at, q.from) : undefined,
    q.to ? lt(auditEventsTable.at, q.to) : undefined,
    q.action ? eq(auditEventsTable.action, q.action) : undefined,
    q.actorId !== undefined ? eq(auditEventsTable.actorId, q.actorId) : undefined,
  );
  const db = getDb();
  const [{ n }] = await db.select({ n: count() }).from(auditEventsTable).where(where);
  const rows = await db.select().from(auditEventsTable).where(where)
    .orderBy(desc(auditEventsTable.at), desc(auditEventsTable.id)).limit(q.limit).offset(q.offset);
  return {
    total: Number(n),
    items: rows.map(r => ({
      id: Number(r.id),
      at: (r.at instanceof Date ? r.at : new Date(r.at)).toISOString(),
      action: r.action,
      actor: { id: r.actorId, name: r.actorName, role: r.actorRole },
      target: { type: r.targetType, id: r.targetId, name: r.targetName },
      details: (r.details ?? {}) as Record<string, unknown>,
      ip: r.ip,
    })),
  };
}
