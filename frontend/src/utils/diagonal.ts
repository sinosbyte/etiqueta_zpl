import type { DesignElement } from '../types';

/** The thickness the printer uses: at most what leaves 3 dots of width for the line itself (as the generator writes it). */
export const diagonalThickness = (element: DesignElement): number =>
  Math.max(1, Math.min(Math.round(element.thickness ?? 8), Math.max(1, Math.round(element.width) - 3)));
