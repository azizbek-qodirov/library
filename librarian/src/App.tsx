import { notify, useFeedbackState } from '../../shared/notifications';
import { useI18n } from '../../shared/i18n';
import { LanguageSelect } from '../../shared/LanguageSelect';
import { Icon } from '../../shared/Icon';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import './App.css';
import './fonts.css';
import UniversityBrand from './components/UniversityBrand';
import LibrarianDashboard from './components/Dashboard';
import { signIn, signOut, StaffSignInError } from './components/api';

function App() {
  const { t } = useI18n();
  useEffect(() => {
    document.title = t('Staff page title');
  }, [t]);
  const [signedIn, setSignedIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useFeedbackState();

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSubmitting(true);
    setError(null);
    try {
      await signIn(String(form.get('username')), String(form.get('password')));
      notify.success('Signed in successfully.');setSignedIn(true);
    } catch (err) {
      setError(err instanceof StaffSignInError ? err.key : "Could not sign in.");
    } finally {
      setSubmitting(false);
    }
  }

  if (signedIn) {
    return <LibrarianDashboard onSignOut={() => { signOut();notify.info('Signed out successfully.'); setSignedIn(false); }} />;
  }

  return (
    <div className="staff-auth">
      <header className="staff-auth-header">
        <UniversityBrand />
        <LanguageSelect />
      </header>
      <main className="staff-auth-layout">
        <section className="staff-welcome" aria-labelledby="staff-welcome-title">
          <img className="staff-campus-image" src={`${import.meta.env.BASE_URL}branding/oxus-campus.jpg`} alt="" />
          <div className="staff-welcome-content">
            <span className="staff-eyebrow">OXUS UNIVERSITY</span>
            <h1 id="staff-welcome-title">{t('University library')}</h1>
            <p>{t('Manage books, readers, and borrowing in one place.')}</p>
            <div className="staff-welcome-topics">
              <span><Icon name="book" />{t('Books')}</span>
              <span><Icon name="users" />{t('Users')}</span>
              <span><Icon name="loans" />{t('Borrowings')}</span>
            </div>
          </div>
        </section>
        <section className="staff-auth-panel" aria-labelledby="staff-sign-in-title">
          <div className="staff-auth-form">
            <span className="staff-auth-symbol"><Icon name="lock" size={25} /></span>
            <h2 id="staff-sign-in-title">{t("Librarian sign-in")}</h2>
            <p className="staff-auth-description">{t('Sign in with your staff account to continue.')}</p>
            <form onSubmit={handleSignIn}>
              <label className="form-label" htmlFor="staff-username">{t("Username")}</label>
              <input className="form-control mb-3" id="staff-username" name="username" autoComplete="username" required maxLength={128} />
              <label className="form-label" htmlFor="staff-password">{t("Password")}</label>
              <input className="form-control mb-3" id="staff-password" name="password" type="password" autoComplete="current-password" required maxLength={512} />
              {error && <p className="text-danger" role="alert">{t(error)}</p>}
              <button className="btn btn-primary staff-auth-submit" disabled={submitting}>
                {submitting ? t("Signing in…") : t("Sign in")}
                <Icon name="arrowRight" size={18} />
              </button>
            </form>
            <p className="staff-auth-note"><Icon name="lock" size={14} />{t('Staff access only')}</p>
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
