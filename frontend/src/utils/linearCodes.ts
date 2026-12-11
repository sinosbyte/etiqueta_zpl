import { DesignElement } from '../types';

// Code 39, EAN-13 and UPC-A (the 'barcode1d' element). Mirrors backend/src/zpl/linearCodes.ts.

export type Symbology = 'code39' | 'ean13' | 'upca';

export const SYMBOLOGIES: Symbology[] = ['ean13', 'upca', 'code39'];

/** Characters assumed for a Code 39 {{variable}} when the element does not say how many it prints. */
export const CODE39_PLACEHOLDER_CHARS = 12;

/** EAN-13 and UPC-A are always 95 modules long. */
export const EAN_UPC_MODULES = 95;

export const DEFAULT_LINEAR_VALUE: Record<Symbology, string> = {
  ean13: '789123456789',
  upca: '12345678901',
  code39: 'ABC-123',
};

const VARIABLE_RE = /\{\{[A-Za-z0-9_]*\}\}/g;
const CODE39_DATA_RE = /^[0-9A-Z\-. $/+%]+$/;

export const symbologyOf = (el: DesignElement): Symbology => el.symbology ?? 'ean13';

export const hasVariable = (value: string): boolean => /\{\{[A-Za-z0-9_]*\}\}/.test(value);

/** Whether the printer takes this data for the symbology. Data with a {{variable}} is accepted. */
export function isValidLinearValue(symbology: Symbology, value: string): boolean {
  if (hasVariable(value)) return true;
  if (symbology === 'code39') return CODE39_DATA_RE.test(value);
  if (symbology === 'ean13') return /^\d{12,13}$/.test(value);
  return /^\d{11,12}$/.test(value);
}

/** Characters the symbol prints: each {{variable}} counts as `expectedChars` (or the placeholder). */
export function code39Chars(value: string, expectedChars?: number): number {
  const literal = value.replace(VARIABLE_RE, '').length;
  const variables = (value.match(VARIABLE_RE) ?? []).length;
  return literal + variables * (expectedChars ?? CODE39_PLACEHOLDER_CHARS);
}

/** Symbol length in narrow-bar modules (Code 39: 3 x ratio + 7 per character, with the * start and stop). */
export function linearModules(symbology: Symbology, value: string, ratio: number, checkDigit: boolean, expectedChars?: number): number {
  if (symbology !== 'code39') return EAN_UPC_MODULES;
  const characters = code39Chars(value, expectedChars) + (checkDigit ? 1 : 0) + 2;
  return Math.round(characters * (3 * ratio + 7) - 1);
}

const isRotated = (el: DesignElement): boolean => el.orientation === 'R' || el.orientation === 'B';

/** Modules of the element as it stands now. */
export const elementModules = (el: DesignElement, value: string = el.value ?? ''): number =>
  linearModules(symbologyOf(el), value, el.ratio ?? 3, !!el.checkDigit && symbologyOf(el) === 'code39', el.expectedChars);

/** The box (bars length x bar height, swapped when rotated) that prints `moduleWidth` dots per narrow bar. */
export function linearBoxPatch(el: DesignElement, over: Partial<DesignElement> = {}): Partial<DesignElement> {
  const next = { ...el, ...over };
  const length = (next.moduleWidth ?? 2) * elementModules(next);
  const height = isRotated(next) ? next.width : next.height;
  return isRotated(next) ? { width: height, height: length } : { width: length, height };
}

/** Changing the code: the data is replaced when it is not valid for the new one, and the length follows. */
export function symbologyPatch(el: DesignElement, symbology: Symbology): Partial<DesignElement> {
  const value = isValidLinearValue(symbology, el.value ?? '') && !el.dynamic ? el.value : DEFAULT_LINEAR_VALUE[symbology];
  const patch: Partial<DesignElement> = { symbology, ...(el.dynamic ? {} : { value }) };
  if (symbology !== 'code39') patch.checkDigit = undefined;
  return { ...patch, ...linearBoxPatch(el, patch) };
}
