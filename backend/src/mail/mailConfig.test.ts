import { readMailConfig } from './mailConfig';

// The e-mail settings (O3): absent = nothing is sent; set and wrong = the server does not start; the password never
// appears in a message.

const ok = { MAIL_SMTP_HOST: 'smtp.example.com', MAIL_FROM: 'ZPL Designer <nao-responda@example.com>', APP_PUBLIC_URL: 'https://zpl.example.com' };

test('without a host nothing is sent, whatever else is set', () => {
  expect(readMailConfig({}).enabled).toBe(false);
  expect(readMailConfig({ MAIL_SMTP_HOST: '   ', MAIL_FROM: 'x' }).enabled).toBe(false);
});

test('a complete setting: STARTTLS on 587 by default, TLS on 465 with SECURE', () => {
  expect(readMailConfig(ok)).toMatchObject({ enabled: true, host: 'smtp.example.com', port: 587, secure: false, allowPlain: false, appUrl: 'https://zpl.example.com' });
  expect(readMailConfig({ ...ok, MAIL_SMTP_SECURE: 'true' })).toMatchObject({ port: 465, secure: true });
  expect(readMailConfig({ ...ok, MAIL_SMTP_PORT: '2525' }).port).toBe(2525);
});

test('the address of the links loses the trailing slash and may have a path', () => {
  expect(readMailConfig({ ...ok, APP_PUBLIC_URL: 'https://zpl.example.com/' }).appUrl).toBe('https://zpl.example.com');
  expect(readMailConfig({ ...ok, APP_PUBLIC_URL: 'https://example.com/zpl/' }).appUrl).toBe('https://example.com/zpl');
});

test.each([
  [{ MAIL_FROM: '' }, /MAIL_FROM is required/],
  [{ MAIL_FROM: 'no-address' }, /MAIL_FROM must be/],
  [{ MAIL_FROM: 'a@b.com\r\nBcc: x@y.com' }, /MAIL_FROM must be/],
  [{ APP_PUBLIC_URL: '' }, /APP_PUBLIC_URL is required/],
  [{ APP_PUBLIC_URL: 'zpl.example.com' }, /full address/],
  [{ APP_PUBLIC_URL: 'ftp://zpl.example.com' }, /https:\/\/ or http:\/\//],
  [{ APP_PUBLIC_URL: 'https://zpl.example.com/?x=1' }, /query or a fragment/],
  [{ APP_PUBLIC_URL: 'https://u:p@zpl.example.com' }, /user/],
  [{ MAIL_SMTP_PORT: '70000' }, /port number/],
  [{ MAIL_SMTP_SECURE: 'sim' }, /true or false/],
  [{ MAIL_SMTP_SECURE: 'true', MAIL_SMTP_ALLOW_PLAIN: 'true' }, /cannot both/],
  [{ MAIL_SMTP_HOST: 'smtp.example.com; rm' }, /host name/],
  [{ MAIL_SMTP_USER: 'conta' }, /MAIL_SMTP_PASSWORD is not/],
])('refuses %p', (over, message) => {
  expect(() => readMailConfig({ ...ok, ...over })).toThrow(message);
});

test('the password is never in a message', () => {
  const secret = 'S3nha-Secreta!';
  try { readMailConfig({ ...ok, MAIL_SMTP_PASSWORD: secret }); } catch (e) { expect(String(e)).not.toContain(secret); }
  try { readMailConfig({ ...ok, MAIL_SMTP_PASSWORD: secret, APP_PUBLIC_URL: '' }); throw new Error('should fail'); } catch (e) {
    expect(String(e)).not.toContain(secret);
  }
});
