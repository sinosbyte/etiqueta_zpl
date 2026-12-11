// PDF417 (^B7) and Aztec (^BO): the limits and the geometry that does not depend on the data.
// The rows of a PDF417 and the size of an Aztec depend on the data: the editor works them out
// (frontend/src/utils/twoDCodes.ts); here the parser only gives the element a first box.

// ^B7 columns of data, security level, module width (^BY w) and dots per row
export const PDF417_MIN_COLUMNS = 1;
export const PDF417_MAX_COLUMNS = 30;
export const PDF417_DEFAULT_COLUMNS = 3;
export const PDF417_MIN_ROWS = 3;
export const PDF417_MAX_ROWS = 90;
export const PDF417_MAX_SECURITY = 8;
export const PDF417_DEFAULT_SECURITY = 0;
export const PDF417_MIN_ROW_HEIGHT = 1;
export const PDF417_MAX_ROW_HEIGHT = 99;
export const PDF417_DEFAULT_ROW_HEIGHT = 10;
export const PDF417_MIN_MODULE = 1;
export const PDF417_MAX_MODULE = 10;
export const PDF417_DEFAULT_MODULE = 2;
// Rows assumed for a first box, before the editor works the real number out
export const PDF417_PARSED_ROWS = 10;

// Start + left indicator + data columns of 17 modules + right indicator + stop. Same in every printer.
export const pdf417Modules = (columns: number): number => 69 + 17 * columns;

// ^BO magnification (dots per module) and error control (0 = the default, 23% + 3 words; 1 to 99 = percent)
export const AZTEC_MIN_MAGNIFICATION = 1;
export const AZTEC_MAX_MAGNIFICATION = 10;
export const AZTEC_DEFAULT_MAGNIFICATION = 4;
export const AZTEC_MAX_ECC = 99;
// Modules per side assumed for a first box (a compact symbol of 1 layer)
export const AZTEC_PARSED_MODULES = 15;

export const clampInt = (value: number | undefined, min: number, max: number, fallback: number): number =>
  value === undefined || !Number.isFinite(value) ? fallback : Math.max(min, Math.min(max, Math.round(value)));
