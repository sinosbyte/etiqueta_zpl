import { generateZpl } from './generator';
import { parseZpl } from './parser';
import { Element } from './types';

const zplOf = (...elements: Element[]) => generateZpl({ labelWidth: 800, labelHeight: 400, elements });
const el = (e: Partial<Element> & Pick<Element, 'type'>): Element => ({ id: 'e', x: 10, y: 20, width: 100, height: 60, ...e });

describe('elipse e círculo', () => {
  it('lados iguais saem como ^GC, lados diferentes como ^GE', () => {
    expect(zplOf(el({ type: 'ellipse', width: 80, height: 80, thickness: 6 }))).toContain('^FO10,20^GC80,6^FS');
    expect(zplOf(el({ type: 'ellipse', width: 200, height: 60, thickness: 6 }))).toContain('^FO10,20^GE200,60,6^FS');
  });

  it('a espessura padrão é 8 e o preenchimento usa o lado menor', () => {
    expect(zplOf(el({ type: 'ellipse', width: 200, height: 60 }))).toContain('^GE200,60,8^FS');
    expect(zplOf(el({ type: 'ellipse', width: 200, height: 60, filled: true }))).toContain('^GE200,60,60^FS');
  });

  it('a espessura nunca passa do lado menor e a cor branca e a impressão invertida saem', () => {
    expect(zplOf(el({ type: 'ellipse', width: 40, height: 40, thickness: 500 }))).toContain('^GC40,40^FS');
    const out = zplOf(el({ type: 'ellipse', width: 200, height: 60, thickness: 4, color: 'W', reversed: true }));
    expect(out).toContain('^FO10,20^FR^GE200,60,4,W^FS');
  });

  it('lê ^GC e ^GE de volta, com a mesma figura', () => {
    const parsed = parseZpl('^XA\n^FO10,20^GC80,6^FS\n^FO10,120^GE200,60,6,W^FS\n^FO10,220^GC60,60^FS\n^XZ');
    expect(parsed.elements.map(e => e.type)).toEqual(['ellipse', 'ellipse', 'ellipse']);
    expect(parsed.elements[0]).toMatchObject({ x: 10, y: 20, width: 80, height: 80, thickness: 6 });
    expect(parsed.elements[1]).toMatchObject({ width: 200, height: 60, thickness: 6, color: 'W' });
    expect(parsed.elements[2]).toMatchObject({ width: 60, height: 60, filled: true });
  });

  it('o que o gerador escreve volta igual', () => {
    const first = zplOf(el({ type: 'ellipse', width: 200, height: 60, thickness: 5 }), el({ type: 'ellipse', y: 100, width: 70, height: 70, filled: true }));
    const again = generateZpl({ labelWidth: 800, labelHeight: 400, elements: parseZpl(first).elements });
    expect(again).toBe(first);
  });

  it('^FT e ^FB continuam como ZPL cru (preservados)', () => {
    const parsed = parseZpl('^XA\n^FT10,100^GC80,6^FS\n^FO10,10^FB200,1,0,C,0^GE100,50,2^FS\n^XZ');
    expect(parsed.elements.map(e => e.type)).toEqual(['raw', 'raw']);
  });
});

describe('linha diagonal', () => {
  it('escreve ^GD com a largura sem a espessura e a inclinação', () => {
    // a caixa do elemento é o que se vê: 208 de largura com traço de 8 = ^GD de 200
    expect(zplOf(el({ type: 'diagonal', width: 208, height: 100, thickness: 8, diagonal: 'R' }))).toContain('^FO10,20^GD200,100,8,B,R^FS');
    expect(zplOf(el({ type: 'diagonal', width: 208, height: 100, thickness: 8 }))).toContain('^GD200,100,8,B,L^FS');
  });

  it('sem espessura usa 8; espessura grande demais é limitada', () => {
    expect(zplOf(el({ type: 'diagonal', width: 208, height: 100 }))).toContain('^GD200,100,8,B,L^FS');
    expect(zplOf(el({ type: 'diagonal', width: 20, height: 100, thickness: 99 }))).toContain('^GD3,100,17,B,L^FS');
  });

  it('lê ^GD de volta somando a espessura à largura', () => {
    const parsed = parseZpl('^XA\n^FO10,20^GD200,100,8,B,R^FS\n^FO10,200^GD150,50,4^FS\n^XZ');
    expect(parsed.elements[0]).toMatchObject({ type: 'diagonal', width: 208, height: 100, thickness: 8, diagonal: 'R' });
    expect(parsed.elements[1]).toMatchObject({ type: 'diagonal', width: 154, height: 50, thickness: 4 });
    expect(parsed.elements[1].diagonal).toBeUndefined();   // sem orientação = L, o padrão do ZPL
  });

  it('o que o gerador escreve volta igual, branca e invertida também', () => {
    const first = zplOf(
      el({ type: 'diagonal', width: 208, height: 100, thickness: 8, diagonal: 'R' }),
      el({ type: 'diagonal', y: 150, width: 154, height: 50, thickness: 4, color: 'W', reversed: true }),
    );
    expect(generateZpl({ labelWidth: 800, labelHeight: 400, elements: parseZpl(first).elements })).toBe(first);
  });
});
