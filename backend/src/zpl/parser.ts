import { Element, FieldBlock, Orientation, ParseResult } from './types';
import { i2of5DigitCount, i2of5Modules } from './i2of5';
import { Symbology, isValidLinearValue, linearModules } from './linearCodes';
import { Code128Set, code128Modules, splitCode128Start } from './code128';
import { compactGraphicData, decodeGraphicRows } from './graphic';
import { decodeHexUtf8 } from './hexText';
import {
  AZTEC_MAX_ECC, AZTEC_MAX_MAGNIFICATION, AZTEC_MIN_MAGNIFICATION, AZTEC_PARSED_MODULES, PDF417_MAX_COLUMNS, PDF417_MAX_MODULE,
  PDF417_MAX_ROW_HEIGHT, PDF417_MAX_ROWS, PDF417_MAX_SECURITY, PDF417_MIN_COLUMNS, PDF417_MIN_ROW_HEIGHT, PDF417_MIN_ROWS,
  PDF417_PARSED_ROWS, pdf417Modules,
} from './twoDCodes';
import {
  DATAMATRIX_MAX_MODULE, DATAMATRIX_MIN_MODULE, DATAMATRIX_PARSED_MODULES, DATAMATRIX_SIZES,
} from './datamatrix';

// A field whose entire data is {{name}} is a dynamic placeholder.
const DYNAMIC_RE = /^\{\{([A-Za-z0-9_]+)\}\}$/;

// QR field data prefix the editor can represent: error correction level +
// automatic input mode, e.g. "MA,https://...". Other prefixes (manual mode,
// e.g. "MM,A...") are kept verbatim as raw ZPL.
const QR_PREFIX_RE = /^([HQML])A,/;

// Commands that belong to a field (from its first command up to ^FS).
// Barcode commands (^B0..^BZ except ^BY) are field commands as well.
const FIELD_COMMANDS = new Set(['FO', 'FT', 'A', 'FD', 'FB', 'FH', 'FR', 'FN', 'FP', 'SN', 'SF', 'GB', 'GC', 'GD', 'GE', 'GF', 'TB', 'FV']);

// Field commands the canvas can represent (plus ^B2, see isEditableFieldCommand).
// A field using any other command (e.g. ^FH, ^B3) is kept verbatim as a 'raw'
// element so that regenerating ZPL from the canvas never drops it.
const EDITABLE_FIELD_COMMANDS = new Set(['FO', 'FT', 'A', 'FB', 'FD', 'FR', 'BY', 'BC', 'BE', 'BU', 'BQ', 'BX', 'BO', 'GB', 'GC', 'GD', 'GE', 'GF', 'FS']);

// The tokenizer reads ^B2 as cmd "B" with tail "2..." (command names are letters only)
const isInterleaved2of5 = (cmd: string, tail: string): boolean => cmd === 'B' && tail.startsWith('2');

const isCode39 = (cmd: string, tail: string): boolean => cmd === 'B' && tail.startsWith('3');

const isPdf417 = (cmd: string, tail: string): boolean => cmd === 'B' && tail.startsWith('7');

const isEditableFieldCommand = (cmd: string, tail: string): boolean =>
  EDITABLE_FIELD_COMMANDS.has(cmd) || isInterleaved2of5(cmd, tail) || isCode39(cmd, tail) || isPdf417(cmd, tail);

// Text as ZebraDesigner writes it: ^FH\ (escape character \) and ^CI28 (UTF-8) before ^FD, and
// ^CI27 right after ^FS. It is read as editable text ONLY in exactly that shape (see case 'FS');
// ^FH with any other escape character, ^FH alone, or ^CI in another place keep the field raw.
const isHexWrapperCommand = (cmd: string, tail: string, sawFh: boolean): boolean =>
  (cmd === 'FH' && tail === '\\') || (cmd === 'CI' && tail === '28' && sawFh);

const ORIENTATIONS = new Set(['N', 'R', 'I', 'B']);

const isFieldCommand = (cmd: string): boolean =>
  FIELD_COMMANDS.has(cmd) || (cmd.startsWith('B') && cmd !== 'BY');

let counter = 0;
function nextId(): string {
  counter += 1;
  return `parsed-${counter}`;
}

// Split ZPL into command tokens. Each token starts with ^ or ~ and runs
// until the next ^ / ~ or end-of-string.
function tokenize(zpl: string): string[] {
  const tokens: string[] = [];
  const raw = zpl.replace(/\r\n|\r/g, '\n');
  // Split on ^ or ~ keeping the delimiter
  const parts = raw.split(/(?=\^|~)/);
  for (const p of parts) {
    const t = p.trim();
    if (t.startsWith('^') || t.startsWith('~')) tokens.push(t);
  }
  return tokens;
}

// Parse a comma-separated parameter list from the tail of a command token.
// e.g. "BCN,100,Y,N,N" → ["N","100","Y","N","N"]
function params(tail: string): string[] {
  return tail.split(',');
}

// Determine whether a ^GB is a line, rect, or solid-filled rect, from its
// printed size (width and height are at least the thickness). Priority order:
//   1. w==t AND h==t         → filled solid rect (e.g. ^GB100,100,100)
//   2. w==t OR  h==t         → line (one thin dimension, e.g. ^GB700,3,3)
//   3. t >= min(w, h)        → filled rect (nearly solid)
//   4. otherwise             → rect (border)
function gbType(w: number, h: number, t: number): 'rect' | 'line' {
  if (w === t && h === t) return 'rect';
  if (w === t || h === t) return 'line';
  if (t >= Math.min(w, h)) return 'rect';
  return 'rect';
}

const isYes = (v: string | undefined): boolean => (v ?? '').trim().toUpperCase() === 'Y';

// ^BY bar width: the printer rounds a decimal width (^BY2.5) to the nearest dot
const barWidth = (v: string | undefined, fallback: number): number => {
  const w = Math.round(parseFloat(v ?? ''));
  return w > 0 ? Math.min(10, w) : fallback;
};

// ^GF format, total bytes, total bytes again, bytes per row, data (which may contain commas)
const GRAPHIC_RE = /^([ABC]),(\d+),(\d+),(\d+),([\s\S]*)$/;

export function parseZpl(zpl: string): ParseResult {
  counter = 0;

  let labelWidth = 0;
  let labelHeight = 0;
  const elements: Element[] = [];
  const unknownCommands: string[] = [];

  // Stateful defaults that persist across fields (reset per label)
  let defaultFontName = '0';
  let defaultFontHeight = 30;
  let defaultFontWidth = 0;   // 0 = proportional

  // ^BY defaults for barcodes
  let byModuleWidth = 2;
  let byRatio = 3;
  let byHeight = 10;

  // Field-level state — reset after every ^FS
  let fieldX = 0;
  let fieldY = 0;
  let fieldOrigin: 'FO' | 'FT' = 'FO';
  let fieldBlock: (FieldBlock & { width: number }) | null = null;
  let fieldReversed = false;
  let fieldFontName = '';
  let fieldFontHeight = 0;
  let fieldFontWidth = 0;
  let fieldData = '';
  let fieldSawFd = false;
  let fieldHex = false;    // ^FH\ before the data
  let fieldCi28 = false;   // ^CI28 after ^FH\ and before the data
  let fieldHasFont = false;
  let fieldTextOrientation: Orientation = 'N';
  // ^GFA graphic read in this field
  let pendingGraphic: { bytesPerRow: number; rows: number; data: string } | null = null;
  // Pending barcode command (set between ^FO and ^FD)
  type PendingBarcode = { kind: 'bc128'; orientation: Orientation; height: number; printLine: boolean; moduleWidth: number; codeAuto: boolean } |
                        { kind: 'bqr';   orientation: string; model: number; mag: number } |
                        { kind: 'bx';    moduleSize: number; size: number | null } |
                        { kind: 'i2of5'; orientation: Orientation; height: number; printLine: boolean;
                          lineAbove: boolean; checkDigit: boolean; moduleWidth: number; ratio: number } |
                        { kind: 'pdf417'; moduleWidth: number; rowHeight: number; security: number; columns: number; rows: number | null } |
                        { kind: 'aztec'; magnification: number; ecc: number } |
                        { kind: 'lin'; symbology: Symbology; orientation: Orientation; height: number; printLine: boolean;
                          lineAbove: boolean; checkDigit: boolean; moduleWidth: number; ratio: number };
  let pendingBarcode: PendingBarcode | null = null;

  // Tokens of the field being read and whether the canvas can represent it
  let fieldTokens: string[] = [];
  let fieldEditable = true;

  function resetField() {
    fieldOrigin = 'FO';
    fieldBlock = null;
    fieldReversed = false;
    fieldFontName = '';
    fieldFontHeight = 0;
    fieldFontWidth = 0;
    fieldData = '';
    fieldSawFd = false;
    fieldHex = false;
    fieldCi28 = false;
    fieldHasFont = false;
    fieldTextOrientation = 'N';
    pendingGraphic = null;
    pendingBarcode = null;
    fieldTokens = [];
    fieldEditable = true;
  }

  function pushRaw(value: string) {
    elements.push({ id: nextId(), type: 'raw', x: 0, y: 0, width: 0, height: 0, value });
  }

  // A field left open (no ^FS before ^XZ / end of input) is kept verbatim
  function flushOpenField() {
    if (fieldTokens.length > 0) pushRaw(fieldTokens.join(''));
    resetField();
  }

  const tokens = tokenize(zpl);

  for (let ti = 0; ti < tokens.length; ti++) {
    const token = tokens[ti];
    // Extract command name (letters after ^) and the rest
    // ZPL commands are 1–2 uppercase letters; stop there so data (e.g. "Hello", "N,100") stays in tail
    const cmdMatch = token.match(/^\^([A-Z]{1,2})([\s\S]*)/);

    // ~ commands (e.g. ~SD15, ~JSN) and anything unrecognisable are kept verbatim
    if (!cmdMatch) {
      unknownCommands.push(token);
      if (fieldTokens.length > 0) {
        fieldTokens.push(token);
        fieldEditable = false;
      } else {
        pushRaw(token);
      }
      continue;
    }

    let cmd = cmdMatch[1];
    let tail = cmdMatch[2].replace(/^\s*,?/, '');  // strip leading comma/space

    // ^A is special: the font letter is the FIRST character of the parameter, not part of
    // the command name. The tokenizer grabs 2 letters, so ^ABN,34,34 becomes cmd="AB"
    // tail="N,34,34" instead of cmd="A" tail="BN,34,34". Re-normalise here.
    if (cmd.length === 2 && cmd[0] === 'A' && /[0-9A-Z]/.test(cmd[1])) {
      tail = cmd[1] + tail;
      cmd = 'A';
    }

    // ── Comment — preserved as a comment element wherever it appears ──────
    if (cmd === 'FX') {
      elements.push({
        id: nextId(),
        type: 'comment',
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        value: tail,
      });
      continue;
    }

    // ── Label start / end ───────────────────────────────────────────────────
    if (cmd === 'XA' || cmd === 'XZ') {
      flushOpenField();
      continue;
    }

    // ── Field commands ──────────────────────────────────────────────────────
    if (fieldTokens.length > 0 || isFieldCommand(cmd)) {
      fieldTokens.push(token);
      if (!isEditableFieldCommand(cmd, tail) && !isHexWrapperCommand(cmd, tail, fieldHex)) {
        fieldEditable = false;
        unknownCommands.push(token);
      }

      switch (cmd) {
        // Field origin (^FO x, y, alignment)
        case 'FO': {
          const p = params(tail);
          fieldX = parseInt(p[0], 10) || 0;
          fieldY = parseInt(p[1], 10) || 0;
          if ((p[2] ?? '').trim() !== '') fieldEditable = false;  // justification parameter
          break;
        }

        // Field typeset (^FT x, y): x/y is the text baseline, not its top-left
        case 'FT': {
          const p = params(tail);
          if ((p[0] ?? '').trim() === '' || (p[1] ?? '').trim() === '' || (p[2] ?? '').trim() !== '') {
            fieldEditable = false;  // relative to the previous field, or with justification
          }
          fieldX = parseInt(p[0], 10) || 0;
          fieldY = parseInt(p[1], 10) || 0;
          fieldOrigin = 'FT';
          break;
        }

        // Field block (^FB width, maxLines, lineSpacing, justify, hangingIndent)
        case 'FB': {
          const p = params(tail);
          const justify = (p[3] ?? '').trim().toUpperCase() || 'L';
          if (!['L', 'C', 'R', 'J'].includes(justify)) fieldEditable = false;
          fieldBlock = {
            width: parseInt(p[0], 10) || 0,
            maxLines: parseInt(p[1], 10) || 1,
            lineSpacing: parseInt(p[2], 10) || 0,
            justify: justify as FieldBlock['justify'],
            hangingIndent: parseInt(p[4], 10) || 0,
          };
          if (fieldBlock.width <= 0) fieldEditable = false;
          break;
        }

        // Barcodes reported as cmd "B" (^B1..^B9). Only Interleaved 2 of 5 is drawable:
        // ^B2 orientation, height, printLine, lineAbove, checkDigit
        case 'B': {
          // Code 39 (^B3 orientation, Mod 43 check digit, height, line, line above)
          if (isCode39(cmd, tail)) {
            const p = params(tail.slice(1));
            const orientation = ((p[0] ?? '').trim().toUpperCase() || 'N') as Orientation;
            if (!ORIENTATIONS.has(orientation)) fieldEditable = false;
            const height = (p[2] ?? '').trim() !== '' ? parseInt(p[2], 10) : byHeight;
            pendingBarcode = {
              kind: 'lin',
              symbology: 'code39',
              orientation,
              height: height || byHeight,
              printLine: (p[3] ?? 'Y').trim().toUpperCase() !== 'N',
              lineAbove: isYes(p[4]),
              checkDigit: isYes(p[1]),
              moduleWidth: byModuleWidth,
              ratio: byRatio,
            };
            break;
          }
          // PDF417 (^B7 orientation, row height, security level, columns, rows, truncate). Only what the generator
          // writes is editable: unturned, every value given except the rows, untruncated. Without the columns
          // the printer picks them and prints a width the editor cannot know, so that stays raw.
          if (isPdf417(cmd, tail)) {
            const p = params(tail.slice(1)).map(v => v.trim());
            const num = (v: string | undefined): number => (v !== undefined && /^\d+$/.test(v) ? Number(v) : NaN);
            const rowHeight = num(p[1]);
            const security = (p[2] ?? '') === '' ? 0 : num(p[2]);
            const columns = num(p[3]);
            const rows = (p[4] ?? '') === '' ? null : num(p[4]);
            const ok = ((p[0] ?? '').toUpperCase() || 'N') === 'N'
              && rowHeight >= PDF417_MIN_ROW_HEIGHT && rowHeight <= PDF417_MAX_ROW_HEIGHT
              && security >= 0 && security <= PDF417_MAX_SECURITY
              && columns >= PDF417_MIN_COLUMNS && columns <= PDF417_MAX_COLUMNS
              && (rows === null || (rows >= PDF417_MIN_ROWS && rows <= PDF417_MAX_ROWS))
              && ((p[5] ?? '') === '' || p[5].toUpperCase() === 'N')
              && p.length <= 6;
            if (!ok) fieldEditable = false;
            pendingBarcode = {
              kind: 'pdf417', moduleWidth: byModuleWidth, rowHeight: ok ? rowHeight : 10, security: ok ? security : 0,
              columns: ok ? columns : 3, rows: ok ? rows : null,
            };
            break;
          }
          if (!isInterleaved2of5(cmd, tail)) break;
          const p = params(tail.slice(1));
          const orientation = ((p[0] ?? '').trim().toUpperCase() || 'N') as Orientation;
          if (!ORIENTATIONS.has(orientation)) fieldEditable = false;
          const height = (p[1] ?? '').trim() !== '' ? parseInt(p[1], 10) : byHeight;
          pendingBarcode = {
            kind: 'i2of5',
            orientation,
            height: height || byHeight,
            printLine: (p[2] ?? 'Y').trim().toUpperCase() !== 'N',
            lineAbove: isYes(p[3]),
            checkDigit: isYes(p[4]),
            moduleWidth: byModuleWidth,
            ratio: byRatio,
          };
          break;
        }

        // Field reverse print
        case 'FR':
          fieldReversed = true;
          break;

        // Field font (^A fontName+orientation, height, width)
        case 'A': {
          const p = params(tail);
          const fontRaw = p[0] ?? '';
          fieldTextOrientation = (/[NRIB]$/.test(fontRaw) && fontRaw.length > 1 ? fontRaw.slice(-1) : 'N') as Orientation;
          // Strip trailing orientation letter (N/R/I/B) if present
          const fontName = fontRaw.length > 1 ? fontRaw.replace(/[NRIB]$/, '') : (fontRaw || defaultFontName);
          fieldFontName = fontName;
          fieldFontHeight = parseInt(p[1], 10) || defaultFontHeight;
          fieldFontWidth = parseInt(p[2], 10) || defaultFontWidth;
          fieldHasFont = true;
          break;
        }

        // Barcode defaults inside the field (^BY moduleWidth, widthRatio, height)
        case 'BY': {
          const p = params(tail);
          byModuleWidth = barWidth(p[0], byModuleWidth);
          byRatio = parseFloat(p[1]) || byRatio;
          if (p[2] !== undefined && p[2] !== '') byHeight = parseInt(p[2], 10) || byHeight;
          break;
        }

        // Code 128 barcode (^BC orientation, height, line, lineAbove, checkDigit, mode)
        case 'BC': {
          const p = params(tail);
          const orientation = ((p[0] ?? '').trim().toUpperCase() || 'N') as Orientation;
          // height defaults to ^BY height if omitted
          const height = (p[1] !== undefined && p[1].trim() !== '') ? parseInt(p[1], 10) || byHeight : byHeight;
          const printLine = (p[2] ?? 'Y').trim().toUpperCase() !== 'N';
          const mode = (p[5] ?? '').trim().toUpperCase();
          // The generator emits ^BC{orientation},h,Y|N,N,N[,A] — anything else stays raw
          if (!ORIENTATIONS.has(orientation) || isYes(p[3]) || isYes(p[4]) || (mode !== '' && mode !== 'N' && mode !== 'A')) {
            fieldEditable = false;
          }
          pendingBarcode = { kind: 'bc128', orientation, height, printLine, moduleWidth: byModuleWidth, codeAuto: mode === 'A' };
          break;
        }

        // EAN-13 (^BE orientation, height, line, line above) and UPC-A (^BU the same, then print the check digit)
        case 'BE':
        case 'BU': {
          const p = params(tail);
          const orientation = ((p[0] ?? '').trim().toUpperCase() || 'N') as Orientation;
          const height = (p[1] ?? '').trim() !== '' ? parseInt(p[1], 10) || byHeight : byHeight;
          // The generator always prints the UPC-A check digit: ^BU with it turned off stays raw
          if (!ORIENTATIONS.has(orientation) || (cmd === 'BU' && (p[4] ?? 'Y').trim().toUpperCase() === 'N')) fieldEditable = false;
          pendingBarcode = {
            kind: 'lin',
            symbology: cmd === 'BU' ? 'upca' : 'ean13',
            orientation,
            height,
            printLine: (p[2] ?? 'Y').trim().toUpperCase() !== 'N',
            lineAbove: isYes(p[3]),
            checkDigit: false,
            moduleWidth: byModuleWidth,
            ratio: byRatio,
          };
          break;
        }

        // Aztec (^BO orientation, magnification, extended channel, error control, menu symbol, symbols, id).
        // Only what the generator writes is editable: unturned, no extended channel, no menu symbol, one
        // symbol, an error control of 0 (the default) or 1 to 99 percent.
        case 'BO': {
          const p = params(tail).map(v => v.trim());
          const mag = (p[1] ?? '') === '' ? 1 : (/^\d+$/.test(p[1]) ? Number(p[1]) : NaN);
          const ecc = (p[3] ?? '') === '' ? 0 : (/^\d+$/.test(p[3]) ? Number(p[3]) : NaN);
          const ok = ((p[0] ?? '').toUpperCase() || 'N') === 'N'
            && mag >= AZTEC_MIN_MAGNIFICATION && mag <= AZTEC_MAX_MAGNIFICATION
            && ((p[2] ?? '') === '' || p[2].toUpperCase() === 'N')
            && ecc >= 0 && ecc <= AZTEC_MAX_ECC
            && ((p[4] ?? '') === '' || p[4].toUpperCase() === 'N')
            && ((p[5] ?? '') === '' || p[5] === '1')
            && (p[6] ?? '') === ''
            && p.length <= 7;
          if (!ok) fieldEditable = false;
          pendingBarcode = { kind: 'aztec', magnification: ok ? mag : 1, ecc: ok ? ecc : 0 };
          break;
        }

        // QR code (^BQ orientation, model, magnification, ...)
        case 'BQ': {
          const p = params(tail);
          const orientation = (p[0] ?? '').trim() || 'N';
          const model = parseInt(p[1], 10) || 2;
          const mag = parseInt(p[2], 10) || 2;
          if (model !== 2) fieldEditable = false;
          pendingBarcode = { kind: 'bqr', orientation, model, mag };
          break;
        }

        // Data Matrix (^BX orientation, module size, quality, columns, rows, format, escape, aspect).
        // Only what the generator writes is editable: unturned, ECC 200 (quality 200), a module size,
        // and either no symbol size or a square one. Anything else (other quality, format, escape
        // character, rectangular, turned) stays raw.
        case 'BX': {
          const p = params(tail).map(v => v.trim());
          const orientation = (p[0] ?? '').toUpperCase() || 'N';
          const moduleSize = (p[1] ?? '') !== '' ? Number(p[1]) : NaN;
          const sized = (p[3] ?? '') !== '' || (p[4] ?? '') !== '';
          const side = Number(p[3]);
          const ok = orientation === 'N'
            && Number.isInteger(moduleSize) && moduleSize >= DATAMATRIX_MIN_MODULE && moduleSize <= DATAMATRIX_MAX_MODULE
            && (p[2] ?? '') === '200'
            && (!sized || (p[3] === p[4] && DATAMATRIX_SIZES.includes(side)))
            && ((p[5] ?? '') === '' || p[5] === '6')
            && ((p[6] ?? '') === '' || p[6] === '_')
            && ((p[7] ?? '') === '' || p[7] === '1')
            && p.length <= 8;
          if (!ok) fieldEditable = false;
          pendingBarcode = { kind: 'bx', moduleSize: ok ? moduleSize : 1, size: ok && sized ? side : null };
          break;
        }

        // ^FH\ : \HH escapes in the data. Only meaningful before ^FD (checked again at ^FS).
        case 'FH':
          fieldHex = tail === '\\';
          if (fieldSawFd) fieldEditable = false;
          break;

        // ^CI28 inside a field is only read right after ^FH\ and before ^FD
        case 'CI':
          fieldCi28 = fieldHex && tail === '28' && !fieldSawFd;
          if (!fieldCi28) fieldEditable = false;
          break;

        // Field data (^FD data)
        case 'FD':
          fieldData = tail;
          fieldSawFd = true;
          break;

        // Graphic box (^GB width, height, thickness, color, rounding)
        case 'GB': {
          // Boxes are only drawable with ^FO and no ^FB
          if (fieldOrigin === 'FT' || fieldBlock) fieldEditable = false;
          if (!fieldEditable) break;  // emitted as raw at ^FS
          const p = params(tail);
          // The printer makes width and height at least the thickness:
          // ^GB180,0,50 prints a bar 180 x 50
          const t = parseInt(p[2], 10) || 1;
          const w = Math.max(parseInt(p[0], 10) || 0, t);
          const h = Math.max(parseInt(p[1], 10) || 0, t);
          const color = (p[3] ?? '').trim().toUpperCase();
          const rounding = Math.min(8, Math.max(0, parseInt(p[4], 10) || 0));
          const type = gbType(w, h, t);
          const isFilled = type === 'rect' && t >= Math.min(w, h);
          elements.push({
            id: nextId(),
            type,
            x: fieldX,
            y: fieldY,
            width: w,
            height: h,
            ...(isFilled ? { filled: true } : { thickness: t }),
            ...(color === 'W' ? { color: 'W' as const } : {}),
            ...(rounding > 0 ? { rounding } : {}),
            ...(fieldReversed ? { reversed: true } : {}),
          });
          // The box is complete; its trailing ^FS is a no-op
          resetField();
          break;
        }

        // Circle (^GC diameter, thickness, color) and ellipse (^GE width, height, thickness, color).
        // The size is the outer edge; a thickness of half the shorter side or more is a solid shape.
        case 'GC':
        case 'GE': {
          if (fieldOrigin === 'FT' || fieldBlock) fieldEditable = false;
          if (!fieldEditable) break;  // emitted as raw at ^FS
          const p = params(tail);
          const round = cmd === 'GC';
          const w = Math.min(4095, Math.max(3, parseInt(p[0], 10) || 3));
          const h = round ? w : Math.min(4095, Math.max(3, parseInt(p[1], 10) || 3));
          const t = Math.max(1, parseInt(p[round ? 1 : 2], 10) || 1);
          const color = (p[round ? 2 : 3] ?? '').trim().toUpperCase();
          const isFilled = t * 2 >= Math.min(w, h);
          elements.push({
            id: nextId(),
            type: 'ellipse',
            x: fieldX,
            y: fieldY,
            width: w,
            height: h,
            ...(isFilled ? { filled: true } : { thickness: t }),
            ...(color === 'W' ? { color: 'W' as const } : {}),
            ...(fieldReversed ? { reversed: true } : {}),
          });
          resetField();
          break;
        }

        // Diagonal line (^GD width, height, thickness, color, orientation). The printer adds the thickness to
        // the width, so the element is that much wider than the parameter.
        case 'GD': {
          if (fieldOrigin === 'FT' || fieldBlock) fieldEditable = false;
          if (!fieldEditable) break;  // emitted as raw at ^FS
          const p = params(tail);
          const t = Math.max(1, parseInt(p[2], 10) || 1);
          const w = Math.min(4095, Math.max(3, parseInt(p[0], 10) || 3));
          const h = Math.min(4095, Math.max(3, parseInt(p[1], 10) || 3));
          const color = (p[3] ?? '').trim().toUpperCase();
          const lean = (p[4] ?? '').trim().toUpperCase();
          elements.push({
            id: nextId(),
            type: 'diagonal',
            x: fieldX,
            y: fieldY,
            width: w + t,
            height: h,
            thickness: t,
            ...(lean === 'R' ? { diagonal: 'R' as const } : {}),
            ...(color === 'W' ? { color: 'W' as const } : {}),
            ...(fieldReversed ? { reversed: true } : {}),
          });
          resetField();
          break;
        }

        // Graphic field (^GF format, total bytes, total bytes, bytes per row, data).
        // Only ASCII hex placed with ^FO is drawable, and its rows must match its size.
        case 'GF': {
          const m = tail.match(GRAPHIC_RE);
          const bytesPerRow = m ? parseInt(m[4], 10) : 0;
          const rows = m && m[1] === 'A' && bytesPerRow > 0 ? decodeGraphicRows(m[5], bytesPerRow) : null;
          if (!m || !rows || parseInt(m[2], 10) !== bytesPerRow * rows.length || fieldOrigin === 'FT' || fieldBlock) {
            fieldEditable = false;
            break;
          }
          pendingGraphic = { bytesPerRow, rows: rows.length, data: compactGraphicData(m[5]) };
          break;
        }

        // Field separator — emit the pending text or barcode element
        case 'FS': {
          // Text under ^FH\^CI28 ... ^FS^CI27 is editable only if it is exactly that: it starts
          // with its own ^FO/^FT, plain text (no barcode or graphic), non-empty, \HH escapes that
          // read as UTF-8, and the ^CI27 that ZebraDesigner writes right after the field.
          // Anything else stays raw as before.
          let hexText = false;
          if (fieldEditable && (fieldHex || fieldCi28)) {
            const decoded = decodeHexUtf8(fieldData);
            if (fieldHex && fieldCi28 && !pendingBarcode && !pendingGraphic && fieldData !== ''
                && /^\^F[OT]/.test(fieldTokens[0] ?? '')
                && decoded !== null && /^\^CI27$/i.test(tokens[ti + 1] ?? '')) {
              fieldData = decoded;
              hexText = true;
            } else {
              fieldEditable = false;
            }
          }

          // QR data must start with a prefix the canvas can represent
          let qrErrorCorrection: 'H' | 'Q' | 'M' | 'L' | undefined;
          if (fieldEditable && pendingBarcode?.kind === 'bqr') {
            const qrMatch = fieldData.match(QR_PREFIX_RE);
            if (qrMatch) {
              qrErrorCorrection = qrMatch[1] as 'H' | 'Q' | 'M' | 'L';
              fieldData = fieldData.slice(qrMatch[0].length);
            } else {
              fieldEditable = false;
            }
          }

          // Code 128 data may start with a start code (>: etc.); other invocation codes stay raw
          let code128Set: Code128Set | undefined;
          if (fieldEditable && pendingBarcode?.kind === 'bc128' && pendingBarcode.codeAuto) {
            // Mode A takes plain data: invocation codes belong to mode N
            if (fieldData.includes('>')) fieldEditable = false;
          } else if (fieldEditable && pendingBarcode?.kind === 'bc128') {
            const split = splitCode128Start(fieldData);
            if (split) {
              code128Set = split.codeSet;
              fieldData = split.value;
            } else {
              fieldEditable = false;
            }
          }

          // Code 39, EAN-13 and UPC-A only take the data the printer accepts for them
          if (fieldEditable && pendingBarcode?.kind === 'lin' && !isValidLinearValue(pendingBarcode.symbology, fieldData)) {
            fieldEditable = false;
          }

          // ^FT and ^FB are only drawable for text
          if (pendingBarcode && (fieldOrigin === 'FT' || fieldBlock)) fieldEditable = false;
          // Rotated text is only drawable with ^FO and without ^FB
          if (fieldTextOrientation !== 'N' && (fieldOrigin === 'FT' || fieldBlock)) fieldEditable = false;

          if (!fieldEditable) {
            pushRaw(fieldTokens.join(''));
            resetField();
            break;
          }

          const dynMatch = fieldData.match(DYNAMIC_RE);
          const dyn = dynMatch ? { dynamic: true, variableName: dynMatch[1] } : {};
          if (pendingGraphic) {
            // The box is the bitmap: 8 dots per byte of a row, one dot per row
            elements.push({
              id: nextId(),
              type: 'image',
              x: fieldX,
              y: fieldY,
              width: pendingGraphic.bytesPerRow * 8,
              height: pendingGraphic.rows,
              value: pendingGraphic.data,
              bytesPerRow: pendingGraphic.bytesPerRow,
              ...(fieldReversed ? { reversed: true } : {}),
            });
          } else if (pendingBarcode) {
            if (pendingBarcode.kind === 'i2of5') {
              const bc = pendingBarcode;
              // Canvas box: bars length x bar height, swapped when rotated 90/270 degrees
              const length = bc.moduleWidth * i2of5Modules(i2of5DigitCount(fieldData), bc.ratio, bc.checkDigit);
              const rotated = bc.orientation === 'R' || bc.orientation === 'B';
              elements.push({
                id: nextId(),
                type: 'barcodeI2of5',
                x: fieldX,
                y: fieldY,
                width: Math.round(rotated ? bc.height : length),
                height: Math.round(rotated ? length : bc.height),
                value: fieldData,
                ...(bc.orientation !== 'N' ? { orientation: bc.orientation } : {}),
                moduleWidth: bc.moduleWidth,
                ratio: bc.ratio,
                ...(bc.printLine ? {} : { printLine: false }),
                ...(bc.lineAbove ? { lineAbove: true } : {}),
                ...(bc.checkDigit ? { checkDigit: true } : {}),
                ...dyn,
                ...(fieldReversed ? { reversed: true } : {}),
              });
            } else if (pendingBarcode.kind === 'lin') {
              const bc = pendingBarcode;
              // Canvas box: bars length x bar height, swapped when rotated 90/270 degrees
              const length = bc.moduleWidth * linearModules(bc.symbology, fieldData, bc.ratio, bc.checkDigit);
              const rotated = bc.orientation === 'R' || bc.orientation === 'B';
              elements.push({
                id: nextId(),
                type: 'barcode1d',
                x: fieldX,
                y: fieldY,
                width: Math.round(rotated ? bc.height : length),
                height: Math.round(rotated ? length : bc.height),
                value: fieldData,
                symbology: bc.symbology,
                ...(bc.orientation !== 'N' ? { orientation: bc.orientation } : {}),
                moduleWidth: bc.moduleWidth,
                ...(bc.symbology === 'code39' ? { ratio: bc.ratio } : {}),
                ...(bc.printLine ? {} : { printLine: false }),
                ...(bc.lineAbove ? { lineAbove: true } : {}),
                ...(bc.checkDigit ? { checkDigit: true } : {}),
                ...dyn,
                ...(fieldReversed ? { reversed: true } : {}),
              });
            } else if (pendingBarcode.kind === 'pdf417') {
              const bc = pendingBarcode;
              // The rows depend on the data (the editor works them out); the width is fixed by the columns
              elements.push({
                id: nextId(),
                type: 'pdf417',
                x: fieldX,
                y: fieldY,
                width: bc.moduleWidth * pdf417Modules(bc.columns),
                height: (bc.rows ?? PDF417_PARSED_ROWS) * bc.rowHeight,
                value: fieldData,
                moduleWidth: bc.moduleWidth,
                pdfColumns: bc.columns,
                pdfRowHeight: bc.rowHeight,
                ...(bc.security !== 0 ? { pdfSecurity: bc.security } : {}),
                ...(bc.rows !== null ? { pdfRows: bc.rows } : {}),
                ...dyn,
                ...(fieldReversed ? { reversed: true } : {}),
              });
            } else if (pendingBarcode.kind === 'aztec') {
              const bc = pendingBarcode;
              const side = bc.magnification * AZTEC_PARSED_MODULES;
              elements.push({
                id: nextId(),
                type: 'aztec',
                x: fieldX,
                y: fieldY,
                width: side,
                height: side,
                value: fieldData,
                aztecMagnification: bc.magnification,
                ...(bc.ecc !== 0 ? { aztecEcc: bc.ecc } : {}),
                ...dyn,
                ...(fieldReversed ? { reversed: true } : {}),
              });
            } else if (pendingBarcode.kind === 'bc128') {
              const bc = pendingBarcode;
              elements.push({
                id: nextId(),
                type: 'barcode128',
                x: fieldX,
                y: fieldY,
                width: bc.moduleWidth * code128Modules(fieldData, code128Set, undefined, bc.codeAuto),
                height: bc.height,
                value: fieldData,
                ...(bc.orientation !== 'N' ? { orientation: bc.orientation } : {}),
                moduleWidth: bc.moduleWidth,
                ...(bc.printLine ? {} : { printLine: false }),
                ...(code128Set ? { codeSet: code128Set } : {}),
                ...(bc.codeAuto ? { codeAuto: true } : {}),
                ...dyn,
                ...(fieldReversed ? { reversed: true } : {}),
              });
            } else if (pendingBarcode.kind === 'bx') {
              // The side depends on the data (the editor works it out); the box starts as the stated
              // symbol size, or a typical one. The generator writes the module size, not the box.
              const side = pendingBarcode.moduleSize * (pendingBarcode.size ?? DATAMATRIX_PARSED_MODULES);
              elements.push({
                id: nextId(),
                type: 'datamatrix',
                x: fieldX,
                y: fieldY,
                width: side,
                height: side,
                value: fieldData,
                dmModuleSize: pendingBarcode.moduleSize,
                ...(pendingBarcode.size !== null ? { dmSize: pendingBarcode.size } : {}),
                ...dyn,
                ...(fieldReversed ? { reversed: true } : {}),
              });
            } else {
              // QR size: use same constant as generator (width / 33) so round-trip is stable
              const size = pendingBarcode.mag * 33;
              elements.push({
                id: nextId(),
                type: 'qrcode',
                x: fieldX,
                y: fieldY,
                width: size,
                height: size,
                value: fieldData,
                ...(qrErrorCorrection && qrErrorCorrection !== 'M' ? { qrErrorCorrection } : {}),
                ...dyn,
                ...(fieldReversed ? { reversed: true } : {}),
              });
            }
          } else if (fieldData !== '') {
            // Text element — use field font if set, else default font
            const fontName = fieldHasFont ? fieldFontName : defaultFontName;
            const fontSize = fieldHasFont ? fieldFontHeight : defaultFontHeight;
            const fontWidth = fieldHasFont ? fieldFontWidth : defaultFontWidth;
            const PROPORTIONAL_FONTS = new Set(['0', 'A', 'B', 'D', 'G', 'P']);
            const charWidth = PROPORTIONAL_FONTS.has(fontName) ? 0.75 : 0.65;
            const effectiveWidth = fontWidth > 0 ? fontWidth : fontSize;
            const block = fieldBlock;
            elements.push({
              id: nextId(),
              type: 'text',
              x: fieldX,
              // ^FT gives the baseline; the canvas keeps the top-left of the text box
              // (with ^FB, ^FT is the baseline of the last line of the block)
              y: fieldOrigin === 'FT'
                ? fieldY - fontSize - (block ? (block.maxLines - 1) * (fontSize + block.lineSpacing) : 0)
                : fieldY,
              width: block ? block.width : Math.max(200, Math.round(effectiveWidth * charWidth * fieldData.length)),
              height: block ? block.maxLines * (fontSize + block.lineSpacing) : fontSize + 10,
              value: fieldData,
              fontSize,
              ...(fontWidth > 0 && fontWidth !== fontSize ? { fontWidth } : {}),
              fontName,
              fontSource: fieldHasFont ? 'a' : 'cf',
              ...(fieldTextOrientation !== 'N' ? { orientation: fieldTextOrientation } : {}),
              ...(fieldOrigin === 'FT' ? { origin: 'FT' as const } : {}),
              ...(block ? {
                block: {
                  maxLines: block.maxLines,
                  lineSpacing: block.lineSpacing,
                  justify: block.justify,
                  hangingIndent: block.hangingIndent,
                },
              } : {}),
              ...(hexText ? { hexUtf8: true } : {}),
              ...dyn,
              ...(fieldReversed ? { reversed: true } : {}),
            });
            // The ^CI27 after the field belongs to the element (the generator writes it again)
            if (hexText) ti += 1;
          }
          resetField();
          break;
        }

        default:
          // ^FH, ^FN, ^B3... — nothing to read; the field is kept raw
          break;
      }
      continue;
    }

    // ── Label-level commands ────────────────────────────────────────────────
    switch (cmd) {
      // Label dimensions
      case 'PW':
        labelWidth = parseInt(tail, 10) || labelWidth;
        break;

      case 'LL': {
        const p = params(tail);
        labelHeight = parseInt(p[0], 10) || labelHeight;
        break;
      }

      // Default font (^CF fontName, height, width)
      case 'CF': {
        const p = params(tail);
        if (p[0] !== undefined && p[0] !== '') defaultFontName = p[0];
        if (p[1] !== undefined && p[1] !== '') defaultFontHeight = parseInt(p[1], 10) || defaultFontHeight;
        if (p[2] !== undefined && p[2] !== '') defaultFontWidth = parseInt(p[2], 10) || 0;
        break;
      }

      // Barcode defaults (^BY moduleWidth, widthRatio, height). Kept verbatim
      // too, since barcodes preserved as raw ZPL depend on it.
      case 'BY': {
        const p = params(tail);
        byModuleWidth = barWidth(p[0], byModuleWidth);
        byRatio = parseFloat(p[1]) || byRatio;
        if (p[2] !== undefined && p[2] !== '') byHeight = parseInt(p[2], 10) || byHeight;
        pushRaw(token);
        break;
      }

      // Stray field separator — nothing open to close
      case 'FS':
        break;

      // ^CI, ^LH, ^MM, ^LS, ^PQ, ^PR... — not drawable, kept verbatim
      default:
        unknownCommands.push(token);
        pushRaw(token);
        break;
    }
  }

  flushOpenField();

  return { labelWidth, labelHeight, elements, unknownCommands };
}
