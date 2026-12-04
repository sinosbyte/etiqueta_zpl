/**
 * Access validity of a company (companies.access_expires_on, migration 0017). The one place that knows the rule.
 *
 * The date is the LAST day of access: the company uses the application during the whole of that day and is blocked from
 * 00:00 of the following day in America/Sao_Paulo, whatever the time zone of the server (it runs in UTC). Days are
 * compared as text (YYYY-MM-DD), so no date is ever shifted by a time zone. No date = never blocked. The company of the
 * Sinosbyte administrators is never blocked.
 */

export const ACCESS_TIME_ZONE = 'America/Sao_Paulo';
export const ACCESS_EXPIRED_ERROR = 'Company access period has expired';
export const ACCESS_EXPIRED_CODE = 'company-access-expired';

export type AccessStatus = 'none' | 'active' | 'expired';

const parts = new Intl.DateTimeFormat('en-US', { timeZone: ACCESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

let clock = (): Date => new Date();
/** Tests only: fixes the instant the rule sees (call with nothing to go back to the real clock). */
export function _setAccessClock(fixed?: () => Date): void {
  clock = fixed ?? (() => new Date());
}

/** The calendar day (YYYY-MM-DD) it is in America/Sao_Paulo at an instant */
export function accessDay(at: Date = clock()): string {
  const p = Object.fromEntries(parts.formatToParts(at).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function accessStatus(expiresOn: string | null | undefined, at: Date = clock()): AccessStatus {
  if (!expiresOn) return 'none';
  return accessDay(at) > expiresOn ? 'expired' : 'active';
}

export const isAccessExpired = (c: { companyIsPlatform?: boolean; accessExpiresOn: string | null }, at: Date = clock()): boolean =>
  !c.companyIsPlatform && accessStatus(c.accessExpiresOn, at) === 'expired';

/** A real calendar day written as YYYY-MM-DD (31/02 is not one), from the year 2000 on */
export function isValidDay(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return y >= 2000 && date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/**
 * All an expired company's session may still call: who am I (so the screen can say why) and the change of the own
 * password. Exact method and address: nothing under them, and no other method (changing the e-mail is blocked).
 * Login, refresh and logout do not go through `authenticate`.
 */
const WHILE_EXPIRED: readonly { method: string; path: RegExp }[] = [
  { method: 'GET', path: /^\/api\/me\/?$/ },
  { method: 'POST', path: /^\/api\/auth\/change-password\/?$/ },
];
export const allowedWhileExpired = (method: string, path: string): boolean =>
  WHILE_EXPIRED.some(r => r.method === method && r.path.test(path));
