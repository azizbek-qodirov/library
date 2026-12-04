import { useNotice, notify } from '../../../shared/notifications';
import { libraryToday } from '../../../shared/dates';
import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useI18n } from '../../../shared/i18n';
import type { Borrowing } from '../../../shared/library-api';
import { readerRequest, ReaderError, useReader } from '../reader-session';
import '../styles/reader.css';

export default function ReaderAccount() {
  const { t, locale } = useI18n(); const { user, setUser, loading } = useReader();
  const [loans, setLoans] = useState<Borrowing[]>([]); const [page, setPage] = useState(1); const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(true); const [error, setError] = useState(false); const [signingOut, setSigningOut] = useState(false);
  useNotice(error && 'Account service is unavailable. Please try again.');
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController(); setBusy(true); setError(false);
    readerRequest<{ borrowings?: Borrowing[]; total_count?: number }>(`/loans?limit=20&offset=${(page - 1) * 20}`, undefined, controller.signal)
      .then(result => { setLoans(result.borrowings || []); setTotal(result.total_count || 0); })
      .catch(err => { if (err.name === 'AbortError') return; if (err instanceof ReaderError && err.code === 'unauthenticated') setUser(null); else setError(true); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [user, page, setUser]);
  if (loading) return <section className="reader-page"><p role="status">{t('Loading…')}</p></section>;
  if (!user) return <Navigate to="/login" replace />;
  async function logout() {
    setSigningOut(true); setError(false);
    try { await readerRequest('/logout', {}); setUser(null);notify.info('Signed out successfully.'); } catch { setError(true); } finally { setSigningOut(false); }
  }
  return <section className="reader-page reader-account container">
    <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4"><div><p className="reader-eyebrow">{t('My account')}</p><h1>{user.full_name}</h1></div>
      <button className="btn btn-outline-primary" disabled={signingOut} onClick={logout}>{t('Sign out')}</button></div>
    <div className="reader-profile card mb-4"><div className="card-body">
      <h2 className="h5">{t('Personal information')}</h2><p className="text-muted">{t('Only your librarian can change this information. Contact the library to request a correction.')}</p>
      <dl className="reader-profile-fields">
        {[[t('Full Name *').replace(' *', ''), user.full_name], [t('Group'), user.group_name], [t('Email'), user.email], [t('Phone'), user.phone], [t('Borrower type'), t(user.role === 'teacher' ? 'Teacher' : 'Student')]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}
      </dl>
    </div></div>
    <div className="card"><div className="card-body"><h2 className="h4">{t('My borrowed books')}</h2>
      <p className="text-muted">{t('Your current loans and borrowing history.')}</p><p className="text-muted small">{t('Each borrower may have only one outstanding book. Return it before borrowing another.')}</p>
      {error && <p className="alert alert-danger" role="alert">{t('Account service is unavailable. Please try again.')}</p>}
      {busy ? <p role="status">{t('Loading…')}</p> : !loans.length ? <p>{t('You have not borrowed any books yet.')}</p> : <div className="reader-loans">
        {loans.map(loan => {
          const deadline = loan.extension_date || loan.due_date;
          const overdue = loan.status === 'borrowed' && deadline.slice(0, 10) < libraryToday();
          return <article className="reader-loan" key={loan.id}>
            <div><h3 className="h6 mb-1">{loan.book.title}</h3><span className="text-muted small">{loan.copy?.barcode}</span></div>
            <div><span className="small text-muted">{t('Due date')}</span><p className="mb-0">{new Date(deadline).toLocaleDateString(locale, { timeZone: 'UTC' })}</p></div>
            <span className={`badge ${overdue || loan.status === 'lost' ? 'text-bg-danger' : loan.status === 'returned' ? 'text-bg-secondary' : 'text-bg-primary'}`}>{t(overdue ? 'Overdue' : loan.status === 'returned' ? 'Returned' : loan.status === 'lost' ? 'Lost' : 'Borrowed')}</span>
          </article>;
        })}
      </div>}
      {total > 20 && <nav aria-label={t('Borrowing pages')} className="d-flex align-items-center justify-content-center gap-3 mt-4">
        <button className="btn btn-outline-primary" disabled={page === 1 || busy} onClick={() => setPage(p => p - 1)}>{t('« Prev')}</button>
        <span>{t('Page {page} of {total}', { page, total: Math.ceil(total / 20) })}</span>
        <button className="btn btn-outline-primary" disabled={page * 20 >= total || busy} onClick={() => setPage(p => p + 1)}>{t('Next »')}</button>
      </nav>}
    </div></div><Link className="d-inline-block mt-4" to="/">{t('Back to catalog')}</Link>
  </section>;
}
