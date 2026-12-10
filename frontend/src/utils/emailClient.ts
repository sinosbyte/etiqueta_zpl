import { useEffect, useState } from 'react';
import { API_BASE, limitMessage } from './authClient';
import { apiFetch } from './apiClient';
import { useLangStore } from '../i18n';

// The e-mail links (O3, etapa 2): ask for a recovery link, create the new password, confirm the e-mail.
// The server only sends e-mail when it is set up for it; until then none of these screens is offered.

let featuresAnswer: Promise<boolean> | null = null;

/** Whether the server can send e-mail. A failed check is not remembered, so the next screen asks again. */
export function emailFeatures(): Promise<boolean> {
  if (!featuresAnswer) {
    featuresAnswer = fetch(`${API_BASE}/api/auth/email-features`)
      .then(r => (r.ok ? r.json() : { enabled: false }))
      .then(d => d?.enabled === true)
      .catch(() => { featuresAnswer = null; return false; });
  }
  return featuresAnswer;
}

/** false until the server says e-mail is on (so nothing flashes on and off) */
export function useEmailEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let alive = true;
    void emailFeatures().then(v => { if (alive) setEnabled(v); });
    return () => { alive = false; };
  }, []);
  return enabled;
}

/** A call without a session (the link's own secret is the proof); the error text is the one on screen */
async function publicPost(path: string, body: unknown): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.ok) return;
  const data = await res.json().catch(() => ({}));
  throw new Error(limitMessage(res, data.error, 'api.emailRequestFailed'));
}

const lang = () => useLangStore.getState().lang;

/** The server answers the same whether or not the e-mail is known */
export const requestPasswordReset = (email: string) => publicPost('/api/auth/forgot-password', { email: email.trim().toLowerCase(), lang: lang() });

export const resetPasswordWithLink = (token: string, newPassword: string) => publicPost('/api/auth/reset-password', { token, newPassword });

// A confirmation link works once: the same screen asking twice (React runs effects twice in development) must not burn it
const confirmations = new Map<string, Promise<void>>();
export function confirmEmailWithLink(token: string): Promise<void> {
  let p = confirmations.get(token);
  if (!p) { p = publicPost('/api/auth/confirm-email', { token }); confirmations.set(token, p); }
  return p;
}

/** Asks for another confirmation link for the own e-mail (needs a session) */
export const resendConfirmation = () =>
  apiFetch<{ ok: true }>('/api/me/email-verification', { method: 'POST', body: JSON.stringify({ lang: lang() }) });

/** The secret of the link is in the #fragment (it never goes to the server in an address); it is removed from the address bar once read */
export function takeLinkToken(): string {
  const path = window.location.pathname;
  const m = /(?:^|[#&])token=([A-Za-z0-9_-]+)/.exec(window.location.hash);
  if (window.location.hash) window.history.replaceState(null, '', path);
  // React may build the screen twice (development): the second read must still see the secret the first one took
  if (m) taken = { path, token: m[1] };
  return taken.path === path ? taken.token : '';
}
let taken: { path: string; token: string } = { path: '', token: '' };
