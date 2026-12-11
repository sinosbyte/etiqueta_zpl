import React from 'react';
import { useUnitStore } from '../store/useUnitStore';
import { rulerTicks } from '../utils/rulers';

/** Room the rulers take outside the label: above it and to its left. */
export const RULER_THICKNESS = 20;

const TEXT = { fontSize: 9, fill: 'var(--chrome-text-muted)', fontFamily: 'inherit', fontVariantNumeric: 'tabular-nums' } as const;

/**
 * The rulers of one label: along its top edge and its left edge, zero at the label's corner, in the unit
 * the fields show. Drawn outside the label (it hides what overflows) and never take the pointer.
 */
export function Rulers({ width, height, zoom }: { width: number; height: number; zoom: number }) {
  const unit = useUnitStore(s => s.unit);
  const across = rulerTicks(width, zoom, unit);
  const down = rulerTicks(height, zoom, unit);
  const T = RULER_THICKNESS;
  const frame = { position: 'absolute', pointerEvents: 'none', background: 'var(--chrome-surface)', borderColor: 'var(--chrome-border)' } as const;
  const line = { stroke: 'var(--chrome-text-faint)', strokeWidth: 1 } as const;

  return (
    <>
      <svg
        data-testid="ruler-top"
        aria-hidden="true"
        width={width * zoom}
        height={T}
        style={{ ...frame, left: 0, top: -T, borderBottom: '1px solid var(--chrome-border)' }}
      >
        {across.map(k => (
          <g key={k.at}>
            <line x1={k.at * zoom + 0.5} x2={k.at * zoom + 0.5} y1={k.major ? 4 : 12} y2={T} {...line} />
            {k.label !== undefined && <text x={k.at * zoom + 3} y={10} {...TEXT}>{k.label}</text>}
          </g>
        ))}
      </svg>
      <svg
        data-testid="ruler-left"
        aria-hidden="true"
        width={T}
        height={height * zoom}
        style={{ ...frame, left: -T, top: 0, borderRight: '1px solid var(--chrome-border)' }}
      >
        {down.map(k => (
          <g key={k.at}>
            <line y1={k.at * zoom + 0.5} y2={k.at * zoom + 0.5} x1={k.major ? 4 : 12} x2={T} {...line} />
            {k.label !== undefined && (
              <text transform={`translate(10 ${k.at * zoom + 3}) rotate(90)`} {...TEXT}>{k.label}</text>
            )}
          </g>
        ))}
      </svg>
    </>
  );
}
