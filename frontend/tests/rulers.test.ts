import { rulerTicks } from '../src/utils/rulers';
import { ZOOM_100 } from '../src/utils/units';

const labels = (ticks: ReturnType<typeof rulerTicks>) => ticks.filter(k => k.label !== undefined).map(k => k.label);

describe('marcas das réguas', () => {
  it('começa no zero e não passa do fim da etiqueta', () => {
    const ticks = rulerTicks(800, ZOOM_100, 'mm');   // 100 mm
    expect(ticks[0]).toEqual({ at: 0, major: true, label: '0' });
    expect(Math.max(...ticks.map(k => k.at))).toBeLessThanOrEqual(800);
  });

  it('as posições crescem e os números são múltiplos do passo', () => {
    const ticks = rulerTicks(1200, ZOOM_100, 'mm');
    for (let i = 1; i < ticks.length; i++) expect(ticks[i].at).toBeGreaterThan(ticks[i - 1].at);
    const nums = labels(ticks).map(Number);
    const step = nums[1] - nums[0];
    expect(nums.every((n, i) => n === i * step)).toBe(true);
  });

  it('em mm um número fica em n × 8 pontos; em pontos, no próprio ponto', () => {
    const mm = rulerTicks(800, ZOOM_100, 'mm').find(k => k.label === '20');
    expect(mm?.at).toBe(160);
    const dots = rulerTicks(800, ZOOM_100, 'dots').find(k => k.label === '100');
    expect(dots?.at).toBe(100);
  });

  it('os números nunca ficam a menos de 60 px um do outro', () => {
    for (const zoom of [0.1, 0.35, ZOOM_100, 2, 6]) {
      const nums = rulerTicks(1200, zoom, 'mm').filter(k => k.label !== undefined);
      for (let i = 1; i < nums.length; i++) expect((nums[i].at - nums[i - 1].at) * zoom).toBeGreaterThanOrEqual(59.999);
    }
  });

  it('entre dois números há marcas pequenas, nunca a menos de 12 px uma da outra', () => {
    for (const zoom of [0.1, ZOOM_100, 6]) {
      const ticks = rulerTicks(1200, zoom, 'mm');
      expect(ticks.some(k => !k.major)).toBe(true);
      for (let i = 1; i < ticks.length; i++) expect((ticks[i].at - ticks[i - 1].at) * zoom).toBeGreaterThanOrEqual(11.999);
    }
  });

  it('sem tamanho ou sem zoom não desenha nada', () => {
    expect(rulerTicks(0, ZOOM_100, 'mm')).toEqual([]);
    expect(rulerTicks(800, 0, 'mm')).toEqual([]);
  });
});
