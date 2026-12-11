import { generateZpl } from './generator';
import { parseZpl } from './parser';
import { ElementSchema } from './schema';
import { Element } from './types';
import { pdf417Modules } from './twoDCodes';

const zplOf = (...elements: Element[]) => generateZpl({ labelWidth: 800, labelHeight: 400, elements });
const pdf = (e: Partial<Element> = {}): Element => ({ id: 'p', type: 'pdf417', x: 10, y: 20, width: 240, height: 60, value: 'HELLO', ...e });
const azt = (e: Partial<Element> = {}): Element => ({ id: 'a', type: 'aztec', x: 10, y: 20, width: 60, height: 60, value: 'HELLO', ...e });
const only = (zpl: string): Element => {
  const els = parseZpl(zpl).elements;
  expect(els).toHaveLength(1);
  return els[0];
};

describe('PDF417 (^B7)', () => {
  it('a largura é 69 + 17 módulos por coluna (medido no Labelary: 3 colunas com ^BY2 = 240 pontos)', () => {
    expect(pdf417Modules(1)).toBe(86);
    expect(pdf417Modules(3)).toBe(120);
    expect(pdf417Modules(30)).toBe(579);
  });

  it('gera ^BY, ^B7 com altura da linha, segurança e colunas; sem linhas fixas deixa o campo vazio', () => {
    expect(zplOf(pdf())).toContain('^FO10,20^BY2^B7N,10,0,3,,N^FDHELLO^FS');
    expect(zplOf(pdf({ moduleWidth: 3, pdfRowHeight: 12, pdfSecurity: 4, pdfColumns: 5, pdfRows: 20 })))
      .toContain('^BY3^B7N,12,4,5,20,N^FDHELLO^FS');
  });

  it('valores fora dos limites são trazidos para dentro', () => {
    expect(zplOf(pdf({ pdfColumns: 99, pdfSecurity: 12, moduleWidth: 40, pdfRows: 500, pdfRowHeight: 0 })))
      .toContain('^BY10^B7N,1,8,30,90,N');
  });

  it('variável dinâmica sai como {{NOME}}', () => {
    expect(zplOf(pdf({ dynamic: true, variableName: 'END' }))).toContain('^FD{{END}}^FS');
  });

  it('lê de volta o que o gerador escreve', () => {
    const el = only(zplOf(pdf({ moduleWidth: 3, pdfRowHeight: 12, pdfSecurity: 4, pdfColumns: 5, pdfRows: 20, value: 'ABC 123' })));
    expect(el).toMatchObject({
      type: 'pdf417', x: 10, y: 20, value: 'ABC 123', moduleWidth: 3, pdfRowHeight: 12, pdfSecurity: 4, pdfColumns: 5, pdfRows: 20,
    });
    expect(el.width).toBe(3 * pdf417Modules(5));
    expect(el.height).toBe(20 * 12);
  });

  it('o que o editor não desenha continua como ZPL cru', () => {
    const base = (b7: string) => `^XA^FO10,20^BY2${b7}^FDHELLO^FS^XZ`;
    expect(only(base('^B7N,10,0,3,,N')).type).toBe('pdf417');
    expect(only(base('^B7R,10,0,3,,N')).type).toBe('raw');      // girado
    expect(only(base('^B7N,10,0,,,N')).type).toBe('raw');       // sem colunas: a impressora escolhe a largura
    expect(only(base('^B7N,10,0,3,,Y')).type).toBe('raw');      // truncado
    expect(only(base('^B7N,10,9,3,,N')).type).toBe('raw');      // segurança 9
    expect(only(base('^B7N,10,0,31,,N')).type).toBe('raw');     // 31 colunas
    expect(only(base('^B7N,10,0,3,2,N')).type).toBe('raw');     // 2 linhas
    expect(only(base('^B7N,,0,3,,N')).type).toBe('raw');        // sem altura da linha
    expect(only('^XA^FT10,20^BY2^B7N,10,0,3,,N^FDHELLO^FS^XZ').type).toBe('raw');   // ^FT
  });
});

describe('Aztec (^BO)', () => {
  it('gera ^BO com ampliação e controle de erro', () => {
    expect(zplOf(azt())).toContain('^FO10,20^BON,4,N,0,N,1^FDHELLO^FS');
    expect(zplOf(azt({ aztecMagnification: 7, aztecEcc: 40 }))).toContain('^BON,7,N,40,N,1^FDHELLO^FS');
    expect(zplOf(azt({ aztecMagnification: 70, aztecEcc: 400 }))).toContain('^BON,10,N,99,N,1');
  });

  it('lê de volta o que o gerador escreve', () => {
    const el = only(zplOf(azt({ aztecMagnification: 6, aztecEcc: 30, value: 'ABC 123' })));
    expect(el).toMatchObject({ type: 'aztec', x: 10, y: 20, value: 'ABC 123', aztecMagnification: 6, aztecEcc: 30 });
    expect(el.width).toBe(el.height);
    expect(only(zplOf(azt())).aztecEcc).toBeUndefined();
  });

  it('aceita a forma curta que muitos ZPL usam (^BON,5)', () => {
    expect(only('^XA^FO10,20^BON,5^FDHELLO^FS^XZ')).toMatchObject({ type: 'aztec', aztecMagnification: 5 });
    expect(only('^XA^FO10,20^BON^FDHELLO^FS^XZ')).toMatchObject({ type: 'aztec', aztecMagnification: 1 });
  });

  it('o que o editor não desenha continua como ZPL cru', () => {
    expect(only('^XA^FO10,20^BOR,4,N,0,N,1^FDHELLO^FS^XZ').type).toBe('raw');   // girado
    expect(only('^XA^FO10,20^BON,4,Y,0,N,1^FDHELLO^FS^XZ').type).toBe('raw');   // canal estendido
    expect(only('^XA^FO10,20^BON,4,N,0,Y,1^FDHELLO^FS^XZ').type).toBe('raw');   // símbolo de menu
    expect(only('^XA^FO10,20^BON,4,N,0,N,2^FDHELLO^FS^XZ').type).toBe('raw');   // vários símbolos
    expect(only('^XA^FO10,20^BON,4,N,101,N,1^FDHELLO^FS^XZ').type).toBe('raw'); // camadas fixas
    expect(only('^XA^FO10,20^BON,11,N,0,N,1^FDHELLO^FS^XZ').type).toBe('raw');  // ampliação 11
    expect(only('^XA^FT10,20^BON,4^FDHELLO^FS^XZ').type).toBe('raw');
  });
});

describe('esquema', () => {
  it('aceita e limita os campos novos', () => {
    const ok = ElementSchema.parse({ ...pdf({ pdfColumns: 4, pdfRows: 10, pdfRowHeight: 8, pdfSecurity: 2 }) });
    expect(ok.pdfColumns).toBe(4);
    expect(ElementSchema.parse(azt({ aztecMagnification: 3, aztecEcc: 25 })).aztecEcc).toBe(25);
    expect(() => ElementSchema.parse(pdf({ pdfColumns: 31 }))).toThrow();
    expect(() => ElementSchema.parse(pdf({ pdfRows: 2 }))).toThrow();
    expect(() => ElementSchema.parse(pdf({ pdfSecurity: 9 }))).toThrow();
    expect(() => ElementSchema.parse(azt({ aztecMagnification: 11 }))).toThrow();
    expect(() => ElementSchema.parse(azt({ aztecEcc: 100 }))).toThrow();
  });
});
