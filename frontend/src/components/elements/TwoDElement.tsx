import React, { useEffect, useRef } from 'react';
import { DesignElement } from '../../types';
import { useEncoder } from '../../utils/datamatrix';
import { aztecPrinted, pdfPrinted } from '../../utils/twoDCodes';

interface Props { element: DesignElement; scale: number; }

// A box with a label, for a symbol that cannot be drawn (yet)
function Placeholder({ width, height, label, sub, warn }: { width: number; height: number; label: string; sub: string; warn?: boolean }) {
  return (
    <div
      style={{
        width,
        height,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        border: `2px dashed ${warn ? '#dc2626' : '#9ca3af'}`,
        background: warn ? 'rgba(220, 38, 38, 0.08)' : '#f9fafb',
        userSelect: 'none',
        overflow: 'hidden',
        textAlign: 'center',
        padding: 4,
        boxSizing: 'border-box',
      }}
    >
      <span style={{ fontSize: Math.max(10, Math.min(width, height) * 0.12), fontFamily: 'monospace', color: '#374151', wordBreak: 'break-all' }}>
        {label}
      </span>
      <span style={{ fontSize: Math.max(9, Math.min(width, height) * 0.09), color: warn ? '#dc2626' : '#9ca3af' }}>{sub}</span>
    </div>
  );
}

// One pixel per module, scaled up without smoothing: the modules stay square and sharp
function useSymbolCanvas(columns: number, rows: number, pixs: number[] | undefined) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !pixs) return;
    canvas.width = columns;
    canvas.height = rows;
    const context = canvas.getContext('2d');
    if (!context) return;
    const image = context.createImageData(columns, rows);
    pixs.forEach((dark, i) => {
      const shade = dark ? 0 : 255;
      image.data[i * 4] = shade;
      image.data[i * 4 + 1] = shade;
      image.data[i * 4 + 2] = shade;
      image.data[i * 4 + 3] = 255;
    });
    context.putImageData(image, 0, 0);
  }, [columns, rows, pixs]);
  return ref;
}

export function Pdf417Element({ element, scale }: Props) {
  const encoder = useEncoder();  // draws again when the encoder arrives
  // ElementRenderer has already put the sample values in place of {{variables}}
  const printed = pdfPrinted(element);
  const symbol = printed?.symbol ?? null;
  const ref = useSymbolCanvas(symbol?.modules ?? 0, symbol?.rows ?? 0, symbol?.pixs);
  const width = (printed?.width ?? element.width) * scale;
  const height = (printed?.height ?? element.height) * scale;

  if (encoder.failed) return <Placeholder width={width} height={height} label="PDF417" sub="!" warn />;
  if (element.dynamic && element.variableName) return <Placeholder width={width} height={height} label={`{{${element.variableName}}}`} sub="pdf417" />;
  if (printed && !printed.fits) return <Placeholder width={width} height={height} label="PDF417" sub="!" warn />;
  if (!symbol) return <Placeholder width={width} height={height} label="PDF417" sub="…" />;
  return <canvas ref={ref} style={{ width, height, display: 'block', imageRendering: 'pixelated' }} />;
}

export function AztecElement({ element, scale }: Props) {
  const encoder = useEncoder();
  const printed = aztecPrinted(element);
  const symbol = printed?.symbol ?? null;
  const ref = useSymbolCanvas(symbol?.modules ?? 0, symbol?.modules ?? 0, symbol?.pixs);
  const size = (printed?.size ?? element.width) * scale;

  if (encoder.failed) return <Placeholder width={size} height={size} label="Aztec" sub="!" warn />;
  if (element.dynamic && element.variableName) return <Placeholder width={size} height={size} label={`{{${element.variableName}}}`} sub="aztec" />;
  if (printed && !printed.fits) return <Placeholder width={size} height={size} label="Aztec" sub="!" warn />;
  if (!symbol) return <Placeholder width={size} height={size} label="Aztec" sub="…" />;
  return <canvas ref={ref} style={{ width: size, height: size, display: 'block', imageRendering: 'pixelated' }} />;
}
