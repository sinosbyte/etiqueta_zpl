// F1: warning when the text of a ^FB block takes more lines than the block allows (font 0, measured without a canvas).

/* eslint-disable @typescript-eslint/no-explicit-any */
import { blockFit, MAX_BLOCK_LINES } from '../src/utils/blockFit';
import { DesignElement } from '../src/types';

const block = (over: Partial<DesignElement> = {}): DesignElement => ({
  id: 'a', type: 'text', x: 0, y: 0, width: 400, height: 30, value: 'Descricao do material', fontSize: 30, fontName: '0',
  block: { maxLines: 1, lineSpacing: 0, justify: 'L', hangingIndent: 0 }, ...over,
});

describe('text in a ^FB block', () => {
  test('a short text fits one line', () => {
    expect(blockFit(block(), {})).toEqual({ needed: 1, allowed: 1, overflow: false, unknownVars: 0 });
  });

  test('narrowing the block makes the text need more lines than allowed', () => {
    const fit = blockFit(block({ width: 120 }), {})!;
    expect(fit.overflow).toBe(true);
    expect(fit.needed).toBeGreaterThan(1);
    expect(fit.allowed).toBe(1);
  });

  test('allowing the lines it needs clears the warning', () => {
    const narrow = blockFit(block({ width: 120 }), {})!;
    const raised = blockFit(block({ width: 120, block: { maxLines: narrow.needed, lineSpacing: 0, justify: 'L', hangingIndent: 0 } }), {})!;
    expect(raised.overflow).toBe(false);
  });

  test('a forced break (\\&) counts as a line', () => {
    expect(blockFit(block({ value: 'A\\&B' }), {})!.needed).toBe(2);
  });

  test('the sample value of a variable is what is checked, and a variable without one is told apart', () => {
    const el = block({ value: '{{DESCR}}', width: 200 });
    // without a sample the name itself is measured, and the variable is reported as unknown
    expect(blockFit(el, {})!.unknownVars).toBe(1);
    const long = 'Parafuso sextavado inox com porca e arruela de pressao grande';
    const withSample = blockFit(el, { DESCR: long })!;
    expect(withSample.unknownVars).toBe(0);
    expect(withSample.overflow).toBe(true);
    expect(withSample.needed).toBeGreaterThan(blockFit(el, { DESCR: 'Parafuso' })!.needed);
  });

  test('anything that is not a text in a block is not checked', () => {
    expect(blockFit(block({ block: undefined }), {})).toBeNull();
    expect(blockFit(block({ type: 'rect' }), {})).toBeNull();
  });

  test('the editor offers up to 9 lines', () => {
    expect(MAX_BLOCK_LINES).toBe(9);
  });
});
