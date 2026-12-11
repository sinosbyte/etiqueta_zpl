import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { DesignElement } from '../../types';
import { ROTATION_DEGREES } from '../../utils/rotation';
import { hasVariable, isValidLinearValue, symbologyOf } from '../../utils/linearCodes';

interface Props { element: DesignElement; scale: number; }

const FORMAT = { code39: 'CODE39', ean13: 'EAN13', upca: 'UPC' } as const;
const LABEL = { code39: 'Code 39', ean13: 'EAN-13', upca: 'UPC-A' } as const;

// Code 39 (^B3), EAN-13 (^BE) and UPC-A (^BU). Like Interleaved 2 of 5, the element box is the rotated footprint;
// the bars are drawn unrotated (length x bar height) and turned with CSS to match the orientation.
export function LinearElement({ element, scale }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const symbology = symbologyOf(element);
  const orientation = element.orientation ?? 'N';
  const rotated = orientation === 'R' || orientation === 'B';
  const boxW = element.width * scale;
  const boxH = element.height * scale;
  const length = rotated ? boxH : boxW;
  const barHeight = rotated ? boxW : boxH;
  const value = element.value ?? '';
  const showBars = !element.dynamic && !hasVariable(value) && isValidLinearValue(symbology, value);
  const printLine = element.printLine ?? true;
  const checkDigit = !!element.checkDigit && symbology === 'code39';

  useEffect(() => {
    if (!showBars || !ref.current) return;
    try {
      JsBarcode(ref.current, value, {
        format: FORMAT[symbology],
        ...(symbology === 'code39' ? { mod43: checkDigit } : {}),
        width: 2,
        height: 100,
        displayValue: printLine || (element.lineAbove ?? false),
        textPosition: element.lineAbove ? 'top' : 'bottom',
        fontSize: 18,
        margin: 0,
      });
      // Stretch the symbol to the element box
      const naturalW = parseFloat(ref.current.getAttribute('width') ?? '0');
      const naturalH = parseFloat(ref.current.getAttribute('height') ?? '0');
      if (naturalW > 0 && naturalH > 0) {
        ref.current.setAttribute('viewBox', `0 0 ${naturalW} ${naturalH}`);
        ref.current.setAttribute('preserveAspectRatio', 'none');
        ref.current.removeAttribute('width');
        ref.current.removeAttribute('height');
      }
    } catch {
      // a value the library refuses (for example an EAN-13 with a wrong check digit)
    }
  }, [value, showBars, symbology, checkDigit, printLine, element.lineAbove, length, barHeight]);

  const inner: React.CSSProperties = {
    position: 'absolute',
    left: (boxW - length) / 2,
    top: (boxH - barHeight) / 2,
    width: length,
    height: barHeight,
    transform: `rotate(${ROTATION_DEGREES[orientation]}deg)`,
    transformOrigin: 'center',
  };

  return (
    <div style={{ position: 'relative', width: boxW, height: boxH, userSelect: 'none' }}>
      {showBars ? (
        <svg ref={ref} style={{ ...inner, display: 'block' }} />
      ) : (
        <div
          style={{
            ...inner,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            border: '2px dashed #9ca3af',
            background: '#f9fafb',
            boxSizing: 'border-box',
            overflow: 'hidden',
          }}
        >
          <span style={{ fontSize: Math.max(10, barHeight * 0.18), fontFamily: 'monospace', color: '#374151' }}>
            {element.dynamic && element.variableName ? `{{${element.variableName}}}` : value || LABEL[symbology]}
          </span>
          <span style={{ fontSize: Math.max(9, barHeight * 0.12), color: '#9ca3af' }}>{LABEL[symbology]}</span>
        </div>
      )}
    </div>
  );
}
