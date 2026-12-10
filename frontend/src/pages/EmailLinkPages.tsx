import React, { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { navigate } from '../utils/navigation';
import { AuthShell, AuthError, authLabel } from './LoginPage';
import { useAuthStore } from '../store/useAuthStore';
import { useAccountStore } from '../store/useAccountStore';
import {
  useEmailEnabled, requestPasswordReset, resetPasswordWithLink, confirmEmailWithLink, takeLinkToken,
} from '../utils/emailClient';

const linkStyle: React.CSSProperties = { color: 'var(--accent)', fontWeight: 500 };
const footer: React.CSSProperties = { borderTop: '1px solid var(--chrome-border)', margin: '14px 0 0', paddingTop: 12, textAlign: 'center', fontSize: 12 };

function Notice({ text, testId }: { text: string; testId: string }) {
  return (
    <div role="status" data-testid={testId} style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--chrome-text)', background: 'var(--chrome-elevated)', border: '1px solid var(--chrome-border)', borderRadius: 5, padding: '9px 11px' }}>
      {text}
    </div>
  );
}

/** Asks for the link that creates a new password. The answer is the same whether or not the e-mail is known. */
export function ForgotPasswordPage() {
  const t = useT();
  const enabled = useEmailEnabled();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.title'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell subtitle={t('forgot.subtitle')}>
      {sent ? <Notice text={t('forgot.sent')} testId="forgot-sent" /> : (
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="forgot-form">
          <p style={{ fontSize: 12, color: 'var(--chrome-text-muted)', lineHeight: 1.5, margin: 0 }}>{t(enabled ? 'forgot.help' : 'forgot.unavailable')}</p>
          {enabled && (
            <>
              <div>
                <label htmlFor="forgot-email" style={authLabel}>{t('forgot.email')}</label>
                <input id="forgot-email" className="chrome-input" type="email" autoComplete="email" autoFocus required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} />
              </div>
              {error && <AuthError text={error} />}
              <button type="submit" disabled={loading} className="chrome-btn chrome-btn-primary" style={{ justifyContent: 'center', padding: '9px 0', fontSize: 13, opacity: loading ? 0.7 : 1 }}>
                {loading ? t('login.wait') : t('forgot.submit')}
              </button>
            </>
          )}
        </form>
      )}
      <div style={footer}>
        <a href="/" data-testid="back-to-login" onClick={e => { e.preventDefault(); navigate('designer'); }} style={linkStyle}>{t('forgot.back')}</a>
      </div>
    </AuthShell>
  );
}

/** Opened from the e-mail: the new password, twice. The link's secret comes in the address fragment. */
export function ResetPasswordPage() {
  const t = useT();
  const [token] = useState(takeLinkToken);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  // The link no longer works: the way to ask for a new one comes with the message
  const [linkFailed, setLinkFailed] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8 || password.length > 72) { setError(t('signup.problem.password')); return; }
    if (password !== confirm) { setError(t('signup.problem.confirm')); return; }
    setError('');
    setLoading(true);
    try {
      await resetPasswordWithLink(token, password);
      setPassword(''); setConfirm('');
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.title'));
      setLinkFailed(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell subtitle={t('reset.subtitle')}>
      {done ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Notice text={t('reset.done')} testId="reset-done" />
          <button type="button" onClick={() => navigate('designer')} className="chrome-btn chrome-btn-primary" style={{ justifyContent: 'center', padding: '9px 0', fontSize: 13 }}>
            {t('login.signIn')}
          </button>
        </div>
      ) : !token ? (
        <AuthError text={t('reset.noToken')} />
      ) : (
        <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="reset-form">
          <div>
            <label htmlFor="reset-password" style={authLabel}>{t('reset.new')}</label>
            <input id="reset-password" className="chrome-input" type="password" autoComplete="new-password" autoFocus maxLength={72} value={password} onChange={e => setPassword(e.target.value)} />
            <div style={{ fontSize: 10, color: 'var(--chrome-text-faint)', marginTop: 4 }}>{t('signup.passwordHint')}</div>
          </div>
          <div>
            <label htmlFor="reset-confirm" style={authLabel}>{t('reset.confirm')}</label>
            <input id="reset-confirm" className="chrome-input" type="password" autoComplete="new-password" maxLength={72} value={confirm} onChange={e => setConfirm(e.target.value)} />
          </div>
          {error && <AuthError text={error} />}
          <button type="submit" disabled={loading} className="chrome-btn chrome-btn-primary" style={{ justifyContent: 'center', padding: '9px 0', fontSize: 13, opacity: loading ? 0.7 : 1 }}>
            {loading ? t('login.wait') : t('reset.submit')}
          </button>
        </form>
      )}
      {(!token || linkFailed) && !done && (
        <div style={footer}>
          <a href="/esqueci-senha" data-testid="ask-new-link" onClick={e => { e.preventDefault(); navigate('forgot-password'); }} style={linkStyle}>{t('reset.askNew')}</a>
        </div>
      )}
    </AuthShell>
  );
}

/** Opened from the e-mail: confirms the e-mail as soon as it opens (the link's secret comes in the address fragment). */
export function ConfirmEmailPage() {
  const t = useT();
  const signedIn = useAuthStore(s => !!s.token);
  const [token] = useState(takeLinkToken);
  const [state, setState] = useState<'working' | 'done' | 'failed'>(token ? 'working' : 'failed');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) return;
    let alive = true;
    confirmEmailWithLink(token).then(
      () => {
        if (!alive) return;
        setState('done');
        // Someone already signed in sees the confirmed state in My account
        if (useAuthStore.getState().token) void useAccountStore.getState().load();
      },
      err => { if (alive) { setState('failed'); setMessage(err instanceof Error ? err.message : ''); } },
    );
    return () => { alive = false; };
  }, [token]);

  return (
    <AuthShell subtitle={t('confirm.subtitle')}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid={`confirm-${state}`}>
        {state === 'working' && <Notice text={t('confirm.working')} testId="confirm-working" />}
        {state === 'done' && <Notice text={t('confirm.done')} testId="confirm-done-text" />}
        {state === 'failed' && <AuthError text={!token ? t('confirm.noToken') : message || t('confirm.failed')} />}
        {state === 'failed' && !!token && <p style={{ fontSize: 12, color: 'var(--chrome-text-muted)', lineHeight: 1.5, margin: 0 }}>{t('confirm.failed')}</p>}
        {state !== 'working' && (
          <button type="button" onClick={() => navigate('designer')} className="chrome-btn chrome-btn-primary" style={{ justifyContent: 'center', padding: '9px 0', fontSize: 13 }}>
            {signedIn ? t('common.continue') : t('login.signIn')}
          </button>
        )}
      </div>
    </AuthShell>
  );
}
