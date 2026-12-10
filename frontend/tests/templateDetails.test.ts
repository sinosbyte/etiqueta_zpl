// F1: edit the name, description and category of an existing template. What is sent must never carry the label
// (so the data can be changed without touching the ZPL), and the words exist in both languages.

/* eslint-disable @typescript-eslint/no-explicit-any */
const apiFetch = jest.fn().mockResolvedValue({ id: 7 });
jest.mock('../src/utils/apiClient', () => ({ apiFetch }));

import { apiUpdateTemplateDetails } from '../src/utils/templatesClient';
import { en } from '../src/i18n/en';
import { ptBR } from '../src/i18n/pt-BR';

describe('template data', () => {
  test('only name, description and category go to the server, by PATCH', async () => {
    await apiUpdateTemplateDetails(7, { name: 'Novo nome', description: 'Nova descrição', category: 'estoque' });
    const [path, init] = apiFetch.mock.calls[0];
    expect(path).toBe('/api/templates/7');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({ name: 'Novo nome', description: 'Nova descrição', category: 'estoque' });
  });

  test('the new texts exist in both languages', () => {
    const keys = Object.keys(en).filter(k => k.startsWith('templates.details'));
    expect(keys.length).toBe(5);
    for (const k of keys) expect((ptBR as any)[k]).toBeTruthy();
  });
});
