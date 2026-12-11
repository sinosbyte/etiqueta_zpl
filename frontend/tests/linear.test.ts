jest.mock('../src/utils/authClient', () => ({ API_BASE: '', getToken: () => null, saveToken: jest.fn(), triggerOn401: jest.fn(), refreshAccessToken: jest.fn(async () => null) }));
jest.mock('../src/utils/zplClient', () => ({ generateZpl: jest.fn(async () => 'ZPL'), parseZpl: jest.fn(), previewBlob: jest.fn(), expandZpl: jest.fn() }));

import { readFileSync } from 'fs';
import { join } from 'path';
import { useDesignerStore } from '../src/store/useDesignerStore';
import { elementModules, isValidLinearValue, linearBoxPatch, linearModules, symbologyPatch } from '../src/utils/linearCodes';
import { layerList } from '../src/utils/layers';
import { DesignElement } from '../src/types';
import { en } from '../src/i18n/en';
import { ptBR } from '../src/i18n/pt-BR';

const bar = (over: Partial<DesignElement>): DesignElement =>
  ({ id: 'b', type: 'barcode1d', x: 0, y: 0, width: 190, height: 100, symbology: 'ean13', value: '789123456789', moduleWidth: 2, ...over });

describe('Code 39, EAN-13 e UPC-A no editor', () => {
  it('o comprimento é o mesmo que o servidor calcula', () => {
    expect(linearModules('ean13', '789123456789', 3, false)).toBe(95);
    expect(linearModules('upca', '12345678901', 3, false)).toBe(95);
    expect(linearModules('code39', 'ABC123', 3, false)).toBe(127);
    expect(linearModules('code39', 'ABC123', 3, true)).toBe(143);
    expect(elementModules(bar({ symbology: 'code39', value: '{{COD}}', expectedChars: 8 }))).toBe(10 * 16 - 1);
  });

  it('quais dados cada código aceita', () => {
    expect(isValidLinearValue('code39', 'ABC-123')).toBe(true);
    expect(isValidLinearValue('code39', 'abc')).toBe(false);
    expect(isValidLinearValue('ean13', '789123456789')).toBe(true);
    expect(isValidLinearValue('ean13', '123')).toBe(false);
    expect(isValidLinearValue('upca', '12345678901')).toBe(true);
    expect(isValidLinearValue('upca', '{{UPC}}')).toBe(true);
  });

  it('a caixa acompanha a espessura da barra e o texto, e troca de lado quando girado', () => {
    expect(linearBoxPatch(bar({}), { moduleWidth: 3 })).toEqual({ width: 285, height: 100 });
    expect(linearBoxPatch(bar({ symbology: 'code39', value: 'ABC123' }), { moduleWidth: 2 })).toEqual({ width: 254, height: 100 });
    expect(linearBoxPatch(bar({ width: 100, height: 190, orientation: 'R' }), { moduleWidth: 2 })).toEqual({ width: 100, height: 190 });
  });

  it('trocar o código troca o dado que não vale e acerta o comprimento', () => {
    // dígitos valem no Code 39: o dado fica e o comprimento passa a ser o do Code 39
    expect(symbologyPatch(bar({}), 'code39')).toMatchObject({ symbology: 'code39', value: '789123456789', width: 2 * linearModules('code39', '789123456789', 3, false), height: 100 });
    expect(symbologyPatch(bar({ value: 'abc' }), 'code39')).toMatchObject({ value: 'ABC-123', width: 2 * linearModules('code39', 'ABC-123', 3, false) });
    expect(symbologyPatch(bar({ symbology: 'code39', value: 'ABC' }), 'ean13')).toMatchObject({ symbology: 'ean13', value: '789123456789', width: 190 });
    // dado que também vale no novo código é mantido
    expect(symbologyPatch(bar({ value: '12345678901' }), 'upca')).toMatchObject({ symbology: 'upca', value: '12345678901' });
  });

  it('a paleta cria o elemento com EAN-13 e 190 x 100', () => {
    const id = useDesignerStore.getState().addElement('barcode1d');
    const el = useDesignerStore.getState().elements.find(e => e.id === id)!;
    expect(el).toMatchObject({ type: 'barcode1d', symbology: 'ean13', value: '789123456789', moduleWidth: 2, width: 190, height: 100 });
  });

  it('camadas e textos nos dois idiomas', () => {
    expect(layerList([bar({})])[0]).toMatchObject({ typeKey: 'element.barcode1d', detail: '789123456789' });
    const keys = ['element.barcode1d', 'panel.symbology', 'panel.symbologyCode39', 'panel.symbologyEan13', 'panel.symbologyUpcA', 'panel.checkDigit39',
      'panel.linearNoteEan13', 'panel.linearNoteUpcA', 'panel.linearNoteCode39', 'panel.linearInvalidEan13', 'panel.linearInvalidUpcA', 'panel.linearInvalidCode39'];
    for (const k of keys) {
      expect((en as Record<string, string>)[k]).toBeTruthy();
      expect((ptBR as Record<string, string>)[k]).toBeTruthy();
    }
  });

  it('o canvas e a prévia desenham o elemento', () => {
    for (const f of ['components/Canvas.tsx', 'components/LabelPreview.tsx']) {
      expect(readFileSync(join(__dirname, '../src', f), 'utf8')).toContain("case 'barcode1d'");
    }
  });
});
