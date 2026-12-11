import React from 'react';
import { useDesignerStore } from '../store/useDesignerStore';
import { ZPL_FONTS } from '../utils/zplFonts';
import { useMeasure } from '../store/useUnitStore';
import { dotsToMm } from '../utils/units';
import { extractVariables } from '../utils/variables';
import { elementBox, resizeTextPatch } from '../utils/zplText';
import {
  CODE128_PLACEHOLDER_CHARS, Code128Mode, barWidthPatch, code128ModePatch, code128Value, expectedCharsPatch, resizeCode128Patch,
} from '../utils/code128';
import { QR_PLACEHOLDER_CHARS, qrMagnification, qrMagnificationPatch, qrPrinted, resizeQrPatch } from '../utils/qr';
import {
  DATAMATRIX_SIZES, DATAMATRIX_MAX_MODULE, DATAMATRIX_MIN_MODULE, DM_PLACEHOLDER_CHARS, dmModuleSize, dmModuleSizePatch,
  dmPrinted, dmSizePatch, resizeDmPatch, useEncoder,
} from '../utils/datamatrix';
import {
  AZTEC_MAX_ECC, AZTEC_MAX_MAGNIFICATION, AZTEC_MIN_MAGNIFICATION, PDF417_DEFAULT_COLUMNS, PDF417_MAX_COLUMNS,
  PDF417_MAX_MODULE, PDF417_MAX_ROW_HEIGHT, PDF417_MAX_ROWS, PDF417_MAX_SECURITY, PDF417_MIN_COLUMNS, PDF417_MIN_MODULE,
  PDF417_MIN_ROW_HEIGHT, PDF417_MIN_ROWS, aztecMagnification, aztecPatch, aztecPrinted, pdfColumns, pdfModuleWidth, pdfPatch,
  pdfPrinted, pdfRowHeight, pdfSecurity, resizeAztecPatch, resizePdfPatch,
} from '../utils/twoDCodes';
import { barcodeFit } from '../utils/barcodeFit';
import { blockFit, MAX_BLOCK_LINES } from '../utils/blockFit';
import { NumberInput } from './NumberInput';
import {
  CODE39_PLACEHOLDER_CHARS, Symbology, SYMBOLOGIES, hasVariable, isValidLinearValue, linearBoxPatch, symbologyOf, symbologyPatch,
} from '../utils/linearCodes';
import { Orientation } from '../types';
import {
  DEFAULT_THRESHOLD, chooseImage, imagePatch, imageSources, initialImageWidth, rasterize, resizeImagePatch,
} from '../utils/graphic';
import { toast } from '../store/useToastStore';
import { t as translate, useT, MessageKey } from '../i18n';
import { VariablesCatalog } from './VariablesCatalog';
import { TablePanel } from './TablePanel';
import { resizeTablePatch, TABLE_DEFAULT_ROW_HEIGHT } from '../utils/tableEdit';
import { boundsIssue, issueSides, tableRowsThatFit } from '../utils/labelBounds';
import { conflictsOfElement, pagesText } from '../utils/variableOrigin';
import { pageOf } from '../utils/pages';
import { requestTransfer } from '../utils/pageTransferActions';

export function PropertiesPanel() {
  const t = useT();
  const m = useMeasure();
  const encoder = useEncoder();  // a Data Matrix has its size only once the encoder is loaded
  const { elements, selectedId, showSamples, sampleValues, labelWidth, labelHeight, updateElement, deleteElement, duplicateSelected, bringForward, sendBackward, bringToFront, sendToBack } = useDesignerStore();
  const el = elements.find(e => e.id === selectedId);
  // Moving and copying between pages: only a design of two pages has another page to go to
  const pageCount = useDesignerStore(st => st.pages.length);
  const selectedCount = useDesignerStore(st => st.selectedIds.length);

  const sectionStyle: React.CSSProperties = {
    borderTop: '1px solid var(--chrome-border)',
    paddingTop: 12,
    marginTop: 12,
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: 10,
    fontWeight: 500,
    color: 'var(--chrome-text-faint)',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
  };

  if (!el) {
    return (
      <div className="chrome-scroll" style={{
        width: 200,
        background: 'var(--chrome-surface)',
        borderLeft: '1px solid var(--chrome-border)',
        flexShrink: 0,
        padding: 16,
        overflowY: 'auto',
      }}>
        <p style={{ fontSize: 11, color: 'var(--chrome-text-faint)', textAlign: 'center', lineHeight: 1.5, margin: '0 0 16px' }}>
          {t('panel.select1')}<br />{t('panel.select2')}
        </p>
        <div style={{ borderTop: '1px solid var(--chrome-border)', paddingTop: 12 }}>
          <VariablesCatalog />
        </div>
      </div>
    );
  }

  // Text field (numeric fields use NumberInput)
  const field = (label: string, value: string, key: string) => (
    <div key={key} style={{ marginBottom: 8 }}>
      <label style={labelStyle}>{label}</label>
      <input aria-label={label}
        className="chrome-input"
        type="text"
        value={value}
        onChange={e => updateElement(el.id, el.type === 'barcode1d' && key === 'value'
          ? { value: e.target.value, ...linearBoxPatch(el, { value: e.target.value }) }
          : { [key]: e.target.value })}
      />
    </div>
  );

  // Text outside a ^FB block is as big as the printed text: W/H change the font.
  // A Code 128 is as wide as its bars: W changes the bar width (^BY).
  const samples = showSamples ? sampleValues : null;
  const box = elementBox(el, samples);
  // Where a Code 128 with a {{variable}} would print, for the warning
  const fit = barcodeFit(el, elements, sampleValues, showSamples, labelWidth, labelHeight);
  // A text in a ^FB block that takes more lines than the block allows
  const textFit = blockFit(el, sampleValues);
  // How far the element runs past the label (null = inside)
  const outOfBounds = boundsIssue(el, labelWidth, labelHeight, samples);
  // An image keeps its proportions.
  const sizedByFont = el.type === 'text' && !el.block;
  const sizedByBars = el.type === 'barcode128' && !!el.moduleWidth;
  const setSize = (patch: { width?: number; height?: number }) =>
    updateElement(el.id, sizedByFont
      ? resizeTextPatch(el, patch.width ?? box.width, patch.height ?? box.height, samples)
      : sizedByBars
        ? resizeCode128Patch(el, patch.width ?? box.width, patch.height ?? box.height, samples)
        : el.type === 'qrcode' && el.qrMagnification !== undefined
          ? resizeQrPatch(el, patch.width ?? box.width, patch.height ?? box.height, samples)
        : el.type === 'datamatrix'
          ? resizeDmPatch(el, patch.width ?? box.width, patch.height ?? box.height, samples)
        : el.type === 'pdf417'
          ? resizePdfPatch(el, patch.width ?? box.width, patch.height ?? box.height, samples)
        : el.type === 'aztec'
          ? resizeAztecPatch(el, patch.width ?? box.width, patch.height ?? box.height, samples)
        : el.type === 'table'
          ? resizeTablePatch(el, patch.width ?? box.width, patch.height ?? box.height)
        : el.type === 'image'
          ? resizeImagePatch(el, patch.width ?? (patch.height ?? el.height) * el.width / el.height)
          : patch);

  const checkbox = (label: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, cursor: 'pointer' }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
        style={{ accentColor: 'var(--accent)' }}
      />
      <span style={{ fontSize: 12, color: 'var(--chrome-text-muted)' }}>{label}</span>
    </label>
  );

  // ^FR: where the field overlaps black it prints white, e.g. white text on a black bar
  const reverseControl = checkbox(t('panel.reverse'), el.reversed ?? false,
    reversed => updateElement(el.id, { reversed: reversed || undefined }));

  // Text and Code 128 boxes follow the turn on their own; Interleaved 2 of 5 stores its footprint
  const orientationControl = (onChange: (next: Orientation) => void) => (
    <div style={{ marginBottom: 8 }}>
      <label style={labelStyle}>{t('panel.orientation')}</label>
      <select aria-label={t('panel.orientation')}
        className="chrome-input"
        value={el.orientation ?? 'N'}
        onChange={e => onChange(e.target.value as Orientation)}
      >
        {(['N', 'R', 'I', 'B'] as Orientation[]).map(o => (
          <option key={o} value={o}>{t(`orientation.${o}` as MessageKey)}</option>
        ))}
      </select>
    </div>
  );
  const setOrientation = (next: Orientation) => updateElement(el.id, {
    orientation: next === 'N' ? undefined : next,
    // Rotated text is placed with ^FO and is not aligned in a ^FB block
    ...(el.type === 'text' && next !== 'N' ? { block: undefined, origin: undefined } : {}),
  });

  const imageSource = el.type === 'image' ? imageSources.get(el.id) : undefined;
  const replaceImage = async () => {
    try {
      const image = await chooseImage();
      if (!image) return;
      const source = { image, threshold: imageSource?.threshold ?? DEFAULT_THRESHOLD };
      imageSources.set(el.id, source);
      updateElement(el.id, imagePatch(rasterize(source, initialImageWidth(image, labelWidth, labelHeight))));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : translate('sidebar.pictureError'));
    }
  };

  // {{name}} placeholders typed inside a fixed value, e.g. "CONTÉM: {{QTD}} PEÇAS"
  const inlineVariables = el.dynamic ? [] : extractVariables(el.value ?? '');

  const valueControls = !el.dynamic && (
    <>
      {field(t('panel.value'), el.value ?? '', 'value')}
      {inlineVariables.length > 0 && (
        <p style={{ fontSize: 10, color: 'var(--chrome-text-faint)', marginTop: -4, marginBottom: 8, lineHeight: 1.5 }}>
          {t('panel.varsIn')}{' '}
          <span style={{ color: 'var(--accent)', fontFamily: 'monospace' }}>
            {inlineVariables.map(v => `{{${v}}}`).join(' ')}
          </span>
          <br />
          {t('panel.varsFilled')}
        </p>
      )}
    </>
  );

  const printLineControl = (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, cursor: 'pointer' }}>
      <input
        type="checkbox"
        checked={el.printLine ?? true}
        onChange={e => updateElement(el.id, { printLine: e.target.checked })}
        style={{ accentColor: 'var(--accent)' }}
      />
      <span style={{ fontSize: 12, color: 'var(--chrome-text-muted)' }}>{t('panel.printDigits')}</span>
    </label>
  );

  const dynamicControls = (
    <>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={el.dynamic ?? false}
          onChange={e => updateElement(el.id, { dynamic: e.target.checked })}
          style={{ accentColor: 'var(--accent)' }}
        />
        <span style={{ fontSize: 12, color: 'var(--chrome-text-muted)' }}>{t('panel.dynamic')}</span>
      </label>
      {el.dynamic && (
        <div style={{ marginBottom: 8 }}>
          <label style={labelStyle}>{t('panel.varName')}</label>
          <input aria-label={t('panel.varName')}
            className="chrome-input"
            type="text"
            value={el.variableName ?? ''}
            placeholder={t('panel.varPlaceholder')}
            onChange={e =>
              updateElement(el.id, { variableName: e.target.value.replace(/[^A-Za-z0-9_]/g, '') })
            }
          />
          <p style={{ fontSize: 10, color: 'var(--chrome-text-faint)', marginTop: 3 }}>
            {t('panel.emits', { marker: `{{${el.variableName || 'name'}}}` })}
          </p>
        </div>
      )}
    </>
  );

  return (
    <div
      className="chrome-scroll"
      style={{
        width: 200,
        background: 'var(--chrome-surface)',
        borderLeft: '1px solid var(--chrome-border)',
        padding: '12px 12px',
        overflowY: 'auto',
        flexShrink: 0,
      }}
    >
      {/* Element type badge */}
      <div style={{
        display: 'inline-block',
        background: 'var(--chrome-elevated)',
        border: '1px solid var(--chrome-border)',
        borderRadius: 4,
        padding: '2px 8px',
        fontSize: 10,
        fontWeight: 600,
        color: 'var(--accent)',
        textTransform: 'uppercase',
        letterSpacing: '0.08em',
        marginBottom: 14,
      }}>
        {t(`element.${el.type}` as MessageKey)}
      </div>

      {/* Position & size */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 4 }}>
        <div>
          <label style={labelStyle}>{`X ${m.label}`}</label>
          <NumberInput ariaLabel={`X ${m.label}`} key={m.unit} min={0} decimals={m.decimals} step={m.step} value={m.show(el.x)}
            onCommit={v => updateElement(el.id, { x: m.read(v) })}
          />
        </div>
        <div>
          <label style={labelStyle}>{`Y ${m.label}`}</label>
          <NumberInput ariaLabel={`Y ${m.label}`} key={m.unit} min={0} decimals={m.decimals} step={m.step} value={m.show(el.y)}
            onCommit={v => updateElement(el.id, { y: m.read(v) })}
          />
        </div>
        <div>
          <label style={labelStyle}>{`W ${m.label}`}</label>
          <NumberInput ariaLabel={`W ${m.label}`} key={m.unit} min={m.min} decimals={m.decimals} step={m.step} value={m.show(box.width)}
            onCommit={v => setSize({ width: Math.max(1, m.read(v)) })}
          />
        </div>
        <div>
          <label style={labelStyle}>{`H ${m.label}`}</label>
          <NumberInput ariaLabel={`H ${m.label}`} key={m.unit} min={m.min} decimals={m.decimals} step={m.step} value={m.show(box.height)}
            onCommit={v => setSize({ height: Math.max(1, m.read(v)) })}
          />
        </div>
      </div>

      {/* Past the edge of the label: what is outside does not print. Only said, nothing is moved. */}
      {outOfBounds && (
        <div
          role="alert"
          data-testid="bounds-alert"
          style={{
            fontSize: 11, lineHeight: 1.5, padding: '8px 10px', borderRadius: 6, marginBottom: 8,
            background: 'rgba(217, 119, 6, 0.12)', border: '1px solid rgba(217, 119, 6, 0.5)',
            color: 'var(--chrome-text)',
          }}
        >
          {t('bounds.panel', {
            sides: issueSides(outOfBounds)
              .map(s => t(`bounds.side.${s.side}` as MessageKey, { n: `${m.show(s.dots).toLocaleString()} ${m.short}` }))
              .join(', '),
          })}
          {el.type === 'table' && outOfBounds.bottom > 0 && (
            <>
              {' '}
              {t('bounds.table', {
                height: `${m.show(box.height).toLocaleString()} ${m.short}`,
                rows: (el.rowsPerPage ?? 1) + ((el.headerRow ?? true) ? 1 : 0),
                rowHeight: `${m.show(Math.max(1, Math.round(el.rowHeight ?? TABLE_DEFAULT_ROW_HEIGHT))).toLocaleString()} ${m.short}`,
                fit: tableRowsThatFit(el, labelHeight),
              })}
            </>
          )}
        </div>
      )}

      {/* A variable of this element that has the name of a cell of a table: the cell is printed instead */}
      {(() => {
        const found = el.type === 'table' ? [] : conflictsOfElement(elements, el.id);
        const collisions = found.filter(c => c.severity === 'collision');
        const ambiguous = found.filter(c => c.severity === 'ambiguous');
        const list = (items: typeof found) => items.map(c => `{{${c.name}}}`).join(', ');
        const pages = (items: typeof found, key: 'collidingPages' | 'cellPages') => pagesText([...new Set(items.flatMap(c => c[key]))].sort((a, b) => a - b));
        return (
          <>
            {collisions.length > 0 && (
              <div role="alert" data-testid="conflict-alert" style={{ fontSize: 11, lineHeight: 1.5, padding: '8px 10px', borderRadius: 6, marginBottom: 8,
                background: 'rgba(217, 119, 6, 0.12)', border: '1px solid rgba(217, 119, 6, 0.5)', color: 'var(--chrome-text)' }}>
                {t('conflict.element', { names: list(collisions), pages: pages(collisions, 'collidingPages') })}
              </div>
            )}
            {ambiguous.length > 0 && (
              <div role="status" data-testid="conflict-note" style={{ fontSize: 11, lineHeight: 1.5, padding: '8px 10px', borderRadius: 6, marginBottom: 8,
                background: 'var(--chrome-elevated)', border: '1px solid var(--chrome-border)', color: 'var(--chrome-text-muted)' }}>
                {t('conflict.elementAmbiguous', { names: list(ambiguous), pages: pages(ambiguous, 'cellPages') })}
              </div>
            )}
          </>
        );
      })()}

      {el.type === 'rect' && (
        <>
        {checkbox(t('panel.solidFill'), el.filled ?? false, filled => updateElement(el.id, { filled: filled || undefined }))}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
          {!el.filled && (
            <div>
              <label style={labelStyle}>{`${t('panel.border')} ${m.label}`}</label>
              <NumberInput ariaLabel={`${t('panel.border')} ${m.label}`} key={m.unit} min={m.min} decimals={m.decimals} step={m.step} value={m.show(el.thickness ?? 8)}
                onCommit={v => updateElement(el.id, { thickness: Math.max(1, m.read(v)) })}
              />
            </div>
          )}
          <div>
            {/* ^GB corner rounding: 0 (square) to 8 (heaviest) */}
            <label style={labelStyle}>{t('panel.corners')}</label>
            <select aria-label={t('panel.corners')}
              className="chrome-input"
              value={el.rounding ?? 0}
              onChange={e => updateElement(el.id, { rounding: Number(e.target.value) || undefined })}
            >
              <option value={0}>{t('panel.square')}</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map(r => (
                <option key={r} value={r}>{t('panel.rounded', { n: r })}</option>
              ))}
            </select>
          </div>
        </div>
        {reverseControl}
        </>
      )}

      {el.type === 'table' && <TablePanel el={el} />}

      {el.type === 'image' && (
        <div style={sectionStyle}>
          <p style={{ fontSize: 10, color: 'var(--chrome-text-faint)', marginTop: 0, marginBottom: 8, lineHeight: 1.5 }}>
            {t('panel.imageNote')}
          </p>
          {imageSource && (
            <div style={{ marginBottom: 8 }}>
              {/* Darker than the threshold prints black */}
              <label style={labelStyle}>{t('panel.threshold', { pct: Math.round(imageSource.threshold / 2.55) })}</label>
              <input aria-label={t('panel.threshold', { pct: Math.round(imageSource.threshold / 2.55) })}
                type="range"
                min={10}
                max={245}
                step={5}
                value={imageSource.threshold}
                onChange={e => {
                  const source = { ...imageSource, threshold: Number(e.target.value) };
                  imageSources.set(el.id, source);
                  updateElement(el.id, imagePatch(rasterize(source, el.width)));
                }}
                style={{ width: '100%', accentColor: 'var(--accent)' }}
              />
            </div>
          )}
          <button
            onClick={replaceImage}
            className="chrome-btn chrome-btn-ghost"
            style={{ width: '100%', justifyContent: 'center', marginBottom: 8 }}
          >
            {t('panel.replacePicture')}
          </button>
          {reverseControl}
        </div>
      )}

      {el.type === 'text' && (
        <div style={sectionStyle}>
          {valueControls}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
            <div>
              <label style={labelStyle}>{t('panel.fontSize')}</label>
              <NumberInput ariaLabel={t('panel.fontSize')} min={1} max={999} decimals={0}
                value={el.fontSize ?? 30}
                onCommit={fontSize => {
                  // Keep a custom ^A width in proportion to the new height
                  const fontWidth = el.fontWidth && el.fontSize
                    ? Math.max(1, Math.round(el.fontWidth * fontSize / el.fontSize))
                    : undefined;
                  updateElement(el.id, { fontSize, fontWidth });
                }}
              />
            </div>
            <div>
              <label style={labelStyle}>{t('panel.font')}</label>
              <select aria-label={t('panel.font')}
                className="chrome-input"
                value={el.fontName ?? '0'}
                onChange={e => updateElement(el.id, { fontName: e.target.value })}
                style={{ paddingRight: 4 }}
              >
                {ZPL_FONTS.map(f => (
                  <option key={f.name} value={f.name}>{t(f.name === '0' ? 'font.default' : 'font.zebra', { name: f.name })}</option>
                ))}
              </select>
            </div>
          </div>
          {orientationControl(setOrientation)}
          {/* ^FB: text aligned inside a fixed width (the element width); not for rotated text */}
          {!el.orientation && <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={!!el.block}
              onChange={e => updateElement(el.id, e.target.checked
                // Start with the block as wide as the text, so nothing moves
                ? { block: { maxLines: 1, lineSpacing: 0, justify: 'C', hangingIndent: 0 }, width: box.width }
                : { block: undefined })}
              style={{ accentColor: 'var(--accent)' }}
            />
            <span style={{ fontSize: 12, color: 'var(--chrome-text-muted)' }}>{t('panel.fixedWidth')}</span>
          </label>}
          {el.block && !el.orientation && (
            <div style={{ marginBottom: 8 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={labelStyle}>{t('panel.alignment')}</label>
                  <select aria-label={t('panel.alignment')}
                    className="chrome-input"
                    value={el.block.justify}
                    onChange={e => updateElement(el.id, {
                      block: { ...el.block!, justify: e.target.value as 'L' | 'C' | 'R' | 'J' },
                    })}
                  >
                    <option value="L">{t('panel.left')}</option>
                    <option value="C">{t('panel.center')}</option>
                    <option value="R">{t('panel.right')}</option>
                    <option value="J">{t('panel.justified')}</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>{t('panel.maxLines')}</label>
                  <NumberInput ariaLabel={t('panel.maxLines')} min={1} max={9} decimals={0}
                    value={el.block.maxLines}
                    onCommit={maxLines => updateElement(el.id, { block: { ...el.block!, maxLines } })}
                  />
                </div>
              </div>
              <p style={{ fontSize: 10, color: 'var(--chrome-text-faint)', marginTop: 3, lineHeight: 1.5 }}>
                {t('panel.blockNote')}
              </p>
              {textFit?.overflow && (
                <div
                  role="alert"
                  data-testid="block-overflow"
                  style={{
                    fontSize: 11, lineHeight: 1.5, padding: '8px 10px', borderRadius: 6, marginTop: 8,
                    background: 'rgba(220, 38, 38, 0.12)', border: '1px solid rgba(220, 38, 38, 0.45)',
                    color: 'var(--chrome-text)',
                  }}
                >
                  {t('panel.blockOverflow', { needed: textFit.needed, allowed: textFit.allowed })}
                  {textFit.needed <= MAX_BLOCK_LINES && (
                    <button
                      className="chrome-btn chrome-btn-ghost"
                      style={{ width: '100%', justifyContent: 'center', marginTop: 6 }}
                      onClick={() => updateElement(el.id, { block: { ...el.block!, maxLines: textFit.needed } })}
                    >
                      {t('panel.blockUseLines', { n: textFit.needed })}
                    </button>
                  )}
                </div>
              )}
              {textFit && textFit.unknownVars > 0 && (
                <p data-testid="block-unknown" style={{ fontSize: 10, color: 'var(--chrome-text-faint)', marginTop: 6, lineHeight: 1.5 }}>
                  {t('panel.blockUnknown')}
                </p>
              )}
            </div>
          )}
          {reverseControl}
          {dynamicControls}
        </div>
      )}

      {(el.type === 'barcode128' || el.type === 'barcodeI2of5' || el.type === 'barcode1d' || el.type === 'qrcode' || el.type === 'datamatrix' || el.type === 'pdf417' || el.type === 'aztec') && (
        <div style={sectionStyle}>
          {valueControls}
          {dynamicControls}
          {el.type === 'datamatrix' && (() => {
            const printed = dmPrinted(el, samples);
            const noteStyle: React.CSSProperties = { fontSize: 10, color: 'var(--chrome-text-faint)', margin: '4px 0 0', lineHeight: 1.5 };
            const warnStyle: React.CSSProperties = { ...noteStyle, color: '#dc2626' };
            const sizeText = printed
              ? m.unit === 'mm'
                ? `${m.show(printed.size).toLocaleString()} mm (${printed.size} pt)`
                : `${printed.size} pt (${dotsToMm(printed.size).toLocaleString()} mm)`
              : '';
            return (
              <div style={{ marginBottom: 8 }}>
                <label style={labelStyle} title={t('panel.dmModuleSizeTitle')}>{t('panel.dmModuleSize')}</label>
                <NumberInput ariaLabel={t('panel.dmModuleSize')} min={DATAMATRIX_MIN_MODULE} max={DATAMATRIX_MAX_MODULE} decimals={0} value={dmModuleSize(el)}
                  onCommit={v => updateElement(el.id, dmModuleSizePatch(el, v, samples))}
                />
                <label style={{ ...labelStyle, marginTop: 8 }} title={t('panel.dmSymbolSizeTitle')}>{t('panel.dmSymbolSize')}</label>
                <select aria-label={t('panel.dmSymbolSize')}
                  className="chrome-input"
                  value={el.dmSize ?? ''}
                  onChange={e => updateElement(el.id, dmSizePatch(el, e.target.value === '' ? undefined : Number(e.target.value), samples))}
                >
                  <option value="">{t('panel.dmAuto')}</option>
                  {DATAMATRIX_SIZES.map(n => <option key={n} value={n}>{t('panel.dmSide', { n })}</option>)}
                </select>
                {printed && printed.fits && (
                  <p style={noteStyle}>{t('panel.qrPrinted', { modules: printed.modules, size: sizeText })}</p>
                )}
                {printed && printed.fits && printed.estimated && (
                  <p style={noteStyle}>{t('panel.qrEstimateNote', { chars: DM_PLACEHOLDER_CHARS })}</p>
                )}
                {printed && !printed.fits && (
                  <p style={warnStyle}>{printed.fixed ? t('panel.dmNoFit', { n: printed.modules }) : t('panel.dmCannotEncode')}</p>
                )}
                {encoder.failed && <p style={warnStyle}>{t('panel.dmFailed')}</p>}
              </div>
            );
          })()}
          {el.type === 'pdf417' && (() => {
            const printed = pdfPrinted(el, samples);
            const noteStyle: React.CSSProperties = { fontSize: 10, color: 'var(--chrome-text-faint)', margin: '4px 0 0', lineHeight: 1.5 };
            const warnStyle: React.CSSProperties = { ...noteStyle, color: '#dc2626' };
            const sizeText = printed
              ? m.unit === 'mm'
                ? `${m.show(printed.width).toLocaleString()} × ${m.show(printed.height).toLocaleString()} mm`
                : `${printed.width} × ${printed.height} pt`
              : '';
            const change = (over: Partial<typeof el>) => updateElement(el.id, pdfPatch(el, over, samples));
            return (
              <div style={{ marginBottom: 8 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                  <div>
                    <label style={labelStyle} title={t('panel.barWidthTitle')}>{t('panel.barWidth')}</label>
                    <NumberInput ariaLabel={t('panel.barWidth')} min={PDF417_MIN_MODULE} max={PDF417_MAX_MODULE} decimals={0} value={pdfModuleWidth(el)}
                      onCommit={moduleWidth => change({ moduleWidth })}
                    />
                  </div>
                  <div>
                    <label style={labelStyle} title={t('panel.pdfRowHeightTitle')}>{t('panel.pdfRowHeight')}</label>
                    <NumberInput ariaLabel={t('panel.pdfRowHeight')} min={PDF417_MIN_ROW_HEIGHT} max={PDF417_MAX_ROW_HEIGHT} decimals={0} value={pdfRowHeight(el)}
                      onCommit={pdfRowHeightValue => change({ pdfRowHeight: pdfRowHeightValue })}
                    />
                  </div>
                  <div>
                    <label style={labelStyle} title={t('panel.pdfColumnsTitle')}>{t('panel.pdfColumns')}</label>
                    <NumberInput ariaLabel={t('panel.pdfColumns')} min={PDF417_MIN_COLUMNS} max={PDF417_MAX_COLUMNS} decimals={0} value={pdfColumns(el)}
                      onCommit={columns => change({ pdfColumns: columns })}
                    />
                  </div>
                  <div>
                    <label style={labelStyle} title={t('panel.pdfSecurityTitle')}>{t('panel.pdfSecurity')}</label>
                    <NumberInput ariaLabel={t('panel.pdfSecurity')} min={0} max={PDF417_MAX_SECURITY} decimals={0} value={pdfSecurity(el)}
                      onCommit={security => change({ pdfSecurity: security === 0 ? undefined : security })}
                    />
                  </div>
                </div>
                {checkbox(t('panel.pdfFixRows'), el.pdfRows !== undefined,
                  v => change({ pdfRows: v ? Math.max(PDF417_MIN_ROWS, Math.min(PDF417_MAX_ROWS, printed?.rows ?? 10)) : undefined }))}
                {el.pdfRows !== undefined && (
                  <div style={{ marginBottom: 8 }}>
                    <label style={labelStyle}>{t('panel.pdfRows')}</label>
                    <NumberInput ariaLabel={t('panel.pdfRows')} min={PDF417_MIN_ROWS} max={PDF417_MAX_ROWS} decimals={0} value={el.pdfRows}
                      onCommit={pdfRows => change({ pdfRows })}
                    />
                  </div>
                )}
                {printed && printed.fits && <p style={noteStyle}>{t('panel.pdfPrinted', { rows: printed.rows, size: sizeText })}</p>}
                {printed && printed.fits && printed.estimated && (
                  <p style={noteStyle}>{t('panel.qrEstimateNote', { chars: DM_PLACEHOLDER_CHARS })}</p>
                )}
                {printed && !printed.fits && <p role="alert" style={warnStyle}>{t('panel.pdfNoFit')}</p>}
                {encoder.failed && <p style={warnStyle}>{t('panel.twoDFailed')}</p>}
                <p style={noteStyle}>{t('panel.pdfNote', { columns: PDF417_DEFAULT_COLUMNS })}</p>
              </div>
            );
          })()}
          {el.type === 'aztec' && (() => {
            const printed = aztecPrinted(el, samples);
            const noteStyle: React.CSSProperties = { fontSize: 10, color: 'var(--chrome-text-faint)', margin: '4px 0 0', lineHeight: 1.5 };
            const warnStyle: React.CSSProperties = { ...noteStyle, color: '#dc2626' };
            const sizeText = printed
              ? m.unit === 'mm'
                ? `${m.show(printed.size).toLocaleString()} mm (${printed.size} pt)`
                : `${printed.size} pt (${dotsToMm(printed.size).toLocaleString()} mm)`
              : '';
            const change = (over: Partial<typeof el>) => updateElement(el.id, aztecPatch(el, over, samples));
            return (
              <div style={{ marginBottom: 8 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                  <div>
                    <label style={labelStyle} title={t('panel.aztecModuleTitle')}>{t('panel.dmModuleSize')}</label>
                    <NumberInput ariaLabel={t('panel.dmModuleSize')} min={AZTEC_MIN_MAGNIFICATION} max={AZTEC_MAX_MAGNIFICATION} decimals={0} value={aztecMagnification(el)}
                      onCommit={magnification => change({ aztecMagnification: magnification })}
                    />
                  </div>
                  <div>
                    <label style={labelStyle} title={t('panel.aztecEccTitle')}>{t('panel.aztecEcc')}</label>
                    <NumberInput ariaLabel={t('panel.aztecEcc')} min={0} max={AZTEC_MAX_ECC} decimals={0} value={el.aztecEcc ?? 0}
                      onCommit={ecc => change({ aztecEcc: ecc === 0 ? undefined : ecc })}
                    />
                  </div>
                </div>
                {printed && printed.fits && (
                  <p style={noteStyle}>{t('panel.qrPrinted', { modules: printed.modules, size: sizeText })}</p>
                )}
                {printed && printed.fits && printed.estimated && (
                  <p style={noteStyle}>{t('panel.qrEstimateNote', { chars: DM_PLACEHOLDER_CHARS })}</p>
                )}
                {(el.aztecEcc ?? 0) > 50 && <p style={noteStyle}>{t('panel.aztecEccHigh')}</p>}
                {printed && !printed.fits && <p role="alert" style={warnStyle}>{t('panel.aztecNoFit')}</p>}
                {encoder.failed && <p style={warnStyle}>{t('panel.twoDFailed')}</p>}
                <p style={noteStyle}>{t('panel.aztecNote')}</p>
              </div>
            );
          })()}
          {el.type === 'qrcode' && (() => {
            const printed = qrPrinted(el, samples);
            const noteStyle: React.CSSProperties = { fontSize: 10, color: 'var(--chrome-text-faint)', margin: '4px 0 0', lineHeight: 1.5 };
            // Size in the chosen unit, with the other one beside it
            const sizeText = printed
              ? m.unit === 'mm'
                ? `${m.show(printed.size).toLocaleString()} mm (${printed.size} pt)`
                : `${printed.size} pt (${dotsToMm(printed.size).toLocaleString()} mm)`
              : '';
            return (
              <div style={{ marginBottom: 8 }}>
                <label style={labelStyle} title={t('panel.qrMagnificationTitle')}>{t('panel.qrMagnification')}</label>
                <NumberInput ariaLabel={t('panel.qrMagnification')} min={1} max={10} decimals={0} value={qrMagnification(el)}
                  onCommit={v => updateElement(el.id, qrMagnificationPatch(el, v, samples))}
                />
                {printed && (
                  <p style={noteStyle}>{t('panel.qrPrinted', { modules: printed.modules, size: sizeText })}</p>
                )}
                {printed?.estimated && (
                  <p style={noteStyle}>{t('panel.qrEstimateNote', { chars: QR_PLACEHOLDER_CHARS })}</p>
                )}
                {el.qrMagnification === undefined && (
                  <p style={noteStyle}>{t('panel.qrLegacyNote')}</p>
                )}
              </div>
            );
          })()}
          {el.type === 'barcodeI2of5' && (
            <>
              {orientationControl(next => {
                const wasRotated = el.orientation === 'R' || el.orientation === 'B';
                const isRotated = next === 'R' || next === 'B';
                // Turning 90 degrees swaps the footprint on the canvas
                updateElement(el.id, wasRotated === isRotated
                  ? { orientation: next }
                  : { orientation: next, width: el.height, height: el.width });
              })}
              {printLineControl}
              <p style={{ fontSize: 10, color: 'var(--chrome-text-faint)', marginTop: 0 }}>
                {t('panel.i2of5Note')}
              </p>
            </>
          )}
          {el.type === 'barcode1d' && (() => {
            const symbology = symbologyOf(el);
            const noteKey = { ean13: 'panel.linearNoteEan13', upca: 'panel.linearNoteUpcA', code39: 'panel.linearNoteCode39' } as const;
            const invalidKey = { ean13: 'panel.linearInvalidEan13', upca: 'panel.linearInvalidUpcA', code39: 'panel.linearInvalidCode39' } as const;
            const symbologyLabel = { ean13: 'panel.symbologyEan13', upca: 'panel.symbologyUpcA', code39: 'panel.symbologyCode39' } as const;
            const noteStyle: React.CSSProperties = { fontSize: 10, color: 'var(--chrome-text-faint)', margin: '4px 0 8px', lineHeight: 1.5 };
            const value = el.value ?? '';
            return (
              <>
                <div style={{ marginBottom: 8 }}>
                  <label style={labelStyle}>{t('panel.symbology')}</label>
                  <select aria-label={t('panel.symbology')}
                    className="chrome-input"
                    value={symbology}
                    onChange={e => updateElement(el.id, symbologyPatch(el, e.target.value as Symbology))}
                  >
                    {SYMBOLOGIES.map(s => <option key={s} value={s}>{t(symbologyLabel[s])}</option>)}
                  </select>
                </div>
                {orientationControl(next => {
                  const wasRotated = el.orientation === 'R' || el.orientation === 'B';
                  const isRotated = next === 'R' || next === 'B';
                  // Turning 90 degrees swaps the footprint on the canvas
                  updateElement(el.id, wasRotated === isRotated
                    ? { orientation: next }
                    : { orientation: next, width: el.height, height: el.width });
                })}
                {printLineControl}
                {symbology === 'code39' && checkbox(t('panel.checkDigit39'), el.checkDigit ?? false,
                  v => updateElement(el.id, { checkDigit: v || undefined, ...linearBoxPatch(el, { checkDigit: v }) }))}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                  <div>
                    <label style={labelStyle} title={t('panel.barWidthTitle')}>{t('panel.barWidth')}</label>
                    <NumberInput ariaLabel={t('panel.barWidth')} min={1} max={10} decimals={0} value={el.moduleWidth ?? 2}
                      onCommit={moduleWidth => updateElement(el.id, { moduleWidth, ...linearBoxPatch(el, { moduleWidth }) })}
                    />
                  </div>
                  {symbology === 'code39' && hasVariable(el.dynamic ? '{{}}' : value) && (
                    <div>
                      <label style={labelStyle} title={t('panel.charactersTitle')}>{t('panel.characters')}</label>
                      <NumberInput ariaLabel={t('panel.characters')} min={1} max={60} decimals={0}
                        value={el.expectedChars ?? CODE39_PLACEHOLDER_CHARS}
                        onCommit={expectedChars => updateElement(el.id, { expectedChars, ...linearBoxPatch(el, { expectedChars }) })}
                      />
                    </div>
                  )}
                </div>
                {!el.dynamic && !isValidLinearValue(symbology, value) && (
                  <p role="alert" style={{ ...noteStyle, color: '#dc2626' }}>{t(invalidKey[symbology])}</p>
                )}
                <p style={noteStyle}>{t(noteKey[symbology])}</p>
              </>
            );
          })()}
          {el.type === 'barcode128' && (
            <>
              {orientationControl(setOrientation)}
              {printLineControl}
              {reverseControl}
              {sizedByBars && (
                <>
                  <div style={{ marginBottom: 8 }}>
                    <label style={labelStyle} title={t('panel.codeModeTitle')}>{t('panel.codeMode')}</label>
                    <select aria-label={t('panel.codeMode')}
                      className="chrome-input"
                      value={el.codeAuto ? 'A' : el.codeSet ? 'M' : 'N'}
                      onChange={e => updateElement(el.id, code128ModePatch(el, e.target.value as Code128Mode, samples))}
                    >
                      <option value="N">{t('panel.codeModeN')}</option>
                      <option value="A">{t('panel.codeModeA')}</option>
                      {el.codeSet && !el.codeAuto && <option value="M" disabled>{t('panel.codeModeManual')}</option>}
                    </select>
                    {el.codeAuto && (
                      <p style={{ fontSize: 10, color: 'var(--chrome-text-faint)', margin: '4px 0 0', lineHeight: 1.5 }}>
                        {t('panel.codeModeNote')}
                      </p>
                    )}
                  </div>
                  {/* The length is bar width x symbol length: W follows from these two */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                    <div>
                      <label style={labelStyle} title={t('panel.barWidthTitle')}>{t('panel.barWidth')}</label>
                      <NumberInput ariaLabel={t('panel.barWidth')} min={1} max={10} decimals={0} value={el.moduleWidth!}
                        onCommit={moduleWidth => updateElement(el.id, barWidthPatch(el, moduleWidth, samples))}
                      />
                    </div>
                    {code128Value(el).includes('{{') && (
                      <div>
                        <label style={labelStyle} title={t('panel.charactersTitle')}>{t('panel.characters')}</label>
                        <NumberInput ariaLabel={t('panel.characters')} min={1} max={60} decimals={0}
                          value={el.expectedChars ?? CODE128_PLACEHOLDER_CHARS}
                          onCommit={chars => updateElement(el.id, expectedCharsPatch(el, chars, samples))}
                        />
                      </div>
                    )}
                  </div>
                  {fit && fit.sampleChars > 0 && Math.min(60, fit.sampleChars) !== (el.expectedChars ?? CODE128_PLACEHOLDER_CHARS) && (
                    <button
                      className="chrome-btn chrome-btn-ghost"
                      style={{ width: '100%', justifyContent: 'center', marginBottom: 8 }}
                      title={t('panel.charsUseSampleTitle')}
                      onClick={() => updateElement(el.id, expectedCharsPatch(el, Math.min(60, fit.sampleChars), samples))}
                    >
                      {t('panel.charsUseSample', { n: Math.min(60, fit.sampleChars) })}
                    </button>
                  )}
                  {fit && (fit.overlaps.length > 0 || fit.outside) && (
                    <div
                      role="alert"
                      style={{
                        fontSize: 11, lineHeight: 1.5, padding: '8px 10px', borderRadius: 6, marginBottom: 8,
                        background: 'rgba(220, 38, 38, 0.12)', border: '1px solid rgba(220, 38, 38, 0.45)',
                        color: 'var(--chrome-text)',
                      }}
                    >
                      {t(fit.overlaps.length > 0 ? 'panel.fitOverlap' : 'panel.fitOutside', {
                        n: fit.chars,
                        size: `${m.show(fit.length).toLocaleString()} ${m.short}`,
                      })}{' '}
                      {t(el.codeAuto ? 'panel.fitHintA' : 'panel.fitHintN')}
                    </div>
                  )}
                  {code128Value(el).includes('{{') && (
                    <p style={{ fontSize: 10, color: 'var(--chrome-text-faint)', marginTop: 0, lineHeight: 1.5 }}>
                      {t('panel.widthNote')}
                    </p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {el.type === 'ellipse' && (
        <div style={sectionStyle}>
          {checkbox(t('panel.solidFill'), el.filled ?? false, filled => updateElement(el.id, { filled: filled || undefined }))}
          {!el.filled && (
            <div style={{ marginBottom: 8 }}>
              <label style={labelStyle}>{`${t('panel.border')} ${m.label}`}</label>
              <NumberInput ariaLabel={`${t('panel.border')} ${m.label}`} key={m.unit} min={m.min} decimals={m.decimals} step={m.step} value={m.show(el.thickness ?? 8)}
                onCommit={v => updateElement(el.id, { thickness: Math.max(1, m.read(v)) })}
              />
            </div>
          )}
          {reverseControl}
        </div>
      )}

      {el.type === 'diagonal' && (
        <div style={sectionStyle}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
            <div>
              <label style={labelStyle}>{`${t('panel.thickness')} ${m.label}`}</label>
              <NumberInput ariaLabel={`${t('panel.thickness')} ${m.label}`} key={m.unit} min={m.min} decimals={m.decimals} step={m.step} value={m.show(el.thickness ?? 8)}
                onCommit={v => updateElement(el.id, { thickness: Math.max(1, m.read(v)) })}
              />
            </div>
            <div>
              <label style={labelStyle}>{t('panel.lean')}</label>
              <select aria-label={t('panel.lean')}
                className="chrome-input"
                value={el.diagonal === 'R' ? 'R' : 'L'}
                onChange={e => updateElement(el.id, { diagonal: e.target.value === 'R' ? 'R' : undefined })}
              >
                <option value="R">{t('panel.leanRising')}</option>
                <option value="L">{t('panel.leanFalling')}</option>
              </select>
            </div>
          </div>
          {reverseControl}
        </div>
      )}

      {el.type === 'line' && (
        <div style={sectionStyle}>
          <button
            onClick={() => updateElement(el.id, { width: el.height, height: el.width })}
            className="chrome-btn chrome-btn-ghost"
            style={{ width: '100%', justifyContent: 'center' }}
          >
            {el.width >= el.height ? t('panel.horizontal') : t('panel.vertical')}
          </button>
          <div style={{ marginTop: 8 }}>{reverseControl}</div>
        </div>
      )}

      {/* Layer order */}
      <div style={sectionStyle}>
        <span className="panel-label" style={{ display: 'block', marginBottom: 8 }}>{t('panel.layerOrder')}</span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
          {[
            { label: t('panel.front'), action: bringToFront },
            { label: t('panel.back'), action: sendToBack },
            { label: t('panel.forward'), action: bringForward },
            { label: t('panel.backward'), action: sendBackward },
          ].map(({ label, action }) => (
            <button
              key={label}
              onClick={action}
              className="chrome-btn chrome-btn-ghost"
              style={{ fontSize: 11, padding: '4px 6px', justifyContent: 'center' }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Move or copy to the other page: acts on the whole selection (which is always on one page) */}
      {pageCount > 1 && (() => {
        const from = pageOf(el);
        const to = from === 0 ? 1 : 0;
        return (
          <div style={sectionStyle} data-testid="transfer-section">
            <label style={labelStyle}>{t('transfer.title')}</label>
            <p style={{ fontSize: 10, color: 'var(--chrome-text-faint)', marginTop: 0, marginBottom: 8, lineHeight: 1.5 }}>
              {selectedCount > 1 ? t('transfer.onN', { n: selectedCount, page: from + 1 }) : t('transfer.on1', { page: from + 1 })}
            </p>
            <button
              onClick={() => requestTransfer('move', to)}
              className="chrome-btn chrome-btn-ghost"
              style={{ width: '100%', justifyContent: 'center', marginBottom: 6 }}
            >
              {t('transfer.move', { page: to + 1 })}
            </button>
            <button
              onClick={() => requestTransfer('copy', to)}
              className="chrome-btn chrome-btn-ghost"
              style={{ width: '100%', justifyContent: 'center' }}
            >
              {t('transfer.copy', { page: to + 1 })}
            </button>
          </div>
        );
      })()}

      {/* Duplicate & Delete */}
      <div style={sectionStyle}>
        <button
          onClick={duplicateSelected}
          className="chrome-btn chrome-btn-ghost"
          style={{ width: '100%', justifyContent: 'center', marginBottom: 6 }}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <rect x="1" y="3" width="7" height="7" rx="0.75" stroke="currentColor" strokeWidth="1.2"/>
            <path d="M4 3V2a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1H9" stroke="currentColor" strokeWidth="1.2"/>
          </svg>
          {t('panel.duplicate')}
        </button>
        <button
          onClick={() => deleteElement(el.id)}
          className="chrome-btn chrome-btn-danger"
          style={{ width: '100%', justifyContent: 'center' }}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M1.5 3h9M4.5 3V2h3v1M4.5 5.5v4M7.5 5.5v4M2.5 3l.5 7h6l.5-7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
          </svg>
          {t('panel.delete')}
        </button>
      </div>
    </div>
  );
}
