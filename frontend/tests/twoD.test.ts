jest.mock('../src/utils/authClient', () => ({ API_BASE: '', getToken: () => null, saveToken: jest.fn(), triggerOn401: jest.fn(), refreshAccessToken: jest.fn(async () => null) }));
jest.mock('../src/utils/zplClient', () => ({ generateZpl: jest.fn(async () => 'ZPL'), parseZpl: jest.fn(), previewBlob: jest.fn(), expandZpl: jest.fn() }));
// The browser loads the encoder on demand; the tests use the same library, already loaded
jest.mock('../src/utils/datamatrix', () => {
  const actual = jest.requireActual('../src/utils/datamatrix');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const bwip = require('bwip-js/node');
  return { ...actual, rawEncode: (options: Record<string, unknown>) => bwip.raw(options)[0] };
});

import { readFileSync } from 'fs';
import { join } from 'path';
import { useDesignerStore } from '../src/store/useDesignerStore';
import {
  aztecBoxSide, aztecPatch, aztecPrinted, pdfBox, pdfModules, pdfPatch, pdfPrinted, resizeAztecPatch, resizePdfPatch,
} from '../src/utils/twoDCodes';
import { elementBox } from '../src/utils/zplText';
import { layerList } from '../src/utils/layers';
import { DesignElement } from '../src/types';
import { en } from '../src/i18n/en';
import { ptBR } from '../src/i18n/pt-BR';

const pdf = (over: Partial<DesignElement> = {}): DesignElement =>
  ({ id: 'p', type: 'pdf417', x: 0, y: 0, width: 240, height: 70, value: 'HELLO WORLD 1234567890', moduleWidth: 2, pdfColumns: 3, pdfRowHeight: 10, ...over });
const azt = (over: Partial<DesignElement> = {}): DesignElement =>
  ({ id: 'a', type: 'aztec', x: 0, y: 0, width: 60, height: 60, value: 'HELLO', aztecMagnification: 4, ...over });

describe('PDF417 no editor (tamanhos medidos no Labelary)', () => {
  it('a largura é 69 + 17 módulos por coluna', () => {
    expect(pdfModules(1)).toBe(86);
    expect(pdfModules(3)).toBe(120);
    expect(pdfBox(pdf({ pdfColumns: 1, value: 'HELLO' }))).toEqual({ width: 172, height: 60 });   // Labelary: 172 x 60
  });

  it('as linhas seguem o valor e o nível de segurança', () => {
    expect(pdfPrinted(pdf())).toMatchObject({ width: 240, height: 50, rows: 5, fits: true });            // Labelary: 240 x 50
    expect(pdfPrinted(pdf({ pdfSecurity: 2 }))).toMatchObject({ width: 240, height: 70, rows: 7 });      // Labelary: 240 x 70
    expect(pdfPrinted(pdf({ pdfColumns: 3, value: 'HELLO' }))?.rows).toBe(3);                            // Labelary: 240 x 30
  });

  it('com linhas fixas a altura é linhas × altura da linha', () => {
    expect(pdfBox(pdf({ pdfRows: 12, pdfRowHeight: 8 }))).toEqual({ width: 240, height: 96 });
  });

  it('valor que não cabe nas colunas e no nível de segurança avisa e guarda uma caixa', () => {
    const printed = pdfPrinted(pdf({ pdfColumns: 1, pdfSecurity: 8 }));
    expect(printed).toMatchObject({ fits: false, symbol: null, width: 172 });
  });

  it('uma {{variável}} sem exemplo é estimada; com exemplo o cálculo fica exato', () => {
    expect(pdfPrinted(pdf({ value: '{{END}}' }))?.estimated).toBe(true);
    expect(pdfPrinted(pdf({ value: '{{END}}' }), { END: 'HELLO' })?.estimated).toBe(false);
  });

  it('mudar um ajuste leva a caixa junto; redimensionar muda a espessura e a altura da linha', () => {
    expect(pdfPatch(pdf(), { moduleWidth: 3 })).toMatchObject({ moduleWidth: 3, width: 360, height: 50 });
    expect(pdfPatch(pdf(), { pdfColumns: 5 })).toMatchObject({ pdfColumns: 5, width: 2 * pdfModules(5) });
    expect(resizePdfPatch(pdf(), 360, 100)).toMatchObject({ moduleWidth: 3, pdfRowHeight: 20, width: 360, height: 100 });
  });

  it('o elemento do editor tem o tamanho que o canvas desenha', () => {
    expect(elementBox(pdf())).toEqual({ width: 240, height: 50 });
  });
});

describe('Aztec no editor', () => {
  it('o tamanho segue o valor (módulos medidos no Labelary)', () => {
    expect(aztecPrinted(azt())).toMatchObject({ modules: 15, size: 60, fits: true });                       // HELLO: 60 x 60
    expect(aztecPrinted(azt({ value: 'HELLO WORLD 1234567890' }))).toMatchObject({ modules: 19, size: 76 }); // 76 x 76
    expect(aztecPrinted(azt({ value: 'x'.repeat(150) }))?.modules).toBe(41);
  });

  it('a correção de erro maior pede um símbolo maior', () => {
    expect(aztecPrinted(azt({ value: 'HELLO', aztecEcc: 90 }))?.modules).toBeGreaterThan(15);
  });

  it('valor longo demais avisa', () => {
    expect(aztecPrinted(azt({ value: 'x'.repeat(5000) }))).toMatchObject({ fits: false, symbol: null });
  });

  it('a caixa é quadrada, acompanha a ampliação e o redimensionar muda a ampliação', () => {
    expect(aztecBoxSide(azt())).toBe(60);
    expect(aztecPatch(azt(), { aztecMagnification: 6 })).toMatchObject({ aztecMagnification: 6, width: 90, height: 90 });
    expect(resizeAztecPatch(azt(), 90, 80)).toMatchObject({ aztecMagnification: 6 });
    expect(elementBox(azt())).toEqual({ width: 60, height: 60 });
  });
});

describe('paleta, camadas e textos', () => {
  it('a paleta cria os elementos com o tamanho que eles imprimem', () => {
    const pid = useDesignerStore.getState().addElement('pdf417');
    const p = useDesignerStore.getState().elements.find(e => e.id === pid)!;
    expect(p).toMatchObject({ type: 'pdf417', pdfColumns: 3, pdfSecurity: 2, moduleWidth: 2 });
    expect({ width: p.width, height: p.height }).toEqual(pdfBox(p));
    const aid = useDesignerStore.getState().addElement('aztec');
    const a = useDesignerStore.getState().elements.find(e => e.id === aid)!;
    expect(a).toMatchObject({ type: 'aztec', aztecMagnification: 4 });
    expect({ width: a.width, height: a.height }).toEqual({ width: aztecBoxSide(a), height: aztecBoxSide(a) });
  });

  it('camadas e textos nos dois idiomas', () => {
    expect(layerList([pdf()])[0]).toMatchObject({ typeKey: 'element.pdf417', detail: 'HELLO WORLD 1234567890' });
    expect(layerList([azt()])[0]).toMatchObject({ typeKey: 'element.aztec', detail: 'HELLO' });
    const keys = ['element.pdf417', 'element.aztec', 'panel.twoDFailed', 'panel.pdfColumns', 'panel.pdfColumnsTitle', 'panel.pdfRowHeight',
      'panel.pdfRowHeightTitle', 'panel.pdfSecurity', 'panel.pdfSecurityTitle', 'panel.pdfFixRows', 'panel.pdfRows', 'panel.pdfPrinted',
      'panel.pdfNoFit', 'panel.pdfNote', 'panel.aztecModuleTitle', 'panel.aztecEcc', 'panel.aztecEccTitle', 'panel.aztecNoFit', 'panel.aztecNote', 'panel.aztecEccHigh'];
    for (const k of keys) {
      expect((en as Record<string, string>)[k]).toBeTruthy();
      expect((ptBR as Record<string, string>)[k]).toBeTruthy();
    }
  });

  it('o canvas e a prévia desenham os elementos', () => {
    for (const f of ['components/Canvas.tsx', 'components/LabelPreview.tsx']) {
      const source = readFileSync(join(__dirname, '../src', f), 'utf8');
      expect(source).toContain("case 'pdf417'");
      expect(source).toContain("case 'aztec'");
    }
  });
});
