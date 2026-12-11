import React from 'react';
import { DesignElement } from '../types';
import { templateSamples } from '../utils/templateSamples';
import { withSampleValue } from '../utils/sampleValue';
import { TextElement } from './elements/TextElement';
import { BarcodeElement } from './elements/BarcodeElement';
import { I2of5Element } from './elements/I2of5Element';
import { LinearElement } from './elements/LinearElement';
import { QRCodeElement } from './elements/QRCodeElement';
import { DataMatrixElement } from './elements/DataMatrixElement';
import { AztecElement, Pdf417Element } from './elements/TwoDElement';
import { RectElement } from './elements/RectElement';
import { LineElement } from './elements/LineElement';
import { EllipseElement } from './elements/EllipseElement';
import { DiagonalElement } from './elements/DiagonalElement';
import { ImageElement } from './elements/ImageElement';

interface Props {
  elements: DesignElement[];
  labelWidth: number;   // dots
  labelHeight: number;  // dots
  scale: number;        // pixels per dot
}

function drawElement(element: DesignElement, scale: number, samples: Record<string, string>): React.ReactNode {
  if (element.type === 'barcode128' || element.type === 'barcodeI2of5' || element.type === 'barcode1d' || element.type === 'qrcode' || element.type === 'datamatrix' || element.type === 'pdf417' || element.type === 'aztec') {
    element = withSampleValue(element, samples);
  }
  switch (element.type) {
    case 'text': return <TextElement element={element} scale={scale} samples={samples} />;
    case 'barcode128': return <BarcodeElement element={element} scale={scale} />;
    case 'barcodeI2of5': return <I2of5Element element={element} scale={scale} />;
    case 'barcode1d': return <LinearElement element={element} scale={scale} />;
    case 'qrcode': return <QRCodeElement element={element} scale={scale} />;
    case 'datamatrix': return <DataMatrixElement element={element} scale={scale} />;
    case 'pdf417': return <Pdf417Element element={element} scale={scale} />;
    case 'aztec': return <AztecElement element={element} scale={scale} />;
    case 'rect': return <RectElement element={element} scale={scale} />;
    case 'line': return <LineElement element={element} scale={scale} />;
    case 'ellipse': return <EllipseElement element={element} scale={scale} />;
    case 'diagonal': return <DiagonalElement element={element} scale={scale} />;
    case 'image': return <ImageElement element={element} scale={scale} />;
    default: return null; // comment and raw fields are not drawn, as in the editor
  }
}

/**
 * A label drawn as the editor draws it, read-only: the same element components
 * placed at x/y (in dots) times the scale. It pictures templates, so the known
 * {{variables}} are shown with example values (see utils/templateSamples).
 */
export function LabelPreview({ elements, labelWidth, labelHeight, scale }: Props) {
  const samples = templateSamples(elements);
  return (
    <div style={{
      position: 'relative',
      width: Math.round(labelWidth * scale),
      height: Math.round(labelHeight * scale),
      background: '#fff',
      overflow: 'hidden',
      flexShrink: 0,
      userSelect: 'none',
    }}>
      {elements.map(element => (
        <div key={element.id} style={{ position: 'absolute', left: element.x * scale, top: element.y * scale }}>
          {drawElement(element, scale, samples)}
        </div>
      ))}
    </div>
  );
}
