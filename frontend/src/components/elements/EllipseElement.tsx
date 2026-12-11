import React from 'react';
import { DesignElement } from '../../types';

interface Props { element: DesignElement; scale: number; }

// An ellipse (^GE) or a circle (^GC, when both sides are equal): the box is the outer edge and the border grows
// inward, as the printer draws it. With ^FR the shape is white blended with "difference", as for a box.
export function EllipseElement({ element, scale }: Props) {
  const filled = element.filled ?? false;
  const lineColor = element.color === 'W' ? 'white' : 'black';
  const base: React.CSSProperties = {
    width: element.width * scale,
    height: element.height * scale,
    borderRadius: '50%',
    boxSizing: 'border-box',
  };

  if (filled && element.reversed) {
    return <div style={{ ...base, background: 'white', border: 'none', mixBlendMode: 'difference' }} />;
  }
  return (
    <div style={{
      ...base,
      background: filled ? lineColor : 'transparent',
      border: filled ? 'none' : `${Math.min(element.thickness ?? 8, Math.min(element.width, element.height) / 2) * scale}px solid ${lineColor}`,
    }} />
  );
}
