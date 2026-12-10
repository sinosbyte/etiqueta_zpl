import { readFileSync } from 'fs';
import { join } from 'path';
jest.mock('../src/utils/authClient', () => ({ API_BASE: '', getToken: () => null, saveToken: jest.fn(), triggerOn401: jest.fn(), refreshAccessToken: jest.fn(async () => null) }));
jest.mock('../src/utils/zplClient', () => ({ generateZpl: jest.fn(async () => 'ZPL'), parseZpl: jest.fn(), previewBlob: jest.fn(), expandZpl: jest.fn() }));

import { useDesignerStore } from '../src/store/useDesignerStore';

describe('indicador de tamanho ao redimensionar', () => {
  afterEach(() => useDesignerStore.getState().setResizeBox(null));

  it('guarda a caixa e a limpa', () => {
    const { setResizeBox } = useDesignerStore.getState();
    setResizeBox({ x: 8, y: 16, width: 200, height: 40, page: 0 });
    expect(useDesignerStore.getState().resizeBox).toEqual({ x: 8, y: 16, width: 200, height: 40, page: 0 });
    setResizeBox(null);
    expect(useDesignerStore.getState().resizeBox).toBeNull();
  });

  it('limpar sem nada guardado não troca o estado', () => {
    const before = useDesignerStore.getState();
    useDesignerStore.getState().setResizeBox(null);
    expect(useDesignerStore.getState()).toBe(before);
  });

  it('o gancho informa a caixa final a cada passo e limpa ao soltar', () => {
    const src = readFileSync(join(__dirname, '../src/hooks/useElementResize.ts'), 'utf8');
    expect((src.match(/setResizeBox\(\{/g) ?? []).length).toBe(2);
    const end = src.slice(src.indexOf('const handleResizeEnd'));
    expect(end).toContain('setResizeBox(null)');
  });
});
