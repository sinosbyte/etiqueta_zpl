import { DesignElement } from '../types';
import { extractVariables, substituteVariables } from './variables';

// A barcode/QR with its sample value in place of {{variables}}, so the screen
// draws real bars. Variables without a sample value stay as placeholders.
export function withSampleValue(element: DesignElement, samples: Record<string, string>): DesignElement {
  if (element.dynamic && element.variableName) {
    const sample = samples[element.variableName];
    return sample ? { ...element, dynamic: false, value: sample } : element;
  }
  if (!element.value || extractVariables(element.value).some(v => !samples[v])) return element;
  return { ...element, value: substituteVariables(element.value, samples) };
}
