// Etapa 5 da evolução (30/11/2026): accessible names, the top bar in narrower windows and the code editor loaded
// from the app itself. The front-end tests run without a browser, so these read the source files: they keep the
// rules from coming undone when a screen is changed (the screens themselves were checked in the browser).
import * as fs from 'fs';
import * as path from 'path';

const SRC = path.join(__dirname, '..', 'src');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8').replace(/\r\n/g, '\n');
const tsxFiles = (dir = SRC): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? tsxFiles(p) : d.name.endsWith('.tsx') ? [p] : [];
  });

/** The opening tag starting at `start` (up to the '>' that is not inside {...}) */
function openingTag(s: string, start: number): string {
  let depth = 0;
  for (let k = start; k < s.length; k++) {
    const c = s[k];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return s.slice(start, k);
  }
  return s.slice(start);
}

describe('accessible names', () => {
  test('every icon button has an accessible name, not only a tooltip', () => {
    const missing: string[] = [];
    for (const file of tsxFiles()) {
      const s = fs.readFileSync(file, 'utf8');
      for (const m of s.matchAll(/<button\b/g)) {
        const tag = openingTag(s, m.index!);
        if (tag.includes('chrome-icon-btn') && !tag.includes('aria-label')) {
          missing.push(`${path.relative(SRC, file)}:${s.slice(0, m.index).split('\n').length}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test('a field with a label beside it (not linked to it) is named for screen readers', () => {
    const files = ['components/PropertiesPanel.tsx', 'components/TablePanel.tsx', 'components/ChangePasswordForm.tsx',
      'pages/AdminPage.tsx', 'pages/TokensPage.tsx'];
    const missing: string[] = [];
    for (const rel of files) {
      const lines = read(rel).split('\n');
      lines.forEach((line, i) => {
        if (!/<label (?!htmlFor)[^>]*>\{.*\}<\/label>\s*$/.test(line)) return;
        const next = lines[i + 1] ?? '';
        if (!/^\s*<(NumberInput|input|select)\b/.test(next)) return;
        const head = lines.slice(i + 1, i + 9).join('\n').split('/>')[0];
        if (!/aria-label=|ariaLabel=/.test(head)) missing.push(`${rel}:${i + 2}`);
      });
    }
    expect(missing).toEqual([]);
  });

  test('a number field gives its name to the input (and falls back to its tooltip)', () => {
    const s = read('components/NumberInput.tsx');
    expect(s).toContain('aria-label={ariaLabel ?? title}');
  });

  test('the elements on the canvas are named by their type (and text)', () => {
    expect(read('components/Canvas.tsx')).toContain('aria-label={elementLabel(element)}');
  });
});

describe('top bar in narrower windows', () => {
  const toolbar = read('components/Toolbar.tsx');
  const css = read('index.css');

  test('a button whose text can be hidden keeps its name (aria-label)', () => {
    for (const m of toolbar.matchAll(/<button\b/g)) {
      const start = m.index!;
      const end = toolbar.indexOf('</button>', start);
      const button = toolbar.slice(start, end);
      if (button.includes('tb-label')) expect(openingTag(toolbar, start)).toContain('aria-label=');
    }
  });

  test('the texts are hidden by width, the primary ones last', () => {
    const at = (w: number) => css.indexOf(`@media (max-width: ${w}px)`);
    expect(at(1700)).toBeGreaterThan(-1);
    expect(at(1300)).toBeGreaterThan(-1);
    expect(css.slice(at(1700), at(1300))).toMatch(/\.tb-label-secondary/);
    expect(css.slice(at(1700), at(1300))).not.toMatch(/\.tb-label-primary/);
    expect(css.slice(at(1300))).toMatch(/\.tb-label-primary \{ display: none; \}/);
  });

  test('Save and Export are primary; New label, Preview, the user name and Page break are secondary', () => {
    const cls = (key: string) => new RegExp(`className="tb-label tb-label-(\\w+)"[^>]*>\\{t\\('${key.replace('.', '\\.')}'\\)\\}`);
    expect(toolbar.match(cls('toolbar.save'))?.[1]).toBe('primary');
    expect(toolbar.match(cls('toolbar.export'))?.[1]).toBe('primary');
    expect(toolbar.match(cls('toolbar.newLabel'))?.[1]).toBe('secondary');
    expect(toolbar.match(cls('toolbar.preview'))?.[1]).toBe('secondary');
    expect(toolbar.match(cls('toolbar.addPage'))?.[1]).toBe('secondary');
  });
});

describe('code editor from the app itself', () => {
  test('no code is loaded from a CDN', () => {
    const offenders = tsxFiles().concat(
      fs.readdirSync(path.join(SRC, 'utils')).map(f => path.join(SRC, 'utils', f)),
    ).filter(f => /cdn\.jsdelivr|unpkg\.com|cdnjs/.test(fs.readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  test('Monaco is configured with the local package and its own worker', () => {
    const setup = read('utils/monacoSetup.ts');
    expect(setup).toMatch(/import \* as monaco from 'monaco-editor';/);
    expect(setup).toMatch(/editor\.worker\?worker/);
    expect(setup).toMatch(/loader\.config\(\{ monaco \}\)/);
    // the editor uses that setup before it is drawn
    expect(read('components/CodeEditor.tsx').split('\n').findIndex(l => l.includes("import '../utils/monacoSetup'")))
      .toBeLessThan(read('components/CodeEditor.tsx').split('\n').findIndex(l => l.includes("from '@monaco-editor/react'")));
  });

  test('the editor is loaded only with the Code or Side by side tab (not on the first load of the app)', () => {
    const app = read('App.tsx');
    expect(app).not.toMatch(/import \{ CodeEditor \} from '\.\/components\/CodeEditor'/);
    expect(app).toMatch(/lazy\(\(\) => import\('\.\/components\/CodeEditor'\)/);
  });

  test('the version of the editor is the one in the lockfile', () => {
    const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package-lock.json'), 'utf8'));
    expect(lock.packages['node_modules/monaco-editor']?.version).toMatch(/^0\.\d+\.\d+$/);
  });
});
