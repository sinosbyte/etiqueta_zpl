jest.mock('../src/utils/authClient', () => ({ API_BASE: '', getToken: () => null, saveToken: jest.fn(), triggerOn401: jest.fn(), refreshAccessToken: jest.fn(async () => null) }));
jest.mock('../src/utils/zplClient', () => ({ generateZpl: jest.fn(async () => 'ZPL'), parseZpl: jest.fn(), previewBlob: jest.fn(), expandZpl: jest.fn() }));

import { readFileSync } from 'fs';
import { join } from 'path';
import { useDesignerStore } from '../src/store/useDesignerStore';
import { diagonalThickness } from '../src/utils/diagonal';
import { layerList } from '../src/utils/layers';
import { DesignElement } from '../src/types';
import { en } from '../src/i18n/en';
import { ptBR } from '../src/i18n/pt-BR';

const diag = (width: number, thickness?: number): DesignElement => ({ id: 'd', type: 'diagonal', x: 0, y: 0, width, height: 100, thickness });

describe('formas: elipse, círculo e linha diagonal', () => {
  it('a espessura da diagonal é a mesma que o gerador escreve (cabe 3 pontos de largura)', () => {
    expect(diagonalThickness(diag(158))).toBe(8);          // padrão
    expect(diagonalThickness(diag(158, 4))).toBe(4);
    expect(diagonalThickness(diag(20, 99))).toBe(17);      // 20 - 3
    expect(diagonalThickness(diag(2, 5))).toBe(1);         // nunca zero
  });

  it('a paleta cria elipse, círculo (lados iguais) e diagonal', () => {
    const add = (...args: Parameters<ReturnType<typeof useDesignerStore.getState>['addElement']>) => {
      const id = useDesignerStore.getState().addElement(...args);
      return useDesignerStore.getState().elements.find(e => e.id === id);
    };
    expect(add('ellipse', 50, 50)).toMatchObject({ type: 'ellipse', width: 200, height: 100 });
    expect(add('ellipse', 50, 50, { width: 100, height: 100 })).toMatchObject({ type: 'ellipse', width: 100, height: 100 });
    expect(add('diagonal', 50, 50)).toMatchObject({ type: 'diagonal', width: 158, height: 100 });
  });

  it('aparecem nas camadas com o nome do tipo', () => {
    const layers = layerList([
      { id: 'a', type: 'ellipse', x: 0, y: 0, width: 50, height: 50 },
      diag(100),
    ]);
    expect(layers.map(l => l.typeKey)).toEqual(['element.diagonal', 'element.ellipse']);
  });

  it('os textos novos existem nos dois idiomas', () => {
    for (const key of ['element.ellipse', 'element.circle', 'element.diagonal', 'panel.thickness', 'panel.lean', 'panel.leanRising', 'panel.leanFalling'] as const) {
      expect(en[key]).toBeTruthy();
      expect(ptBR[key]).toBeTruthy();
    }
  });

  it('o canvas e as miniaturas desenham os dois tipos', () => {
    for (const file of ['Canvas.tsx', 'LabelPreview.tsx']) {
      const src = readFileSync(join(__dirname, '../src/components', file), 'utf8');
      expect(src).toContain("case 'ellipse'");
      expect(src).toContain("case 'diagonal'");
    }
  });
});
