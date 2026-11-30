import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';

// The code editor (Monaco) comes from the app itself, not from a CDN: the Code tab works without internet and does
// not depend on an outside server (Etapa 5, 30/11/2026). This module is loaded only with the Code tab, so the
// editor does not weigh on the first load of the app. ZPL needs only the editor's own worker.
(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

loader.config({ monaco });
