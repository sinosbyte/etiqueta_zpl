jest.mock('../src/utils/authClient', () => ({ API_BASE: '', getToken: () => null, saveToken: jest.fn(), triggerOn401: jest.fn(), refreshAccessToken: jest.fn(async () => null) }));
const generateZpl = jest.fn(async () => '^XA\n^FDNOVO^FS\n^XZ');
jest.mock('../src/utils/zplClient', () => ({ generateZpl: (...a: unknown[]) => generateZpl(...(a as [])), parseZpl: jest.fn(), previewBlob: jest.fn(), expandZpl: jest.fn() }));
jest.mock('../src/utils/designsClient', () => ({
  apiGetVersion: jest.fn(async () => ({
    versionNumber: 1, zpl: '^XA\n^FDANTIGO^FS\n^XZ', elements: [], labelWidth: 800, labelHeight: 1200, sampleValues: {}, pagesConfig: null,
  })),
}));

import { useDesignerStore } from '../src/store/useDesignerStore';
import { useDesignsStore } from '../src/store/useDesignsStore';
import { editorSignature } from '../src/utils/unsaved';

const flush = () => new Promise(r => setTimeout(r, 20));

describe('abrir um design salvo refaz o ZPL', () => {
  beforeEach(() => generateZpl.mockClear());

  it('o código mostrado vem do gerador de hoje, não do que estava gravado', async () => {
    await useDesignsStore.getState().loadVersion(1, 1);
    await flush();
    expect(generateZpl).toHaveBeenCalledTimes(1);
    expect(useDesignerStore.getState().zplCode).toBe('^XA\n^FDNOVO^FS\n^XZ');
  });

  it('refazer o código não conta como alteração não salva', async () => {
    await useDesignsStore.getState().loadVersion(1, 1);
    await flush();
    expect(editorSignature(useDesignerStore.getState())).toBe(useDesignsStore.getState().savedSignature);
  });

  it('se o gerador falhar, o código gravado continua à mostra', async () => {
    generateZpl.mockRejectedValueOnce(new Error('fora do ar'));
    await useDesignsStore.getState().loadVersion(1, 1);
    await flush();
    expect(useDesignerStore.getState().zplCode).toBe('^XA\n^FDANTIGO^FS\n^XZ');
  });
});
