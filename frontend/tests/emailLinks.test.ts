// O3, etapa 2: the screens of the e-mail links. Their addresses, how the link's secret is read (and removed from the
// address bar), that a confirmation link is never used twice, and what the API's English answers say on screen.

/* eslint-disable @typescript-eslint/no-explicit-any */
const storage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
  setItem: (k: string, v: string) => { storage.set(k, v); },
  removeItem: (k: string) => { storage.delete(k); },
};
const fakeWindow = { location: { hash: '', pathname: '/redefinir-senha' }, history: { replaceState: jest.fn() } };
(globalThis as any).window = fakeWindow;

// The clients read import.meta (Vite), which this runner cannot: they are stood in for
jest.mock('../src/utils/authClient', () => ({ API_BASE: '', limitMessage: (_r: unknown, e: unknown) => String(e) }));
jest.mock('../src/utils/apiClient', () => ({ apiFetch: jest.fn() }));

import { viewFromPath, pathOf } from '../src/utils/navigation';
import { takeLinkToken, confirmEmailWithLink } from '../src/utils/emailClient';
import { apiMessage, t, useLangStore } from '../src/i18n';
import { en } from '../src/i18n/en';
import { ptBR } from '../src/i18n/pt-BR';

describe('the addresses', () => {
  test('each screen of the e-mail links has its own address', () => {
    expect(viewFromPath('/esqueci-senha')).toBe('forgot-password');
    expect(viewFromPath('/redefinir-senha')).toBe('reset-password');
    expect(viewFromPath('/confirmar-email/')).toBe('confirm-email');
    expect(pathOf('reset-password')).toBe('/redefinir-senha');
    expect(pathOf('confirm-email')).toBe('/confirmar-email');
    expect(pathOf('forgot-password')).toBe('/esqueci-senha');
  });
});

describe('the secret of the link', () => {
  beforeEach(() => { fakeWindow.history.replaceState.mockClear(); });

  test('is read from the #fragment and then removed from the address bar', () => {
    fakeWindow.location.hash = '#token=abcDEF_123-xyz';
    expect(takeLinkToken()).toBe('abcDEF_123-xyz');
    expect(fakeWindow.history.replaceState).toHaveBeenCalledWith(null, '', '/redefinir-senha');
    // the same screen built a second time (React in development) still gets it, though the address no longer has it
    fakeWindow.location.hash = '';
    expect(takeLinkToken()).toBe('abcDEF_123-xyz');
  });

  test('a link without it gives nothing, and anything else in the fragment is ignored', () => {
    fakeWindow.location.pathname = '/confirmar-email';
    fakeWindow.location.hash = '';
    expect(takeLinkToken()).toBe('');
    expect(fakeWindow.history.replaceState).not.toHaveBeenCalled();
    fakeWindow.location.hash = '#other=1';
    expect(takeLinkToken()).toBe('');
    // a token with characters a real one never has is not taken
    fakeWindow.location.hash = '#token=<script>';
    expect(takeLinkToken()).toBe('');
  });
});

describe('a confirmation link is used once', () => {
  test('asking twice for the same secret sends one request', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    (globalThis as any).fetch = fetchMock;
    const secret = 'x'.repeat(30);
    await Promise.all([confirmEmailWithLink(secret), confirmEmailWithLink(secret)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/auth/confirm-email');
    expect(JSON.parse(init.body)).toEqual({ token: secret });
  });
});

describe('the words', () => {
  test('the answers of the server are shown in the language on screen', () => {
    useLangStore.setState({ lang: 'pt-BR' } as any);
    expect(apiMessage('Invalid or expired link', 'api.requestFailed')).toBe(ptBR['api.invalidLink']);
    expect(apiMessage('E-mail already confirmed', 'api.requestFailed')).toBe(ptBR['api.alreadyConfirmed']);
    expect(apiMessage('The e-mail could not be sent', 'api.requestFailed')).toBe(ptBR['api.mailFailed']);
    useLangStore.setState({ lang: 'en' } as any);
    expect(apiMessage('Invalid or expired link', 'api.requestFailed')).toBe(en['api.invalidLink']);
    expect(t('login.forgot')).toBe('Forgot my password');
  });

  test('every new text exists in both languages', () => {
    const keys = Object.keys(en).filter(k => /^(forgot|reset|confirm)\./.test(k) || /^account\.(resend|emailConfirmed|emailUnconfirmed)/.test(k));
    expect(keys.length).toBeGreaterThan(15);
    for (const k of keys) expect((ptBR as any)[k]).toBeTruthy();
  });
});
