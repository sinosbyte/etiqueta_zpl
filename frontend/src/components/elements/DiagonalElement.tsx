import React from 'react';
import { DesignElement } from '../../types';
import { diagonalThickness } from '../../utils/diagonal';

interface Props { element: DesignElement; scale: number; }

// A diagonal line (^GD): a stroke from one corner of its box to the opposite one, `thickness` wide across (the
// printer adds the thickness to the width, so the box of the element is what is drawn). With ^FR the stroke
// is white blended with "difference".
export function DiagonalElement({ element, scale }: Props) {
  const w = element.width * scale;
  const h = element.height * scale;
  const t = diagonalThickness(element) * scale;
  const points = element.diagonal === 'R'
    ? `0,${h} ${t},${h} ${w},0 ${w - t},0`
    : `0,0 ${t},0 ${w},${h} ${w - t},${h}`;
  return (
    <svg
      width={w}
      height={h}
      style={{ display: 'block', overflow: 'visible', mixBlendMode: element.reversed ? 'difference' : undefined }}
      aria-hidden="true"
    >
      <polygon points={points} fill={element.reversed || element.color === 'W' ? 'white' : 'black'} />
    </svg>
  );
}
