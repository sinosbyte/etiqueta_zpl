import React, { useState } from 'react';
import { useT } from '../i18n';
import { LanguageSelect } from '../components/LanguageSelect';
import { useAccountStore } from '../store/useAccountStore';
import { isDirtyNow } from '../hooks/useUnsavedChanges';
import { requestLogout } from '../utils/logout';
import { toast } from '../store/useToastStore';

/**
 * What someone of a company whose access period is over sees instead of the application. The server refuses everything
 * else; this only says why. Nothing is cleared: if the date is extended, "check again" brings back the editor as it was.
 */
export function AccessExpiredPage() {
  const t = useT();
  const { me, recheckAccess } = useAccountStore();
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    const ok = await recheckAccess();
    setBusy(false);
    if (!ok) toast.info(t('expired.still'));
  };
  const text: React.CSSProperties = { fontSize: 13, color: 'var(--chrome-text-muted)', lineHeight: 1.6, marginBottom: 14 };
  return (
    <div style={{ minHeight: '100vh', background: 'var(--chrome-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, position: 'relative' }} data-testid="access-expired">
      <LanguageSelect style={{ position: 'absolute', top: 16, right: 16 }} />
      <div style={{ width: '100%', maxWidth: 420, background: 'var(--chrome-surface)', border: '1px solid var(--chrome-border)', borderRadius: 10, padding: 24 }}>
        <h1 style={{ fontSize: 17, fontWeight: 600, color: 'var(--chrome-text)', marginBottom: 6 }}>{t('expired.title')}</h1>
        {me && <p style={{ ...text, fontSize: 12, color: 'var(--chrome-text-faint)', marginBottom: 10 }}>{me.company.name} · {me.username}</p>}
        <p role="alert" style={text}>{t('api.accessExpired')}</p>
        <p style={text}>{t('expired.kept')}</p>
        {isDirtyNow() && <p style={{ ...text, color: 'var(--status-warning)' }} data-testid="access-expired-unsaved">{t('expired.unsaved')}</p>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="chrome-btn chrome-btn-ghost" style={{ fontSize: 12 }} onClick={() => void requestLogout()}>{t('toolbar.logout')}</button>
          <button type="button" className="chrome-btn chrome-btn-primary" style={{ fontSize: 12 }} onClick={() => void check()} disabled={busy} data-testid="access-recheck">
            {busy ? t('login.wait') : t('expired.check')}
          </button>
        </div>
      </div>
    </div>
  );
}
