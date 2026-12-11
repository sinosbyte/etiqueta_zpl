import { DesignElement } from '../types';
import { dmText, rawEncode } from './datamatrix';

// PDF417 (^B7) and Aztec (^BO): size on the canvas and the symbol to draw. The width of a PDF417 is
// fixed by its columns; the rows of it and the size of an Aztec depend on the data, so they come from
// the bwip-js encoder (the one the Data Matrix uses). Checked against Labelary: the width of the
// PDF417 is always the same, its rows are the same in most texts and one apart in some (and with
// accents, which Labelary counts as two bytes); an Aztec with the default error control or up to
// 50% has the same size in most texts and one step apart in some; above 50% the editor can be
// much larger (90% of '1234567890': 37 modules here, 23 there).
// Limits mirror backend/src/zpl/twoDCodes.ts.

export const PDF417_MIN_COLUMNS = 1;
export const PDF417_MAX_COLUMNS = 30;
export const PDF417_DEFAULT_COLUMNS = 3;
export const PDF417_MIN_ROWS = 3;
export const PDF417_MAX_ROWS = 90;
export const PDF417_MAX_SECURITY = 8;
export const PDF417_MIN_ROW_HEIGHT = 1;
export const PDF417_MAX_ROW_HEIGHT = 99;
export const PDF417_DEFAULT_ROW_HEIGHT = 10;
export const PDF417_MIN_MODULE = 1;
export const PDF417_MAX_MODULE = 10;
export const PDF417_DEFAULT_MODULE = 2;
export const AZTEC_MIN_MAGNIFICATION = 1;
export const AZTEC_MAX_MAGNIFICATION = 10;
export const AZTEC_DEFAULT_MAGNIFICATION = 4;
export const AZTEC_MAX_ECC = 99;

// Rows / modules assumed while the encoder loads or when the data does not fit
const FALLBACK_ROWS = 10;
const FALLBACK_AZTEC_MODULES = 15;

type Samples = Record<string, string> | null | undefined;

const clamp = (n: number | undefined, min: number, max: number, fallback: number): number =>
  n === undefined || !Number.isFinite(n) ? fallback : Math.max(min, Math.min(max, Math.round(n)));

export const pdfModuleWidth = (el: DesignElement): number => clamp(el.moduleWidth, PDF417_MIN_MODULE, PDF417_MAX_MODULE, PDF417_DEFAULT_MODULE);
export const pdfColumns = (el: DesignElement): number => clamp(el.pdfColumns, PDF417_MIN_COLUMNS, PDF417_MAX_COLUMNS, PDF417_DEFAULT_COLUMNS);
export const pdfRowHeight = (el: DesignElement): number => clamp(el.pdfRowHeight, PDF417_MIN_ROW_HEIGHT, PDF417_MAX_ROW_HEIGHT, PDF417_DEFAULT_ROW_HEIGHT);
export const pdfSecurity = (el: DesignElement): number => clamp(el.pdfSecurity, 0, PDF417_MAX_SECURITY, 0);
export const pdfModules = (columns: number): number => 69 + 17 * columns;
export const aztecMagnification = (el: DesignElement): number =>
  clamp(el.aztecMagnification, AZTEC_MIN_MAGNIFICATION, AZTEC_MAX_MAGNIFICATION, AZTEC_DEFAULT_MAGNIFICATION);

// ---- PDF417 -------------------------------------------------------------------------------------

export interface PdfSymbol {
  modules: number;
  rows: number;
  /** modules x rows, 1 = dark */
  pixs: number[];
}

const pdfCache = new Map<string, PdfSymbol | 'nofit'>();

/** The symbol for some data; 'nofit' when it does not fit the columns, rows and security level; null while the encoder loads. */
export function pdfSymbol(text: string, columns: number, security: number, rows?: number): PdfSymbol | 'nofit' | null {
  const key = `${columns}|${security}|${rows ?? 0}|${text}`;
  const hit = pdfCache.get(key);
  if (hit) return hit;
  let symbol: PdfSymbol | 'nofit';
  try {
    const r = rawEncode({ bcid: 'pdf417', text, columns, eclevel: security, ...(rows ? { rows } : {}) });
    if (r === null) return null;
    // bwip-js repeats every row 3 times: keep one of each
    const total = r.pixy / 3;
    const pixs: number[] = [];
    for (let row = 0; row < total; row++) pixs.push(...r.pixs.slice(row * 3 * r.pixx, row * 3 * r.pixx + r.pixx));
    symbol = r.pixx > 0 && total > 0 ? { modules: r.pixx, rows: total, pixs } : 'nofit';
  } catch {
    symbol = 'nofit';
  }
  if (pdfCache.size > 200) pdfCache.clear();
  pdfCache.set(key, symbol);
  return symbol;
}

export interface PdfPrinted {
  /** Printed size in dots */
  width: number;
  height: number;
  rows: number;
  /** A {{variable}} without a sample value: the length of the data is a guess */
  estimated: boolean;
  fits: boolean;
  symbol: PdfSymbol | null;
}

/** What the PDF417 prints as; null until the encoder is loaded. */
export function pdfPrinted(el: DesignElement, samples?: Samples): PdfPrinted | null {
  const { text, estimated } = dmText(el, samples);
  const columns = pdfColumns(el);
  const symbol = pdfSymbol(text, columns, pdfSecurity(el), el.pdfRows);
  if (symbol === null) return null;
  const w = pdfModuleWidth(el);
  const h = pdfRowHeight(el);
  const width = pdfModules(columns) * w;
  if (symbol === 'nofit') {
    const rows = el.pdfRows ?? FALLBACK_ROWS;
    return { width, height: rows * h, rows, estimated, fits: false, symbol: null };
  }
  return { width, height: symbol.rows * h, rows: symbol.rows, estimated, fits: true, symbol };
}

/** Box on the canvas: the printed symbol, or a guess while the encoder loads. */
export function pdfBox(el: DesignElement, samples?: Samples): { width: number; height: number } {
  const printed = pdfPrinted(el, samples);
  if (printed) return { width: printed.width, height: printed.height };
  return { width: pdfModules(pdfColumns(el)) * pdfModuleWidth(el), height: (el.pdfRows ?? FALLBACK_ROWS) * pdfRowHeight(el) };
}

/** Applies a change to the PDF417 and sets the box to what it will print. */
export function pdfPatch(el: DesignElement, over: Partial<DesignElement>, samples?: Samples): Partial<DesignElement> {
  const box = pdfBox({ ...el, ...over }, samples);
  return { ...over, width: box.width, height: box.height };
}

/** Resizing a PDF417 changes the module width and the row height, in whole steps. */
export function resizePdfPatch(el: DesignElement, width: number, height: number, samples?: Samples): Partial<DesignElement> {
  const printed = pdfPrinted(el, samples);
  const rows = printed?.rows ?? el.pdfRows ?? FALLBACK_ROWS;
  return pdfPatch(el, {
    moduleWidth: clamp(width / pdfModules(pdfColumns(el)), PDF417_MIN_MODULE, PDF417_MAX_MODULE, PDF417_DEFAULT_MODULE),
    pdfRowHeight: clamp(height / rows, PDF417_MIN_ROW_HEIGHT, PDF417_MAX_ROW_HEIGHT, PDF417_DEFAULT_ROW_HEIGHT),
  }, samples);
}

// ---- Aztec --------------------------------------------------------------------------------------

export interface AztecSymbol {
  modules: number;
  pixs: number[];
}

const aztecCache = new Map<string, AztecSymbol | 'nofit'>();

export function aztecSymbol(text: string, ecc: number): AztecSymbol | 'nofit' | null {
  const key = `${ecc}|${text}`;
  const hit = aztecCache.get(key);
  if (hit) return hit;
  let symbol: AztecSymbol | 'nofit' = 'nofit';
  // The printer uses the compact form (up to 4 layers) when the data fits it, and the full one otherwise
  for (const format of ['compact', 'full']) {
    try {
      const r = rawEncode({ bcid: 'azteccode', text, format, eclevel: ecc > 0 ? ecc : 23, ecaddchars: 3 });
      if (r === null) return null;
      if (r.pixx > 0) { symbol = { modules: r.pixx, pixs: r.pixs }; break; }
    } catch {
      // does not fit this form: try the next
    }
  }
  if (aztecCache.size > 200) aztecCache.clear();
  aztecCache.set(key, symbol);
  return symbol;
}

export interface AztecPrinted {
  modules: number;
  magnification: number;
  /** Side of the printed symbol in dots */
  size: number;
  estimated: boolean;
  fits: boolean;
  symbol: AztecSymbol | null;
}

export function aztecPrinted(el: DesignElement, samples?: Samples): AztecPrinted | null {
  const { text, estimated } = dmText(el, samples);
  const symbol = aztecSymbol(text, clamp(el.aztecEcc, 0, AZTEC_MAX_ECC, 0));
  if (symbol === null) return null;
  const magnification = aztecMagnification(el);
  if (symbol === 'nofit') {
    return { modules: FALLBACK_AZTEC_MODULES, magnification, size: FALLBACK_AZTEC_MODULES * magnification, estimated, fits: false, symbol: null };
  }
  return { modules: symbol.modules, magnification, size: symbol.modules * magnification, estimated, fits: true, symbol };
}

export function aztecBoxSide(el: DesignElement, samples?: Samples): number {
  return aztecPrinted(el, samples)?.size ?? FALLBACK_AZTEC_MODULES * aztecMagnification(el);
}

export function aztecPatch(el: DesignElement, over: Partial<DesignElement>, samples?: Samples): Partial<DesignElement> {
  const side = aztecBoxSide({ ...el, ...over }, samples);
  return { ...over, width: side, height: side };
}

/** Resizing an Aztec changes the magnification, in whole steps. */
export function resizeAztecPatch(el: DesignElement, width: number, height: number, samples?: Samples): Partial<DesignElement> {
  const modules = aztecPrinted(el, samples)?.modules ?? FALLBACK_AZTEC_MODULES;
  return aztecPatch(el, {
    aztecMagnification: clamp(Math.max(width, height) / modules, AZTEC_MIN_MAGNIFICATION, AZTEC_MAX_MAGNIFICATION, AZTEC_DEFAULT_MAGNIFICATION),
  }, samples);
}
