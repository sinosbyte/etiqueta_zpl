import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageKey, useLangStore, useT } from '../i18n';
import { useAccountStore } from '../store/useAccountStore';
import { CompanySummary, listCompanies } from '../utils/accountClient';
import { canManageCompanies } from '../utils/admin';
import {
  AUDIT_GROUPS, AUDIT_PERIODS, AuditItem, AuditPeriod, auditDetail, auditIp, auditText, auditWhen, listAudit, periodFrom,
} from '../utils/audit';

const PAGE = 50;
const card: React.CSSProperties = { background: 'var(--chrome-surface)', border: '1px solid var(--chrome-border)', borderRadius: 8, padding: 16 };
const th: React.CSSProperties = { textAlign: 'left', fontSize: 11, fontWeight: 500, color: 'var(--chrome-text-faint)', padding: '6px 8px', borderBottom: '1px solid var(--chrome-border)' };
const td: React.CSSProperties = { fontSize: 13, color: 'var(--chrome-text)', padding: '8px', borderBottom: '1px solid var(--chrome-border)', verticalAlign: 'top' };
const label: React.CSSProperties = { fontSize: 12, color: 'var(--chrome-text-faint)', display: 'flex', gap: 6, alignItems: 'center' };

/**
 * The audit log (O6, etapa 2): who did what and when, newest first. A company administrator sees their company; a
 * Sinosbyte administrator chooses the platform or a client company, and of a client sees only what involves its
 * administrators and what the Sinosbyte did there (the server decides it).
 */
export function AuditPanel() {
  const t = useT();
  const lang = useLangStore(s => s.lang);
  const me = useAccountStore(s => s.me)!;
  const platform = canManageCompanies(me.role);
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
  const [companyId, setCompanyId] = useState<number>(me.company.id);
  const [period, setPeriod] = useState<AuditPeriod>('30d');
  const [action, setAction] = useState('');
  const [items, setItems] = useState<AuditItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(0);   // only the answer of the latest request is shown

  useEffect(() => { if (platform) listCompanies().then(setCompanies).catch(() => undefined); }, [platform]);

  const load = useCallback(async (offset: number) => {
    const id = ++request.current;
    setLoading(true);
    setError('');
    try {
      const r = await listAudit({
        companyId: platform ? companyId : undefined, from: periodFrom(period), action: action || undefined, limit: PAGE, offset,
      });
      if (id !== request.current) return;
      setItems(prev => (offset === 0 ? r.items : [...prev, ...r.items]));
      setTotal(r.total);
    } catch (e) {
      if (id === request.current) setError(e instanceof Error ? e.message : t('api.requestFailed'));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [platform, companyId, period, action]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { void load(0); }, [load]);

  const platformCompany = companyId === me.company.id && !!me.company.isPlatform;
  return (
    <>
      <div style={{ ...card, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }} data-testid="audit-filters">
        <span style={{ fontSize: 13, color: 'var(--chrome-text-muted)', flex: 1, minWidth: 240 }}>{t('audit.intro')}</span>
        {platform && (
          <label style={label}>
            {t('admin.company')}
            <select className="chrome-input" value={companyId} onChange={e => setCompanyId(Number(e.target.value))} data-testid="audit-company">
              {me.company.isPlatform && <option value={me.company.id}>{t('admin.platformCompany')}</option>}
              {companies.map(c => <option key={c.id} value={c.id}>{c.name}{c.active ? '' : ` (${t('admin.inactive')})`}</option>)}
            </select>
          </label>
        )}
        <label style={label}>
          {t('audit.period')}
          <select className="chrome-input" value={period} onChange={e => setPeriod(e.target.value as AuditPeriod)} data-testid="audit-period">
            {AUDIT_PERIODS.map(p => <option key={p} value={p}>{t(`audit.period.${p}` as MessageKey)}</option>)}
          </select>
        </label>
        <label style={label}>
          {t('audit.kind')}
          <select className="chrome-input" value={action} onChange={e => setAction(e.target.value)} data-testid="audit-action">
            <option value="">{t('audit.kind.all')}</option>
            {AUDIT_GROUPS.map(g => (
              <optgroup key={g.group} label={t(g.group)}>
                {g.actions.map(a => <option key={a} value={a}>{t(`audit.kind.${a}` as MessageKey)}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        {platform && !platformCompany && (
          <span style={{ width: '100%', fontSize: 12, color: 'var(--chrome-text-faint)' }} data-testid="audit-platform-scope">{t('audit.platformScope')}</span>
        )}
      </div>

      <div style={card}>
        {error && <div role="alert" style={{ fontSize: 13, color: 'var(--status-error)', marginBottom: 8 }}>{error}</div>}
        {!loading && !error && items.length === 0 && (
          <p style={{ fontSize: 13, color: 'var(--chrome-text-faint)', margin: 0 }} data-testid="audit-empty">{t('audit.empty')}</p>
        )}
        {items.length > 0 && (
          <table style={{ width: '100%', borderCollapse: 'collapse' }} data-testid="audit-table">
            <thead>
              <tr><th style={th}>{t('audit.when')}</th><th style={th}>{t('audit.what')}</th><th style={th}>{t('audit.ip')}</th></tr>
            </thead>
            <tbody>
              {items.map(item => {
                const detail = auditDetail(item, t);
                return (
                  <tr key={item.id} data-testid="audit-row">
                    <td style={{ ...td, whiteSpace: 'nowrap', color: 'var(--chrome-text-muted)' }}>{auditWhen(item.at, lang)}</td>
                    <td style={td}>
                      {auditText(item, t)}
                      {detail && <div style={{ fontSize: 11, color: 'var(--chrome-text-faint)', marginTop: 2 }}>{detail}</div>}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap', fontSize: 12, color: 'var(--chrome-text-faint)' }}>{auditIp(item.ip)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: items.length > 0 ? 12 : 0 }}>
          {items.length > 0 && (
            <span style={{ fontSize: 12, color: 'var(--chrome-text-faint)' }} data-testid="audit-count">{t('audit.showing', { n: items.length, total })}</span>
          )}
          {items.length < total && (
            <button type="button" className="chrome-btn chrome-btn-ghost" style={{ fontSize: 12 }} disabled={loading} onClick={() => void load(items.length)} data-testid="audit-more">
              {t('designs.loadMore')}
            </button>
          )}
          {loading && <span style={{ fontSize: 12, color: 'var(--chrome-text-faint)' }}>{t('login.wait')}</span>}
        </div>
      </div>
    </>
  );
}
