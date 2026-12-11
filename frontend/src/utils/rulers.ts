import type { Unit } from '../store/useUnitStore';

/** One mark of a ruler: where it is (in printer dots), whether it carries a number, and the number. */
export interface RulerTick {
  at: number;
  major: boolean;
  label?: string;
}

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
const MIN_LABEL_GAP_PX = 60;   // numbers closer than this would touch

/**
 * The marks of a ruler as long as `lengthDots`, in the unit the fields show (mm or dots), at the canvas zoom.
 * The step between numbers grows as the zoom falls (1, 2, 5, 10 … units), always at least 60 px apart; small marks
 * divide each step in 5 (in 2 for the steps that start with 2), so they are never closer than 12 px.
 */
export function rulerTicks(lengthDots: number, zoom: number, unit: Unit): RulerTick[] {
  const dotsPerUnit = unit === 'mm' ? 8 : 1;
  const pxPerUnit = dotsPerUnit * zoom;
  if (!(lengthDots > 0) || !(pxPerUnit > 0)) return [];

  const step = STEPS.find(s => s * pxPerUnit >= MIN_LABEL_GAP_PX) ?? STEPS[STEPS.length - 1];
  const lead = step / 10 ** Math.floor(Math.log10(step));
  const subdivisions = lead === 2 ? 2 : 5;

  const lengthUnits = lengthDots / dotsPerUnit;
  const ticks: RulerTick[] = [];
  for (let j = 0; ; j++) {
    const value = (j * step) / subdivisions;
    if (value > lengthUnits + 1e-9) break;
    const major = j % subdivisions === 0;
    ticks.push({ at: value * dotsPerUnit, major, ...(major && { label: String(Math.round(value * 1000) / 1000) }) });
  }
  return ticks;
}
