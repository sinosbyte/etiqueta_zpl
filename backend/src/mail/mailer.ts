import nodemailer from 'nodemailer';
import { MAIL_CONFIG } from '../config';

/** One e-mail, plain text only (nothing from a user is ever read as HTML) */
export interface OutgoingMail { to: string; subject: string; text: string }

type Send = (mail: OutgoingMail) => Promise<void>;

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;

function smtpSend(mail: OutgoingMail): Promise<void> {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: MAIL_CONFIG.host,
      port: MAIL_CONFIG.port,
      secure: MAIL_CONFIG.secure,
      // Without TLS from the start, STARTTLS is required, so the password and the links never go in the clear
      requireTLS: !MAIL_CONFIG.secure && !MAIL_CONFIG.allowPlain,
      ignoreTLS: MAIL_CONFIG.allowPlain,
      auth: MAIL_CONFIG.user ? { user: MAIL_CONFIG.user, pass: MAIL_CONFIG.password } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
  }
  return transport.sendMail({ from: MAIL_CONFIG.from, to: mail.to, subject: mail.subject, text: mail.text }).then(() => undefined);
}

// The tests put a recorder in place of the SMTP server (and an address for the links)
let override: { send: Send; appUrl: string } | null = null;
export function _setMailForTests(o: { send: Send; appUrl?: string } | null): void {
  override = o ? { send: o.send, appUrl: o.appUrl ?? 'https://zpl.example.test' } : null;
}

/** Whether the server can send e-mails (MAIL_SMTP_HOST set) */
export const isMailEnabled = (): boolean => override !== null || MAIL_CONFIG.enabled;

/** Where the links in the e-mails point: the address of the application, never taken from a request */
export const appUrl = (): string => (override ? override.appUrl : MAIL_CONFIG.appUrl);

export function sendMail(mail: OutgoingMail): Promise<void> {
  if (override) return override.send(mail);
  if (!MAIL_CONFIG.enabled) return Promise.reject(new Error('MAIL_DISABLED'));
  return smtpSend(mail);
}
