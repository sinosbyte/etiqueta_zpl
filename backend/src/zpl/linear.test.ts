import { generateZpl } from './generator';
import { parseZpl } from './parser';
import { Element } from './types';
import { code39Chars, isValidLinearValue, linearModules } from './linearCodes';

const zplOf = (...elements: Element[]) => generateZpl({ labelWidth: 800, labelHeight: 400, elements });
const bar = (e: Partial<Element>): Element => ({ id: 'b', type: 'barcode1d', x: 10, y: 20, width: 190, height: 100, ...e });

describe('largura dos códigos (medida no Labelary)', () => {
  it('EAN-13 e UPC-A têm sempre 95 módulos', () => {
    expect(linearModules('ean13', '789123456789', 3, false)).toBe(95);
    expect(linearModules('upca', '12345678901', 3, false)).toBe(95);
  });

  it('Code 39: cada caractere, mais o * de início e fim, ocupa 16 módulos com razão 3 (menos 1)', () => {
    expect(linearModules('code39', 'ABC123', 3, false)).toBe(127);   // 254 pontos com ^BY2, como no Labelary
    expect(linearModules('code39', 'ABC123', 3, true)).toBe(143);    // com o verificador, 286 pontos
    expect(linearModules('code39', 'ABC123', 2, false)).toBe(8 * 13 - 1);
  });

  it('uma {{variável}} conta pelos caracteres informados, ou 12', () => {
    expect(code39Chars('{{COD}}')).toBe(12);
    expect(code39Chars('{{COD}}', 8)).toBe(8);
    expect(code39Chars('AB-{{N}}', 5)).toBe(8);
  });

  it('texto com muitas chaves abertas é lido em tempo linear (alerta do CodeQL)', () => {
    const hostile = '{{'.repeat(50000);
    const start = Date.now();
    code39Chars(hostile);
    isValidLinearValue('code39', hostile);
    expect(Date.now() - start).toBeLessThan(500);
    expect(code39Chars('AB-{{N}}-{{ M }}', 4)).toBe(3 + 4 + 1 + 7);   // só nomes de variável contam (A-Z, 0-9, _)
  });

  it('quais dados cada código aceita', () => {
    expect(isValidLinearValue('code39', 'AB-12 $/+%.')).toBe(true);
    expect(isValidLinearValue('code39', 'abc')).toBe(false);
    expect(isValidLinearValue('ean13', '789123456789')).toBe(true);
    expect(isValidLinearValue('ean13', '7891234567895')).toBe(true);
    expect(isValidLinearValue('ean13', '12345')).toBe(false);
    expect(isValidLinearValue('upca', '12345678901')).toBe(true);
    expect(isValidLinearValue('upca', '1234567890')).toBe(false);
    expect(isValidLinearValue('ean13', '{{EAN}}')).toBe(true);
  });
});

describe('gerador: Code 39, EAN-13 e UPC-A', () => {
  it('EAN-13 sai como ^BE, com a espessura da barra vinda da largura', () => {
    expect(zplOf(bar({ symbology: 'ean13', value: '789123456789', width: 190 }))).toContain('^FO10,20^BY2^BEN,100,Y,N^FD789123456789^FS');
  });

  it('UPC-A sai como ^BU e imprime o dígito verificador', () => {
    expect(zplOf(bar({ symbology: 'upca', value: '12345678901', width: 285 }))).toContain('^BY3^BUN,100,Y,N,Y^FD12345678901^FS');
  });

  it('Code 39 sai como ^B3 com a razão e o verificador Mod 43', () => {
    expect(zplOf(bar({ symbology: 'code39', value: 'ABC123', width: 254 }))).toContain('^BY2,3^B3N,N,100,Y,N^FDABC123^FS');
    expect(zplOf(bar({ symbology: 'code39', value: 'ABC123', width: 286, checkDigit: true }))).toContain('^BY2,3^B3N,Y,100,Y,N^FDABC123^FS');
  });

  it('sem símbolo guardado é EAN-13; sem linha de interpretação e girado', () => {
    const out = zplOf(bar({ value: '789123456789', width: 100, height: 190, orientation: 'R', printLine: false }));
    expect(out).toContain('^BY2^BER,100,N,N^FD789123456789^FS');
  });

  it('a variável vira {{NOME}} no dado e a espessura nunca passa de 10', () => {
    expect(zplOf(bar({ symbology: 'code39', dynamic: true, variableName: 'COD', width: 400, expectedChars: 8 }))).toContain('^B3N,N,100,Y,N^FD{{COD}}^FS');
    expect(zplOf(bar({ symbology: 'ean13', value: '789123456789', width: 5000 }))).toContain('^BY10^BE');
  });
});

describe('leitor: Code 39, EAN-13 e UPC-A', () => {
  it('lê ^B3, ^BE e ^BU de volta como o elemento, com a caixa em módulos × espessura', () => {
    const parsed = parseZpl('^XA\n^FO10,20^BY2,3^B3N,N,100,Y,N^FDABC123^FS\n^FO10,150^BY2^BEN,80,Y,N^FD789123456789^FS\n^FO10,250^BY3^BUN,60,N,N,Y^FD12345678901^FS\n^XZ');
    expect(parsed.elements.map(e => e.type)).toEqual(['barcode1d', 'barcode1d', 'barcode1d']);
    expect(parsed.elements[0]).toMatchObject({ symbology: 'code39', value: 'ABC123', width: 254, height: 100, moduleWidth: 2, ratio: 3 });
    expect(parsed.elements[1]).toMatchObject({ symbology: 'ean13', width: 190, height: 80 });
    expect(parsed.elements[2]).toMatchObject({ symbology: 'upca', width: 285, height: 60, printLine: false });
  });

  it('o que o gerador escreve volta igual', () => {
    const first = zplOf(
      bar({ symbology: 'code39', value: 'ABC123', width: 286, checkDigit: true }),
      bar({ y: 150, symbology: 'ean13', value: '789123456789', width: 190, height: 80, printLine: false }),
      bar({ y: 250, symbology: 'upca', value: '12345678901', width: 190 }),
      bar({ y: 300, symbology: 'code39', value: 'XY-9', width: 160, orientation: 'I' }),
    );
    expect(generateZpl({ labelWidth: 800, labelHeight: 400, elements: parseZpl(first).elements })).toBe(first);
  });

  it('girado troca largura e altura da caixa e volta igual', () => {
    const first = zplOf(bar({ symbology: 'ean13', value: '789123456789', width: 100, height: 190, orientation: 'B' }));
    const parsed = parseZpl(first).elements[0];
    expect(parsed).toMatchObject({ width: 100, height: 190, orientation: 'B' });
    expect(generateZpl({ labelWidth: 800, labelHeight: 400, elements: [parsed] })).toBe(first);
  });

  it('variável no dado vira elemento dinâmico', () => {
    const parsed = parseZpl('^XA\n^FO10,20^BY2,3^B3N,N,100,Y,N^FD{{COD}}^FS\n^XZ').elements[0];
    expect(parsed).toMatchObject({ type: 'barcode1d', dynamic: true, variableName: 'COD' });
  });

  it('dado que o código não aceita, ^FT, ^FB e ^BU sem dígito verificador ficam como ZPL cru', () => {
    const parsed = parseZpl([
      '^XA',
      '^FO10,20^BY2,3^B3N,N,100,Y,N^FDabc^FS',           // minúsculas
      '^FO10,20^BY2^BEN,100,Y,N^FD123^FS',               // poucos dígitos
      '^FT10,200^BY2^BEN,100,Y,N^FD789123456789^FS',     // ^FT
      '^FO10,20^FB200,1,0,C,0^BY2^BEN,100,Y,N^FD789123456789^FS',
      '^FO10,20^BY2^BUN,100,Y,N,N^FD12345678901^FS',     // sem o dígito verificador
      '^XZ',
    ].join('\n'));
    expect(parsed.elements.map(e => e.type)).toEqual(['raw', 'raw', 'raw', 'raw', 'raw']);
  });
});
