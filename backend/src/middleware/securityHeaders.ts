import helmet from 'helmet';

const SELF = "'self'";
const NONE = "'none'";
// The two web fonts of the page (frontend/index.html)
const FONTS = 'https://fonts.bunny.net';

/**
 * What the pages of the app may load. Everything comes from the app itself except the web fonts. The list is whole
 * (no helmet defaults): the defaults include upgrade-insecure-requests, which would send every request of a server
 * reached by plain HTTP to an HTTPS address that does not exist.
 *
 * A new external resource (script, font, image, API called by the browser) has to be added here, or the browser
 * blocks it in production; the development server (Vite) does not send these headers.
 */
export const CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': [SELF],
  'script-src': [SELF],
  'script-src-attr': [NONE],
  // 'unsafe-inline': the code editor (Monaco) and React write styles into the page
  'style-src': [SELF, "'unsafe-inline'", FONTS],
  'font-src': [SELF, FONTS, 'data:'],
  // data: images of the label elements; blob: previews and PDF export
  'img-src': [SELF, 'data:', 'blob:'],
  'connect-src': [SELF],
  'worker-src': [SELF],
  'object-src': [NONE],
  'base-uri': [SELF],
  'form-action': [SELF],
  'frame-ancestors': [SELF],
};

export const securityHeaders = helmet({
  crossOriginOpenerPolicy: false,
  contentSecurityPolicy: { useDefaults: false, directives: CSP_DIRECTIVES },
});
