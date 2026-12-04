import { DesignElement, displayValue } from '../types';
import { extractVariables } from './variables';

// Example values for the pictures of the templates. A {{NAME}} is much wider than what gets printed in its place,
// so a picture drawn with the names showed text leaving the label. These are only for the screen: the template, its
// ZPL and what the SAP prints are untouched. The names are those of the ready-made templates (all made-up data).
const SAMPLES: Record<string, string> = {
  CAIXAS: '48', CIDADE: 'CAXIAS DO SUL', CODIGO: 'PRD-00123', CODIGO_BARRAS: '7891234567895', DATA: '05/11/2026',
  DESCRICAO: 'PARAFUSO M8 X 40 ZINCADO', DESTINATARIO: 'EMPRESA DESTINO EXEMPLO S.A.', DESTINO: 'DEPOSITO CENTRAL',
  DOCUMENTO: '5000012345', ENDERECO: 'A12.03.02', FABRICACAO: '01/10/2026',
  FORNECEDOR: 'FORNECEDOR EXEMPLO INDUSTRIA E COMERCIO LTDA', HU: '100000123456', INSPETOR: 'MARIA SOUZA',
  LINHA: 'LINHA 03', LOCAL: 'SALA 12 - TI', LOTE: 'L240815', MATERIAL: '100234567',
  MOTIVO: 'PRODUTO AVARIADO NO TRANSPORTE', NF: '123456', OBSERVACAO: 'LIBERADO PARA USO SEM RESTRICOES',
  OP: '100004567890', OPERADOR: 'JOAO SILVA', ORIGEM: 'DEPOSITO 01', PATRIMONIO: 'PAT-004521', PEDIDO: '4500012345',
  PESO: '18,40', QR: 'MAT=100234567;LOTE=L240815', QTD: '1.250', REMESSA: '80012345', RESPONSAVEL: 'CARLOS PEREIRA',
  SSCC: '007891234500000012', STATUS: 'APROVADO', TOTAL: '5', TRANSPORTADORA: 'TRANSPORTES EXEMPLO', TURNO: 'A',
  UC: '00123456789012345678', UF: 'RS', UN: 'PC', VALIDADE: '01/10/2027', VOLUME: '2',
};

/**
 * The example values for the variables these elements use, keyed by the name as written in them (the match ignores
 * upper/lower case). A variable without an example is left out, so it keeps showing its {{name}}.
 */
export function templateSamples(elements: DesignElement[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const el of elements) {
    for (const name of extractVariables(`${displayValue(el) ?? ''} ${el.value ?? ''}`)) {
      const sample = SAMPLES[name.toUpperCase()];
      if (sample) out[name] = sample;
    }
  }
  return out;
}
