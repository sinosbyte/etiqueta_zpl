/**
 * The e-mail settings (O3): read from the environment when the server starts. Without MAIL_SMTP_HOST nothing is sent
 * and the application behaves as before (no confirmation, no recovery by e-mail). A value that is set and wrong stops
 * the server with a message, as the Labelary settings do; the messages never show the password.
 */

export interface MailConfig {
  enabled: boolean;
  host: string;
  port: number;
  /** TLS from the start (usually port 465); otherwise STARTTLS, which is required unless allowPlain */
  secure: boolean;
  /** Only for a relay inside the network that has no TLS: the e-mails (and the password, if any) go in the clear */
  allowPlain: boolean;
  user: string;
  password: string;
  /** Sender, e.g. "ZPL Designer <nao-responda@empresa.com.br>" */
  from: string;
  /** Address of the application the links in the e-mails open, e.g. https://zpl.empresa.com.br (no trailing slash) */
  appUrl: string;
}

const DISABLED: MailConfig = { enabled: false, host: '', port: 0, secure: false, allowPlain: false, user: '', password: '', from: '', appUrl: '' };

type Env = Record<string, string | undefined>;
const value = (env: Env, name: string): string => (env[name] ?? '').trim();

function flag(env: Env, name: string): boolean {
  const v = value(env, name).toLowerCase();
  if (v === '' || v === 'false' || v === '0') return false;
  if (v === 'true' || v === '1') return true;
  throw new Error(`${name} must be true or false`);
}

/** A plain e-mail address, or "Name <address>"; no line breaks (they would add headers) */
const FROM = /^(?:[^<>\r\n]{1,100} )?<?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/;

export function readMailConfig(env: Env): MailConfig {
  const host = value(env, 'MAIL_SMTP_HOST');
  if (!host) return DISABLED;
  if (!/^[A-Za-z0-9.-]+$/.test(host)) throw new Error('MAIL_SMTP_HOST must be a host name or an IP address');

  const secure = flag(env, 'MAIL_SMTP_SECURE');
  const allowPlain = flag(env, 'MAIL_SMTP_ALLOW_PLAIN');
  if (secure && allowPlain) throw new Error('MAIL_SMTP_SECURE and MAIL_SMTP_ALLOW_PLAIN cannot both be true');

  const portText = value(env, 'MAIL_SMTP_PORT');
  const port = portText ? Number(portText) : (secure ? 465 : 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('MAIL_SMTP_PORT must be a port number (1 to 65535)');

  const user = value(env, 'MAIL_SMTP_USER');
  const password = env.MAIL_SMTP_PASSWORD ?? '';
  if (!user && password) throw new Error('MAIL_SMTP_PASSWORD is set but MAIL_SMTP_USER is not');
  if (user && !password) throw new Error('MAIL_SMTP_USER is set but MAIL_SMTP_PASSWORD is not');

  const from = value(env, 'MAIL_FROM');
  if (!from) throw new Error('MAIL_FROM is required when MAIL_SMTP_HOST is set');
  if (!FROM.test(from)) throw new Error('MAIL_FROM must be an e-mail address, or "Name <address>"');

  const appText = value(env, 'APP_PUBLIC_URL');
  if (!appText) throw new Error('APP_PUBLIC_URL is required when MAIL_SMTP_HOST is set (the links in the e-mails open it)');
  let url: URL;
  try { url = new URL(appText); } catch { throw new Error('APP_PUBLIC_URL must be a full address, e.g. https://zpl.example.com'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('APP_PUBLIC_URL must start with https:// or http://');
  if (url.username || url.password || url.search || url.hash) throw new Error('APP_PUBLIC_URL must not have a user, a query or a fragment');
  const appUrl = `${url.origin}${url.pathname.replace(/\/+$/, '')}`;

  return { enabled: true, host, port, secure, allowPlain, user, password, from, appUrl };
}
