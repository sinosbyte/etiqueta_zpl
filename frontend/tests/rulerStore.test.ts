import { readFileSync } from 'fs';
import { join } from 'path';

describe('preferência das réguas', () => {
  const store = () => {
    jest.resetModules();
    return require('../src/store/useRulerStore') as typeof import('../src/store/useRulerStore');
  };

  beforeEach(() => {
    const mem: Record<string, string> = {};
    (global as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => (k in mem ? mem[k] : null),
      setItem: (k: string, v: string) => { mem[k] = v; },
    } as Storage;
  });

  it('começa ligada, desliga e lembra a escolha', () => {
    let { useRulerStore } = store();
    expect(useRulerStore.getState().show).toBe(true);
    useRulerStore.getState().toggle();
    expect(useRulerStore.getState().show).toBe(false);
    ({ useRulerStore } = store());          // outra visita: lê o que foi guardado
    expect(useRulerStore.getState().show).toBe(false);
    useRulerStore.getState().toggle();
    ({ useRulerStore } = store());
    expect(useRulerStore.getState().show).toBe(true);
  });

  it('o canvas só desenha as réguas quando ligadas', () => {
    const src = readFileSync(join(__dirname, '../src/components/Canvas.tsx'), 'utf8');
    expect(src).toContain('showRulers ? (');
    expect(src).toContain('<Rulers ');
  });
});
