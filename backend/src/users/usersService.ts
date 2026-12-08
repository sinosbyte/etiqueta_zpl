import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { asc, eq, sql } from 'drizzle-orm';
import { getDb } from '../db/database';
import { apiTokensTable, auditEventsTable, companiesTable, designsTable, labelaryHoldsTable, refreshTokensTable, usersTable, UserRole } from '../db/schema';
import { RequestUser, isAdminRole } from '../auth/account';
import { recordAudit } from '../audit/auditService';
import { AccessStatus, accessStatus } from '../auth/companyAccess';

/**
 * Administration of users and companies (Fase 05, etapa 3).
 *
 *  - A Sinosbyte administrator (platform_admin) belongs to the platform company (Fase 06, etapa 2). They manage the
 *    companies, the other Sinosbyte administrators and only the ADMINISTRATORS of each client company (create, reset the
 *    password, deactivate): never the client's other users, and they change nobody's role.
 *  - A company administrator (company_admin) manages the users of their own company, but never a platform_admin and
 *    never gives that role.
 *  - Nobody changes their own role or status; a company keeps at least one active administrator, and the platform at
 *    least one active platform_admin; the account the SAP integration logs in with (legacy mode) cannot be disabled.
 *  - Users are deactivated; a deactivated user can then be deleted for good (O7): the designs they created stay in the
 *    company with no creator, like the tokens they generated. A deactivated client company can be deleted for good by a
 *    Sinosbyte administrator, typing its name: everything of it goes (users, designs, versions, variants, tokens).
 *  - Only a Sinosbyte administrator sets or removes the access validity of a client company (companyAccess.ts).
 *  - A new or reset password is generated here, returned once, and must be changed at the first login.
 */

export class UsersError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'UsersError';
  }
}

const err = {
  notFound: () => new UsersError(404, 'User not found'),
  companyNotFound: () => new UsersError(404, 'Company not found'),
  forbidden: () => new UsersError(403, 'Administrator access required'),
  roleNotAllowed: () => new UsersError(403, 'You cannot give this role'),
  usernameTaken: () => new UsersError(409, 'Username already taken'),
  emailTaken: () => new UsersError(409, 'E-mail already in use'),
  self: () => new UsersError(409, 'You cannot change your own role or status'),
  selfReset: () => new UsersError(409, 'Use the change of your own password instead'),
  lastAdmin: () => new UsersError(409, 'A company needs at least one active administrator'),
  lastPlatformAdmin: () => new UsersError(409, 'At least one active Sinosbyte administrator is needed'),
  companyNameTaken: () => new UsersError(409, 'Company name already taken'),
  ownCompany: () => new UsersError(409, 'You cannot disable your own company'),
  platformScope: () => new UsersError(403, 'Sinosbyte administrators manage only the administrators of a company'),
  deleteActive: () => new UsersError(409, 'Deactivate the user before deleting'),
  selfDelete: () => new UsersError(409, 'You cannot delete your own account'),
  deleteActiveCompany: () => new UsersError(409, 'Deactivate the company before deleting'),
  companyNameMismatch: () => new UsersError(400, 'The company name does not match'),
};


export interface UserSummary {
  id: number;
  username: string;
  email: string | null;
  role: UserRole;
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
  /** Last day of access (YYYY-MM-DD) or null, and what it means today */
  accessExpiresOn: string | null;
  accessStatus: AccessStatus;
  /** The company registered itself on the sign-up page (known while that audit record is kept: 12 months) */
  selfSignedUp: boolean;
}

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const userColumns = {
  id: usersTable.id,
  username: usersTable.username,
  email: usersTable.email,
  role: usersTable.role,
  active: usersTable.active,
  mustChangePassword: usersTable.mustChangePassword,
  companyId: usersTable.companyId,
  createdAt: usersTable.createdAt,
};

const iso = (d: Date | string) => (typeof d === 'string' ? d : d.toISOString());
const toSummary = (r: any): UserSummary => ({ ...r, createdAt: iso(r.createdAt) });

// ---------- temporary passwords ----------

/** No 0/O, 1/l/I: it is read on a screen and typed by someone else. 14 characters from 55 = ~80 bits. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export function temporaryPassword(length = 14): string {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

const hash = (password: string) => bcrypt.hash(password, 10);

/** The constraint behind a unique violation, if any (drizzle wraps the driver error in `cause`) */
function violated(e: unknown): string | null {
  let cur: any = e;
  while (cur) {
    if (cur.code === '23505') return String(cur.constraint ?? '');
    cur = cur.cause;
  }
  return null;
}
function rethrowUnique(e: unknown): never {
  const c = violated(e);
  if (c === null) throw e;
  if (c.includes('email')) throw err.emailTaken();
  throw err.usernameTaken();
}

// ---------- who may do what ----------

/** The company a list or a new user refers to: an administrator of a company only ever reaches their own */
function companyFor(actor: RequestUser, companyId?: number): number {
  if (actor.role === 'platform_admin') return companyId ?? actor.companyId;
  if (actor.role === 'company_admin') {
    if (companyId !== undefined && companyId !== actor.companyId) throw err.forbidden();
    return actor.companyId;
  }
  throw err.forbidden();
}

/**
 * The role a new user may get. In the platform company only Sinosbyte administrators exist; a Sinosbyte administrator
 * creates only the administrators of a client company; a company administrator never gives the Sinosbyte role.
 */
function mayGive(actor: RequestUser, role: UserRole, platformCompany: boolean): boolean {
  if (actor.role === 'platform_admin') return platformCompany ? role === 'platform_admin' : role === 'company_admin';
  return actor.role === 'company_admin' && role !== 'platform_admin' && !platformCompany;
}

async function isPlatformCompany(db: Db | Tx, companyId: number): Promise<boolean> {
  const [c] = await db.select({ isPlatform: companiesTable.isPlatform }).from(companiesTable).where(eq(companiesTable.id, companyId));
  return !!c?.isPlatform;
}

/** The user `id` as the actor may see it: another company's user is "not found"; a platform_admin is off limits to a company admin */
async function reachable(db: Db | Tx, actor: RequestUser, id: number) {
  if (!isAdminRole(actor.role)) throw err.forbidden();
  const [target] = await db.select(userColumns).from(usersTable).where(eq(usersTable.id, id));
  if (!target) throw err.notFound();
  if (actor.role === 'company_admin') {
    if (target.companyId !== actor.companyId) throw err.notFound();
    if (target.role === 'platform_admin') throw err.forbidden();
  }
  // A Sinosbyte administrator reaches the other Sinosbyte administrators and the administrators of a client company
  if (actor.role === 'platform_admin' && target.role === 'member') throw err.platformScope();
  return target;
}

/** Sessions end at once (the next refresh fails); the access token in hand is refused by the check on every request */
const revokeUserSessions = (db: Db | Tx, userId: number) => db.delete(refreshTokensTable).where(eq(refreshTokensTable.userId, userId));
const revokeCompanySessions = (db: Db | Tx, companyId: number) =>
  db.execute(sql`DELETE FROM refresh_tokens WHERE user_id IN (SELECT id FROM users WHERE company_id = ${companyId})`);

// ---------- users ----------

export async function listUsers(actor: RequestUser, companyId?: number): Promise<UserSummary[]> {
  const company = companyFor(actor, companyId);
  const rows = await getDb().select(userColumns).from(usersTable).where(eq(usersTable.companyId, company)).orderBy(asc(usersTable.username));
  // A Sinosbyte administrator sees only the administrators of a client company, not its other users
  const shown = actor.role === 'platform_admin' ? rows.filter(r => r.role !== 'member') : rows;
  return shown.map(toSummary);
}

export interface NewUser { username: string; email: string; role: UserRole; companyId?: number }

export async function createUser(actor: RequestUser, input: NewUser): Promise<{ user: UserSummary; temporaryPassword: string }> {
  const company = companyFor(actor, input.companyId);
  const db = getDb();
  const [c] = await db.select({ id: companiesTable.id, isPlatform: companiesTable.isPlatform }).from(companiesTable).where(eq(companiesTable.id, company));
  if (!c) throw err.companyNotFound();
  if (!mayGive(actor, input.role, c.isPlatform)) throw err.roleNotAllowed();
  const password = temporaryPassword();
  const passwordHash = await hash(password);
  try {
    return await db.transaction(async tx => {
      const [row] = await tx.insert(usersTable).values({
        username: input.username, email: input.email, role: input.role, isAdmin: input.role === 'platform_admin',
        companyId: company, passwordHash, mustChangePassword: true,
      }).returning(userColumns);
      await recordAudit(tx, {
        action: 'user.created', companyId: company, target: { type: 'user', id: row.id, name: row.username },
        details: { role: row.role }, platformVisible: isAdminRole(row.role),
      });
      return { user: toSummary(row), temporaryPassword: password };
    });
  } catch (e) {
    rethrowUnique(e);
  }
}

export interface UserChanges { email?: string; role?: UserRole; active?: boolean }

export async function updateUser(actor: RequestUser, id: number, changes: UserChanges): Promise<UserSummary> {
  try {
    return await getDb().transaction(async tx => {
      const target = await reachable(tx, actor, id);
      const roleChanges = changes.role !== undefined && changes.role !== target.role;
      const activeChanges = changes.active !== undefined && changes.active !== target.active;
      if ((roleChanges || activeChanges) && target.id === actor.userId) throw err.self();
      // Nobody moves a user in or out of the Sinosbyte role, and a Sinosbyte administrator changes no client's role
      if (roleChanges && (actor.role === 'platform_admin' || target.role === 'platform_admin' || changes.role === 'platform_admin'
        || !mayGive(actor, changes.role!, await isPlatformCompany(tx, target.companyId)))) throw err.roleNotAllowed();

      const nextRole = changes.role ?? target.role;
      const nextActive = changes.active ?? target.active;

      // A client company keeps an active administrator (the row lock serialises two changes in the same company); the
      // platform company is covered by the rule below
      if (target.active && target.role === 'company_admin' && (!nextActive || !isAdminRole(nextRole))) {
        await tx.execute(sql`SELECT id FROM companies WHERE id = ${target.companyId} FOR UPDATE`);
        const [{ n }] = (await tx.execute(sql`SELECT count(*)::int AS n FROM users
          WHERE company_id = ${target.companyId} AND active AND role IN ('platform_admin', 'company_admin') AND id <> ${target.id}`)).rows as any[];
        if (n === 0) throw err.lastAdmin();
      }
      // The platform keeps an active Sinosbyte administrator
      if (target.active && target.role === 'platform_admin' && (!nextActive || nextRole !== 'platform_admin')) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7240914)`);
        const [{ n }] = (await tx.execute(sql`SELECT count(*)::int AS n FROM users
          WHERE active AND role = 'platform_admin' AND id <> ${target.id}`)).rows as any[];
        if (n === 0) throw err.lastPlatformAdmin();
      }

      const [row] = await tx.update(usersTable).set({
        // A new e-mail is not confirmed yet (O3): the password can only be recovered through it once it is
        ...(changes.email !== undefined ? { email: changes.email, ...(changes.email !== target.email ? { emailVerifiedAt: null } : {}) } : {}),
        role: nextRole,
        isAdmin: nextRole === 'platform_admin',
        active: nextActive,
      }).where(eq(usersTable.id, target.id)).returning(userColumns);
      if (!nextActive) await revokeUserSessions(tx, target.id);
      const who = { type: 'user' as const, id: target.id, name: target.username };
      const involvesAdmin = isAdminRole(target.role) || isAdminRole(nextRole);
      if (nextRole !== target.role) {
        await recordAudit(tx, { action: 'user.role_changed', companyId: target.companyId, target: who,
          details: { from: target.role, to: nextRole }, platformVisible: involvesAdmin });
      }
      if (nextActive !== target.active) {
        await recordAudit(tx, { action: nextActive ? 'user.reactivated' : 'user.deactivated', companyId: target.companyId,
          target: who, platformVisible: involvesAdmin });
      }
      if (changes.email !== undefined && changes.email !== target.email) {
        await recordAudit(tx, { action: 'user.email_changed', companyId: target.companyId, target: who, platformVisible: involvesAdmin });
      }
      return toSummary(row);
    });
  } catch (e) {
    if (e instanceof UsersError) throw e;
    rethrowUnique(e);
  }
}

export async function resetPassword(actor: RequestUser, id: number): Promise<{ user: UserSummary; temporaryPassword: string }> {
  const password = temporaryPassword();
  const passwordHash = await hash(password);
  return getDb().transaction(async tx => {
    const target = await reachable(tx, actor, id);
    if (target.id === actor.userId) throw err.selfReset();
    const [row] = await tx.update(usersTable).set({ passwordHash, mustChangePassword: true })
      .where(eq(usersTable.id, target.id)).returning(userColumns);
    await revokeUserSessions(tx, target.id);
    await recordAudit(tx, { action: 'user.password_reset', companyId: target.companyId,
      target: { type: 'user', id: target.id, name: target.username }, platformVisible: isAdminRole(target.role) });
    return { user: toSummary(row), temporaryPassword: password };
  });
}

/**
 * Deletes a DEACTIVATED user for good (O7). Who may: whoever may deactivate them (same reach as above); never oneself.
 * The designs they created stay in the company with no creator (only an administrator may delete those afterwards),
 * the integration tokens they generated stay ("usuário removido"), their sessions and their export reservation go.
 * The e-mail and the user name become free. A deactivated user does not count for "one active administrator", so no
 * company or platform is left without one by this.
 */
export async function deleteUser(actor: RequestUser, id: number): Promise<void> {
  await getDb().transaction(async tx => {
    const target = await reachable(tx, actor, id);
    if (target.id === actor.userId) throw err.selfDelete();
    if (target.active) throw err.deleteActive();
    await tx.delete(labelaryHoldsTable).where(eq(labelaryHoldsTable.userId, target.id));
    await tx.delete(usersTable).where(eq(usersTable.id, target.id));
    await recordAudit(tx, { action: 'user.deleted', companyId: target.companyId,
      target: { type: 'user', id: target.id, name: target.username }, details: { role: target.role },
      platformVisible: isAdminRole(target.role) });
  });
}

// ---------- companies (Sinosbyte administrators only; the route checks the role) ----------

/** The client companies: the platform company is never listed */
export async function listCompanies(): Promise<CompanySummary[]> {
  return companiesWhere(getDb(), sql`NOT c.is_platform`);
}

async function companiesWhere(db: Db | Tx, where: ReturnType<typeof sql>): Promise<CompanySummary[]> {
  const rows = (await db.execute(sql`
    SELECT c.id, c.name, c.active, c.created_at AS "createdAt", c.access_expires_on::text AS "accessExpiresOn",
           EXISTS (SELECT 1 FROM audit_events a WHERE a.company_id = c.id AND a.action = 'company.signed_up') AS "selfSignedUp",
           (SELECT count(*)::int FROM users u WHERE u.company_id = c.id) AS "userCount",
           (SELECT count(*)::int FROM designs d WHERE d.company_id = c.id) AS "designCount"
      FROM companies c WHERE ${where} ORDER BY lower(c.name), c.id`)).rows as any[];
  return rows.map(r => ({ ...r, createdAt: iso(r.createdAt), accessStatus: accessStatus(r.accessExpiresOn) }));
}

/** Names are unique whatever the case; checked under a lock, since two administrators could create at once */
async function nameFree(tx: Tx, name: string, except?: number): Promise<boolean> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(7240915)`);
  const rows = (await tx.execute(sql`SELECT 1 FROM companies WHERE lower(name) = lower(${name}) ${except !== undefined ? sql`AND id <> ${except}` : sql``}`)).rows;
  return rows.length === 0;
}

export interface NewCompany { name: string; admin: { username: string; email: string } }

export async function createCompany(input: NewCompany): Promise<{ company: CompanySummary; user: UserSummary; temporaryPassword: string }> {
  const password = temporaryPassword();
  const passwordHash = await hash(password);
  try {
    return await getDb().transaction(async tx => {
      if (!(await nameFree(tx, input.name))) throw err.companyNameTaken();
      const [company] = await tx.insert(companiesTable).values({ name: input.name }).returning();
      const [user] = await tx.insert(usersTable).values({
        username: input.admin.username, email: input.admin.email, role: 'company_admin', isAdmin: false,
        companyId: company.id, passwordHash, mustChangePassword: true,
      }).returning(userColumns);
      await recordAudit(tx, { action: 'company.created', companyId: company.id,
        target: { type: 'company', id: company.id, name: company.name }, platformVisible: true });
      await recordAudit(tx, { action: 'user.created', companyId: company.id,
        target: { type: 'user', id: user.id, name: user.username }, details: { role: user.role }, platformVisible: true });
      return {
        company: { id: company.id, name: company.name, active: company.active, createdAt: iso(company.createdAt), userCount: 1, designCount: 0,
          accessExpiresOn: null, accessStatus: 'none' as const, selfSignedUp: false },
        user: toSummary(user),
        temporaryPassword: password,
      };
    });
  } catch (e) {
    if (e instanceof UsersError) throw e;
    rethrowUnique(e);
  }
}

// ---------- self-service sign-up (public, 2026-11-26) ----------

export interface SignUp { companyName: string; username: string; email: string; password: string }

/**
 * A company signs itself up: the company and its first administrator, with the password they chose, in one
 * transaction (a failure leaves neither). The role is always company_admin and the company is always the new one:
 * nothing of it comes from the request. Throws the same errors as creating a company by hand (name, user name or
 * e-mail in use; the e-mail is unique whatever the case, also among deactivated users).
 */
export async function signUpCompany(input: SignUp): Promise<{ userId: number; username: string }> {
  const passwordHash = await hash(input.password);
  try {
    return await getDb().transaction(async tx => {
      if (!(await nameFree(tx, input.companyName))) throw err.companyNameTaken();
      const [company] = await tx.insert(companiesTable).values({ name: input.companyName }).returning({ id: companiesTable.id });
      const [user] = await tx.insert(usersTable).values({
        username: input.username, email: input.email, role: 'company_admin', isAdmin: false,
        companyId: company.id, passwordHash, mustChangePassword: false,
      }).returning({ id: usersTable.id, username: usersTable.username });
      await recordAudit(tx, { action: 'company.signed_up', companyId: company.id,
        target: { type: 'company', id: company.id, name: input.companyName }, platformVisible: true,
        actor: { id: user.id, username: user.username, role: 'company_admin' } });
      return { userId: user.id, username: user.username };
    });
  } catch (e) {
    if (e instanceof UsersError) throw e;
    rethrowUnique(e);
  }
}

export interface CompanyChanges { name?: string; active?: boolean; accessExpiresOn?: string | null }

export async function updateCompany(actor: RequestUser, id: number, changes: CompanyChanges): Promise<CompanySummary> {
  return getDb().transaction(async tx => {
    // Locked, so that two changes at once record the right "from"
    await tx.execute(sql`SELECT id FROM companies WHERE id = ${id} FOR UPDATE`);
    const [company] = await tx.select().from(companiesTable).where(eq(companiesTable.id, id));
    if (!company || company.isPlatform) throw err.companyNotFound();
    if (changes.active === false && company.id === actor.companyId) throw err.ownCompany();
    if (changes.name !== undefined && !(await nameFree(tx, changes.name, id))) throw err.companyNameTaken();
    await tx.update(companiesTable).set({
      ...(changes.name !== undefined ? { name: changes.name } : {}),
      ...(changes.active !== undefined ? { active: changes.active } : {}),
      ...(changes.accessExpiresOn !== undefined ? { accessExpiresOn: changes.accessExpiresOn } : {}),
    }).where(eq(companiesTable.id, id));
    if (changes.active === false) await revokeCompanySessions(tx, id);
    const it = { type: 'company' as const, id, name: changes.name ?? company.name };
    if (changes.name !== undefined && changes.name !== company.name) {
      await recordAudit(tx, { action: 'company.renamed', companyId: id, target: it,
        details: { from: company.name, to: changes.name }, platformVisible: true });
    }
    if (changes.active !== undefined && changes.active !== company.active) {
      await recordAudit(tx, { action: changes.active ? 'company.reactivated' : 'company.deactivated', companyId: id,
        target: it, platformVisible: true });
    }
    // Sessions and tokens stay: the date is read on every request, so blocking and giving back are immediate
    if (changes.accessExpiresOn !== undefined && changes.accessExpiresOn !== company.accessExpiresOn) {
      await recordAudit(tx, { action: 'company.access_expiry_changed', companyId: id, target: it,
        details: { from: company.accessExpiresOn, to: changes.accessExpiresOn }, platformVisible: true });
    }
    return (await companiesWhere(tx, sql`c.id = ${id}`))[0];
  });
}


/**
 * Deletes a DEACTIVATED client company for good (O7), with everything of it: designs (their versions and test variants
 * go with them), integration tokens, users (their sessions go with them) and their export reservations. The name typed
 * by the administrator must be the company's exact name. The platform company is never deleted ("not found"). What the
 * SAP already captured stays in its own tables; the token of the company stops at once.
 */
export async function deleteCompany(actor: RequestUser, id: number, confirmName: string): Promise<void> {
  await getDb().transaction(async tx => {
    await tx.execute(sql`SELECT id FROM companies WHERE id = ${id} FOR UPDATE`);
    const [company] = await tx.select().from(companiesTable).where(eq(companiesTable.id, id));
    if (!company || company.isPlatform) throw err.companyNotFound();
    if (company.id === actor.companyId) throw err.ownCompany();
    if (company.active) throw err.deleteActiveCompany();
    if (confirmName !== company.name) throw err.companyNameMismatch();
    await tx.delete(designsTable).where(eq(designsTable.companyId, id));
    await tx.delete(apiTokensTable).where(eq(apiTokensTable.companyId, id));
    await tx.execute(sql`DELETE FROM labelary_holds WHERE user_id IN (SELECT id FROM users WHERE company_id = ${id})`);
    const [counts] = (await tx.execute(sql`SELECT
      (SELECT count(*)::int FROM users WHERE company_id = ${id}) AS users,
      (SELECT count(*)::int FROM designs WHERE company_id = ${id}) AS designs`)).rows as any[];
    await tx.delete(usersTable).where(eq(usersTable.companyId, id));
    await tx.delete(companiesTable).where(eq(companiesTable.id, id));
    // The company's own events go with it (LGPD); the platform keeps the record of the deletion
    await tx.delete(auditEventsTable).where(eq(auditEventsTable.companyId, id));
    await recordAudit(tx, { action: 'company.deleted', companyId: actor.companyId,
      target: { type: 'company', id, name: company.name }, details: { users: counts.users, designs: counts.designs },
      platformVisible: true });
  });
}

// ---------- the own e-mail (Minha conta) ----------

/** Anyone changes their own e-mail, confirming with the current password (the e-mail also signs in, so it is a credential). */
export async function updateOwnEmail(userId: number, email: string, currentPassword: string): Promise<{ email: string }> {
  const db = getDb();
  const [row] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  if (!row || !(await bcrypt.compare(currentPassword, row.passwordHash))) throw new UsersError(400, 'Current password is wrong');
  try {
    await db.transaction(async tx => {
      // A new e-mail is not confirmed yet (O3)
      await tx.update(usersTable).set(email !== row.email ? { email, emailVerifiedAt: null } : { email }).where(eq(usersTable.id, userId));
      if (email !== row.email) {
        await recordAudit(tx, { action: 'account.email_changed', companyId: row.companyId,
          target: { type: 'user', id: row.id, name: row.username }, platformVisible: isAdminRole(row.role) });
      }
    });
  } catch (e) {
    rethrowUnique(e);
  }
  return { email };
}
