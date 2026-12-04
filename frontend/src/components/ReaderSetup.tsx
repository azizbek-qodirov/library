import { notify, useFeedbackState } from '../../../shared/notifications';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../../shared/i18n';
import { Icon } from '../../../shared/Icon';
import { ReaderError, readerRequest } from '../reader-session';
import '../styles/reader.css';

export default function ReaderSetup() {
  const { t } = useI18n();
  const [token, setToken] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') || '');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);
  const [error, setError] = useFeedbackState();
  useEffect(() => {
    if (done) return;
    // Keep the token in memory only; remove it from browser history and copied URLs.
    window.history.replaceState(window.history.state, '', window.location.pathname);
    const controller = new AbortController();
    if (!token) { setError('This setup link is invalid or expired. Request a new link from the sign-in page.'); setLoading(false); return; }
    readerRequest<{ email: string }>('/setup/check', { token }, controller.signal)
      .then(result => setEmail(result.email))
      .catch(err => { if (err.name !== 'AbortError') setError('This setup link is invalid or expired. Request a new link from the sign-in page.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, done, setError]);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return; setError(null);
    if (Array.from(password).length < 12 || new TextEncoder().encode(password).length > 72) { setError('Use at least 12 characters and no more than 72 bytes for your password.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try { await readerRequest('/setup/password', { token, password }); notify.success('Your password is set. You can now sign in.');setDone(true); setPassword(''); setConfirm(''); setToken(''); }
    catch (err) { setError(err instanceof ReaderError && err.code === 'unauthenticated' ? 'This setup link is invalid or expired. Request a new link from the sign-in page.' : 'Account service is unavailable. Please try again.'); }
    finally { setBusy(false); }
  }
  return <section className="reader-page"><div className="reader-auth-card">
    <span className="reader-symbol"><Icon name="lock" size={26} /></span>
    <p className="reader-eyebrow">OXUS UNIVERSITY LIBRARY</p><h1>{t('Set your password')}</h1>
    {done ? <div role="status"><p className="alert alert-success">{t('Your password is set. You can now sign in.')}</p><Link className="btn btn-primary w-100" to="/login">{t('Sign in')}</Link></div>
      : loading ? <p role="status">{t('Checking your setup link…')}</p> : <>
        <p className="text-muted">{t('Choose a password for your librarian-created account.')}</p>
        {error && <p className="alert alert-danger" role="alert">{t(error)}</p>}
        {email && <form onSubmit={submit}>
          <label className="form-label" htmlFor="setup-email">{t('Email')}</label>
          <input id="setup-email" className="form-control" type="email" value={email} readOnly autoComplete="username" />
          <label className="form-label mt-3" htmlFor="setup-password">{t('New password')}</label>
          <input id="setup-password" className="form-control" type="password" autoComplete="new-password" required value={password} onChange={e => setPassword(e.target.value)} disabled={busy} />
          <p className="form-text">{t('Use at least 12 characters and no more than 72 bytes for your password.')}</p>
          <label className="form-label mt-2" htmlFor="setup-confirm">{t('Confirm password')}</label>
          <input id="setup-confirm" className="form-control" type="password" autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} disabled={busy} />
          <button className="btn btn-primary w-100 mt-4" disabled={busy}>{t(busy ? 'Please wait…' : 'Save password')}</button>
        </form>}
        <Link className="d-inline-block mt-3" to="/login">{t('Back to sign-in')}</Link>
      </>}
  </div></section>;
}
