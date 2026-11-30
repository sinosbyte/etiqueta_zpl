import React from 'react';
import { useT } from '../i18n';

/** Shown while the code editor is being loaded (the first time the Code tab is opened) */
export function CodeEditorLoading() {
  const t = useT();
  return (
    <div
      role="status"
      data-testid="code-editor-loading"
      style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: 'var(--chrome-text-muted)' }}
    >
      {t('code.loading')}
    </div>
  );
}
