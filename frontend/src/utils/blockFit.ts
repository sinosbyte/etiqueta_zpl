import { DesignElement } from '../types';
import { canvasTextParts, layoutText } from './zplText';

// A text in a ^FB block prints at most `maxLines` lines; the printer prints the ones that do not fit over the last
// one. The canvas already outlines it when the text it shows does not fit; this also checks the sample values of the
// {{variables}} (what will print), even when the canvas shows the names.

export const MAX_BLOCK_LINES = 9;   // the most the editor sets (^FB accepts more)

export interface BlockFit {
  needed: number;        // lines the text takes at the block width
  allowed: number;       // lines the block allows
  overflow: boolean;     // needed > allowed
  unknownVars: number;   // {{variables}} without a sample value: their real length is only known when printing
}

/** Whether the text of a ^FB block fits its lines. Null for anything that is not text in a block. */
export function blockFit(el: DesignElement, sampleValues: Record<string, string>): BlockFit | null {
  if (el.type !== 'text' || !el.block) return null;
  const parts = canvasTextParts(el, sampleValues);
  const layout = layoutText(el, parts.map(p => p.text).join(''));
  const unknownVars = new Set(parts.filter(p => p.variable && !sampleValues[p.variable]).map(p => p.variable)).size;
  return { needed: layout.lines.length, allowed: el.block.maxLines, overflow: layout.lines.length > el.block.maxLines, unknownVars };
}
