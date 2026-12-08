import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { getDb } from '../db/database';
import { usersTable, companiesTable, emailTokensTable, refreshTokensTable, EmailTokenPurpose } from '../db/schema';
import { recordAudit } from '../audit/auditService';
import { isAdminRole } from './account';
import { appUrl, isMailEnabled, sendMail } from '../mail/mailer';
import { MailLang, RESET_TTL_MINUTES, VERIFY_TTL_HOURS, resetPasswordMail, verifyEmailMail } from '../mail/messages';
import logger from '../logger';

/**
 * The links sent by e-mail (O3): confirm the e-mail, reset the password.
 *
 * - The token goes only in the e-mail, after the "#" of the link (so it never reaches a server log or a Referer); the
 *   database keeps its SHA-256. A token is used once, is for one purpose, and is valid only while the user's e-mail is
 *   still the address it was sent to.
 * - The password is reset only through a CONFIRMED e-mail: an address typed wrong at sign-up, or someone else's, can
 *   never be used to take the account.
 * - Asking for a reset says nothing about whether the e-mail exists: the answer is always the same, and the e-mail
 *   leaves after it.
 */

export class EmailLinkError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const TTL_MS: Record<EmailTokenPurpose, number> = {
  verify_email: VERIFY_TTL_HOURS * 60 * 60 * 1000,
  reset_password: RESET_TTL_MINUTES * 60 * 1000,
};
/** One e-mail of each kind per user in this time, however often it is asked (so nobody fills a mailbox) */
const MIN_INTERVAL_MS: Record<EmailTokenPurpose, number> = { verify_email: 60 * 1000, reset_password: 2 * 60 * 1000 };

const hashToken = (raw: string): string => crypto.createHash('sha256').update(raw).digest('hex');
const sameEmail = (a: string | null, b: string | null): boolean => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

const PATHS: Record<EmailTokenPurpose, string> = { verify_email: '/confirmar-email', reset_password: '/redefinir-senha' };
const linkFor = (purpose: EmailTokenPurpose, raw: string): string => `${appUrl()}${PATHS[purpose]}#token=${raw}`;

/**
 * A new token for the user (the earlier ones of the same purpose stop working), or null when one was sent a moment
 * ago. Expired tokens of everybody are cleared on the way.
 */
async function newToken(userId: number, purpose: EmailTokenPurpose, email: string): Promise<string | null> {
  const db = getDb();
  // Every time is the database's (the columns have no time zone, so the server's clock is never mixed with it)
  await db.delete(emailTokensTable).where(lt(emailTokensTable.expiresAt, sql`now()`));
  const recent = await db.select({ id: emailTokensTable.id }).from(emailTokensTable).where(and(
    eq(emailTokensTable.userId, userId), eq(emailTokensTable.purpose, purpose),
    gt(emailTokensTable.createdAt, sql`now() - make_interval(secs => ${MIN_INTERVAL_MS[purpose] / 1000})`)));
  if (recent.length) return null;
  const raw = crypto.randomBytes(32).toString('base64url');
  await db.transaction(async tx => {
    await tx.delete(emailTokensTable).where(and(eq(emailTokensTable.userId, userId), eq(emailTokensTable.purpose, purpose)));
    await tx.insert(emailTokensTable).values({ userId, purpose, email, tokenHash: hashToken(raw),
      expiresAt: sql`now() + make_interval(secs => ${TTL_MS[purpose] / 1000})` });
  });
  return raw;
}

/** Takes the token out (single use) and gives its row if it was valid for this purpose and still in time */
async function takeToken(raw: string, purpose: EmailTokenPurpose) {
  const [row] = await getDb().delete(emailTokensTable)
    .where(and(eq(emailTokensTable.tokenHash, hashToken(raw)), eq(emailTokensTable.purpose, purpose)))
    .returning({ userId: emailTokensTable.userId, email: emailTokensTable.email, expired: sql<boolean>`${emailTokensTable.expiresAt} < now()` });
  if (!row || row.expired) return null;
  return row;
}

async function loadUser(userId: number) {
  const [u] = await getDb()
    .select({ id: usersTable.id, username: usersTable.username, email: usersTable.email, emailVerifiedAt: usersTable.emailVerifiedAt,
      role: usersTable.role, active: usersTable.active, companyId: usersTable.companyId, companyActive: companiesTable.active })
    .from(usersTable).innerJoin(companiesTable, eq(companiesTable.id, usersTable.companyId))
    .where(eq(usersTable.id, userId));
  return u ?? null;
}

// ---------- confirmation of the e-mail ----------

/**
 * Sends the confirmation link to the user's e-mail. `quiet` (after the sign-up or a change of e-mail): nothing is
 * thrown, failures only go to the log. Otherwise: 503 without e-mail settings, 400 without an e-mail, 409 when already
 * confirmed, 502 when the e-mail server refused.
 */
export async function sendEmailVerification(userId: number, lang: MailLang, quiet = false): Promise<void> {
  try {
    if (!isMailEnabled()) throw new EmailLinkError(503, 'E-mail sending is not available');
    const u = await loadUser(userId);
    if (!u || !u.active || !u.companyActive) throw new EmailLinkError(401, 'Account disabled');
    if (!u.email) throw new EmailLinkError(400, 'There is no e-mail to confirm');
    if (u.emailVerifiedAt) throw new EmailLinkError(409, 'E-mail already confirmed');
    const raw = await newToken(u.id, 'verify_email', u.email);
    if (!raw) return; // one was just sent
    const { subject, text } = verifyEmailMail(lang, u.username, linkFor('verify_email', raw));
    try {
      await sendMail({ to: u.email, subject, text });
    } catch (e) {
      logger.error({ err: e, userId: u.id }, 'confirmation e-mail not sent');
      // The link never arrived: let it be asked again at once
      await getDb().delete(emailTokensTable).where(and(eq(emailTokensTable.userId, u.id), eq(emailTokensTable.purpose, 'verify_email')));
      throw new EmailLinkError(502, 'The e-mail could not be sent');
    }
  } catch (e) {
    if (quiet) {
      if (!(e instanceof EmailLinkError)) logger.error({ err: e, userId }, 'confirmation e-mail failed');
      return;
    }
    throw e;
  }
}

/** Opens a confirmation link. 400 when it is unknown, used, expired or the e-mail changed since. */
export async function confirmEmail(raw: string): Promise<void> {
  const row = await takeToken(raw, 'verify_email');
  if (!row) throw new EmailLinkError(400, 'Invalid or expired link');
  const u = await loadUser(row.userId);
  if (!u || !u.active || !u.companyActive || !sameEmail(u.email, row.email)) throw new EmailLinkError(400, 'Invalid or expired link');
  if (!u.emailVerifiedAt) await getDb().update(usersTable).set({ emailVerifiedAt: new Date() }).where(eq(usersTable.id, u.id));
}

// ---------- password recovery ----------

/**
 * Someone asks for a reset link for this e-mail. Never says whether the e-mail exists: it returns the same in every
 * case and is meant to run after the answer was sent. The link goes only to a confirmed e-mail of an active user of an
 * active company.
 */
export async function requestPasswordReset(email: string, lang: MailLang): Promise<void> {
  if (!isMailEnabled()) return;
  const address = email.trim().toLowerCase();
  const [u] = await getDb()
    .select({ id: usersTable.id, username: usersTable.username, email: usersTable.email })
    .from(usersTable).innerJoin(companiesTable, eq(companiesTable.id, usersTable.companyId))
    .where(and(sql`lower(${usersTable.email}) = ${address}`, eq(usersTable.active, true), eq(companiesTable.active, true),
      sql`${usersTable.emailVerifiedAt} IS NOT NULL`));
  if (!u || !u.email) return;
  const raw = await newToken(u.id, 'reset_password', u.email);
  if (!raw) return;
  const { subject, text } = resetPasswordMail(lang, u.username, linkFor('reset_password', raw));
  try {
    await sendMail({ to: u.email, subject, text });
  } catch (e) {
    logger.error({ err: e, userId: u.id }, 'password reset e-mail not sent');
    await getDb().delete(emailTokensTable).where(and(eq(emailTokensTable.userId, u.id), eq(emailTokensTable.purpose, 'reset_password')));
  }
}

/**
 * Sets a new password with a reset link. Every session of the user ends; the temporary-password flag goes; the e-mail
 * counts as confirmed (the link reached it). 400 when the link is unknown, used, expired or the e-mail changed since.
 */
export async function resetPasswordWithLink(raw: string, newPassword: string): Promise<void> {
  const row = await takeToken(raw, 'reset_password');
  if (!row) throw new EmailLinkError(400, 'Invalid or expired link');
  const u = await loadUser(row.userId);
  if (!u || !u.active || !u.companyActive || !sameEmail(u.email, row.email)) throw new EmailLinkError(400, 'Invalid or expired link');
  const passwordHash = await bcrypt.hash(newPassword, 10);
  await getDb().transaction(async tx => {
    await tx.update(usersTable).set({ passwordHash, mustChangePassword: false, emailVerifiedAt: u.emailVerifiedAt ?? new Date() })
      .where(eq(usersTable.id, u.id));
    await tx.delete(refreshTokensTable).where(eq(refreshTokensTable.userId, u.id));
    await tx.delete(emailTokensTable).where(and(eq(emailTokensTable.userId, u.id), eq(emailTokensTable.purpose, 'reset_password')));
    await recordAudit(tx, { action: 'account.password_reset_by_email', companyId: u.companyId,
      target: { type: 'user', id: u.id, name: u.username }, platformVisible: isAdminRole(u.role),
      actor: { id: u.id, username: u.username, role: u.role } });
  });
}
