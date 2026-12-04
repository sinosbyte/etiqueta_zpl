import React, { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { CompanySummary, updateCompany } from '../utils/accountClient';
import { blocksNow, formatDay, maskDay, parseDay } from '../utils/companyAccess';

/** The last day of access of a client company: set, change or remove it (Sinosbyte administrators; the server checks) */
export function AccessExpiryDialog({ company, onClose, onSaved }: { company: CompanySummary; onClose(): void; onSaved(): void }) {
  const t = useT();
  const [text, setText] = useState(formatDay(company.accessExpiresOn));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const day = parseDay(text);
  const past = !!day && blocksNow(day);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const save = async (value: string | null) => {
    setBusy(true);
    setError('');
    try {
      await updateCompany(company.id, { accessExpiresOn: value });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('api.requestFailed'));
      setBusy(false);
    }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!day) { setError(t('admin.access.invalid')); return; }
    void save(day);
  };

  return (
    <div className="modal-overlay" onClick={() => { if (!busy) onClose(); }}>
      <form className="modal-card" role="dialog" aria-modal="true" aria-labelledby="access-title" onSubmit={submit} noValidate
        onClick={e => e.stopPropagation()} style={{ width: 440, display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="access-dialog">
        <h2 id="access-title" style={{ fontSize: 14, fontWeight: 600, color: 'var(--chrome-text)', margin: 0 }}>{t('admin.access.title')} — {company.name}</h2>
        <p style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--chrome-text-muted)', margin: 0 }}>{t('admin.access.help')}</p>
        <label htmlFor="access-date" style={{ fontSize: 12, color: 'var(--chrome-text-muted)' }}>{t('admin.access.field')}</label>
        <input id="access-date" className="chrome-input" autoFocus autoComplete="off" inputMode="numeric" placeholder={t('admin.access.placeholder')}
          maxLength={10} value={text} onChange={e => { setText(maskDay(e.target.value)); setError(''); }} data-testid="access-date" />
        {past && <div style={{ fontSize: 12, color: 'var(--status-warning)' }} data-testid="access-past">{t('admin.access.pastWarning')}</div>}
        {error && <div role="alert" style={{ fontSize: 12, color: 'var(--status-error)' }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {company.accessExpiresOn && (
            <button type="button" className="chrome-btn chrome-btn-ghost" onClick={() => void save(null)} disabled={busy} data-testid="access-remove">{t('admin.access.remove')}</button>
          )}
          <div style={{ flex: 1 }} />
          <button type="button" className="chrome-btn chrome-btn-ghost" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button type="submit" className={past ? 'chrome-btn chrome-btn-danger' : 'chrome-btn chrome-btn-primary'} disabled={!day || busy} data-testid="access-save">
            {past ? t('admin.access.saveAndBlock') : t('admin.save')}
          </button>
        </div>
      </form>
    </div>
  );
}
