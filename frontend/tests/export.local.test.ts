// The ZPL is downloaded without the outside rendering service; the other formats say they use it.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { exportZpl, usesRenderService } from '../src/utils/zplClient';

jest.mock('../src/utils/authClient', () => ({ API_BASE: '', getToken: () => 'jwt', saveToken: jest.fn(), triggerOn401: jest.fn(), refreshAccessToken: jest.fn(async () => null) }));
import { en } from '../src/i18n/en';
import { ptBR } from '../src/i18n/pt-BR';

const ZPL = '^XA^CI28^FO10,10^FDAção {{LOTE}}^FS^XZ';

afterEach(() => { delete (global as any).fetch; });

test('only the ZPL stays here', () => {
  expect(usesRenderService('zpl')).toBe(false);
  for (const f of ['png', 'pdf', 'epl'] as const) expect(usesRenderService(f)).toBe(true);
});

test('downloading the ZPL asks nothing of anyone and gives exactly the code, accents included', async () => {
  const calls: unknown[] = [];
  (global as any).fetch = (...args: unknown[]) => { calls.push(args); throw new Error('no request expected'); };
  const blob = await exportZpl(ZPL, 800, 600, 'zpl');
  expect(calls).toHaveLength(0);
  expect(await blob.text()).toBe(ZPL);
});

test('both languages say where the content goes before it goes', () => {
  for (const messages of [en, ptBR] as any[]) {
    expect(messages['export.external']).toContain('Labelary');
    expect(messages['pv.external']).toContain('Labelary');
    expect(messages['export.local']).toBeTruthy();
  }
});
