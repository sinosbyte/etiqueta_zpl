// Code 39, EAN-13 and UPC-A (the 'barcode1d' element): geometry and data rules shared by the parser and the generator.

export type Symbology = 'code39' | 'ean13' | 'upca';

/** Characters assumed for a Code 39 {{variable}} when the element does not say how many it prints. */
export const CODE39_PLACEHOLDER_CHARS = 12;

/** EAN-13 and UPC-A are always 95 modules long: 3 + 6 x 7 + 5 + 6 x 7 + 3. */
export const EAN_UPC_MODULES = 95;

const VARIABLE_RE = /\{\{[A-Za-z0-9_]*\}\}/g;

/** Characters Code 39 can print (the start/stop * is added by the printer). */
const CODE39_DATA_RE = /^[0-9A-Z\-. $/+%]+$/;

/** True when the data has a {{variable}}, whose real value is only known when printing. */
export const hasVariable = (value: string): boolean => /\{\{[A-Za-z0-9_]*\}\}/.test(value);

/** Whether the printer takes this data for the symbology. Data with a {{variable}} is accepted: it is checked when printing. */
export function isValidLinearValue(symbology: Symbology, value: string): boolean {
  if (hasVariable(value)) return true;
  if (symbology === 'code39') return CODE39_DATA_RE.test(value);
  if (symbology === 'ean13') return /^\d{12,13}$/.test(value);
  return /^\d{11,12}$/.test(value);
}

/** Characters the symbol prints: the data, each {{variable}} counting as `expectedChars` (or the placeholder). */
export function code39Chars(value: string, expectedChars?: number): number {
  const literal = value.replace(VARIABLE_RE, '').length;
  const variables = (value.match(VARIABLE_RE) ?? []).length;
  return literal + variables * (expectedChars ?? CODE39_PLACEHOLDER_CHARS);
}

/**
 * Symbol length in narrow-bar modules. Code 39: every character (and the start and stop *) is 6 narrow + 3 wide
 * elements, with one narrow module between characters; a check digit is one more character.
 */
export function linearModules(symbology: Symbology, value: string, ratio: number, checkDigit: boolean, expectedChars?: number): number {
  if (symbology !== 'code39') return EAN_UPC_MODULES;
  const characters = code39Chars(value, expectedChars) + (checkDigit ? 1 : 0) + 2;
  return Math.round(characters * (3 * ratio + 7) - 1);
}
