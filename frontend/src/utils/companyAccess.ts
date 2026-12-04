import type { MessageKey } from '../i18n';
import type { AccessStatus } from './accountClient';

// The access validity of a company on the screens. The server decides who is blocked and tells the status; here the
// dates are only written (DD/MM/AAAA, whatever the language of the screen) and read from the field of the console.

/** "2026-12-10" → "10/12/2026". The text is only rearranged: no Date, so no time zone can move the day. */
export function formatDay(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** "10/12/2026" → "2026-12-10"; null when it is not a real day from the year 2000 on */
export function parseDay(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  const real = y >= 2000 && date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
  return real ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** Puts the slashes in while the digits are typed */
export function maskDay(text: string): string {
  const d = text.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
}

/** Whether saving this day blocks the company at once: it is before today in America/Sao_Paulo (only for the warning) */
export function blocksNow(day: string, now = new Date()): boolean {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now).map(x => [x.type, x.value]));
  return day < `${p.year}-${p.month}-${p.day}`;
}

export const accessKey = (status: AccessStatus): MessageKey =>
  status === 'expired' ? 'admin.access.expired' : status === 'active' ? 'admin.access.active' : 'admin.access.none';

/** The day a company was created, as it was in America/Sao_Paulo (the server answers in UTC, with or without the "Z") */
export function createdDay(createdAt: string): string {
  const text = createdAt.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');   // "+00" is not read as it is
  const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(text) ? text : `${text}Z`);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}
