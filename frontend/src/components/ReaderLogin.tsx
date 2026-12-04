import { notify, useFeedbackState } from '../../../shared/notifications';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import type { User } from '../../../shared/library-api';
import { useI18n } from '../../../shared/i18n';
import { Icon } from '../../../shared/Icon';
import { ReaderError, readerRequest, useReader } from '../reader-session';
import '../styles/reader.css';

export default function ReaderLogin() {
  const { t } = useI18n(); const { user, setUser } = useReader(); const navigate = useNavigate();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [step, setStep] = useState<'email' | 'password' | 'sent'>('email');
  const [busy, setBusy] = useState(false); const [error, setError] = useFeedbackState();
  if (user) return <Navigate to="/account" replace />;
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setError(null);
    try {
      if (step === 'email') {
        const result = await readerRequest<{ status: string }>('/access', { email });
        setStep(result.status === 'password_required' ? 'password' : 'sent');
        if(result.status !== 'password_required') notify.success('We sent a password setup link to your registered email. It expires in 24 hours.');
      } else {
        const result = await readerRequest<{ user: User }>('/login', { email, password });
        notify.success('Signed in successfully.');setUser(result.user); setPassword(''); navigate('/account', { replace: true });
      }
    } catch (err) {
      const code = err instanceof ReaderError ? err.code : '';
      setError(code === 'not_registered' ? 'This email is not registered. Ask your librarian to create an account.'
        : code === 'email_unavailable' ? 'Setup email could not be sent. Please contact the librarian.'
        : code === 'rate_limited' ? 'Please check your email or wait one minute before trying again.'
        : code === 'account_conflict' ? 'Your account needs attention. Please contact the librarian.'
        : step === 'password' && code === 'unauthenticated' ? 'Incorrect email or password.'
        : 'Account service is unavailable. Please try again.');
    } finally { setBusy(false); }
  }
  return <section className="reader-page"><div className="reader-auth-card">
    <span className="reader-symbol"><Icon name="users" size={26} /></span>
    <p className="reader-eyebrow">OXUS UNIVERSITY LIBRARY</p>
    <h1>{t('Reader sign-in')}</h1>
    <p className="text-muted">{t('Your librarian creates your account. Use your registered email to continue.')}</p>
    {step === 'sent' ? <div role="status" className="alert alert-success">
      <h2 className="h5">{t('Check your email')}</h2>
      <p>{t('We sent a password setup link to your registered email. It expires in 24 hours.')}</p>
      <strong className="reader-email">{email}</strong>
    </div> : <form onSubmit={submit}>
      <label htmlFor="reader-email" className="form-label">{t('Email')}</label>
      <input id="reader-email" type="email" className="form-control" autoComplete="username" required maxLength={254}
        value={email} readOnly={step === 'password'} disabled={busy} onChange={e => setEmail(e.target.value)} />
      {step === 'password' && <><label htmlFor="reader-password" className="form-label mt-3">{t('Password')}</label>
        <input id="reader-password" type="password" className="form-control" autoComplete="current-password" required
          value={password} disabled={busy} onChange={e => setPassword(e.target.value)} /></>}
      {error && <p role="alert" className="alert alert-danger mt-3">{t(error)}</p>}
      <button className="btn btn-primary w-100 mt-4" disabled={busy}>{busy ? t('Please wait…') : t(step === 'email' ? 'Continue' : 'Sign in')}</button>
    </form>}
    {step !== 'email' && <button className="btn btn-link mt-3 px-0" disabled={busy} onClick={() => { setStep('email'); setPassword(''); setError(null); }}>{t('Use another email')}</button>}
    <p className="reader-help">{t('First visit? Continuing with your email sends a secure password setup link if needed.')}</p>
    <Link to="/">{t('Back to catalog')}</Link>
  </div></section>;
}
