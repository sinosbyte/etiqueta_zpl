// 04/12/2026: the pictures of the templates showed {{NAMES}}, far wider than what prints, so text left the label.
// They are drawn with example values instead; these test which values are used and how the elements receive them.
import { DesignElement } from '../src/types';
import { templateSamples } from '../src/utils/templateSamples';
import { withSampleValue } from '../src/utils/sampleValue';

const el = (over: Partial<DesignElement>): DesignElement =>
  ({ id: 'e', type: 'text', x: 0, y: 0, width: 100, height: 20, ...over }) as DesignElement;

describe('example values of the template pictures', () => {
  test('for dynamic fields and for variables inside a text', () => {
    const samples = templateSamples([
      el({ dynamic: true, variableName: 'ENDERECO', value: '{{ENDERECO}}' }),
      el({ value: '{{VOLUME}} / {{TOTAL}}' }),
    ]);
    expect(samples).toEqual({ ENDERECO: 'A12.03.02', VOLUME: '2', TOTAL: '5' });
  });

  test('the name matches in any case and keeps the way it was written', () => {
    expect(templateSamples([el({ value: '{{Lote}}' })])).toEqual({ Lote: 'L240815' });
  });

  test('a variable without an example keeps showing its name', () => {
    expect(templateSamples([el({ value: '{{CAMPO_NOVO}}' })])).toEqual({});
  });

  test('a barcode receives the value, so real bars are drawn; the template element is not changed', () => {
    const barcode = el({ type: 'barcode128', dynamic: true, variableName: 'UC', value: '{{UC}}' });
    const shown = withSampleValue(barcode, templateSamples([barcode]));
    expect(shown).toMatchObject({ dynamic: false, value: '00123456789012345678' });
    expect(barcode).toMatchObject({ dynamic: true, value: '{{UC}}' });
  });

  test('a text with one variable unknown stays as it is', () => {
    const qr = el({ type: 'qrcode', value: '{{LOTE}}-{{OUTRO}}' });
    expect(withSampleValue(qr, templateSamples([qr]))).toBe(qr);
  });
});
