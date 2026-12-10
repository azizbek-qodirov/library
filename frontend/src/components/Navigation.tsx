import { useReader } from '../reader-session';
import { Icon } from '../../../shared/Icon';
import '../styles/reader.css';
import { useI18n } from '../../../shared/i18n';
import { LanguageSelect } from '../../../shared/LanguageSelect';
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

function Navigation() {
  const { t } = useI18n();
  const { user } = useReader();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);
  const location = useLocation();

  const handleNavClick = useCallback(() => {
    setIsMenuOpen(false); // close menu after click
  }, []);

  const handleClickOutside = useCallback((event: MouseEvent) => {
    if (navRef.current && !navRef.current.contains(event.target as Node)) {
      setIsMenuOpen(false);
    }
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
        navRef.current?.querySelector<HTMLButtonElement>('.navbar-toggler')?.focus();
      }
    };
    if (isMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener('keydown', closeOnEscape);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isMenuOpen, handleClickOutside]);

  return (
    <nav
      ref={navRef}
      className="navbar navbar-expand-lg navbar-light fixed-top"
    >
      <div className="container">
        {/* Brand */}
        <Link
          to="/"
          className="navbar-brand public-university-brand text-decoration-none"
          aria-label={t('Oxus University Library')}
          onClick={handleNavClick}
        >
          <img src={`${import.meta.env.BASE_URL}branding/oxus-university-logo.png`} alt="OXUS University" width="1920" height="541" />
          <span>{t('Library')}</span>
        </Link>

        {/* Nav links */}
        <div
          className={`collapse navbar-collapse ${isMenuOpen ? "show" : ""}`}
          id="navbarNav"
        >
          <ul className="navbar-nav mx-auto">
            <li className="nav-item">
              <Link
                to="/"
                aria-current={location.pathname === "/" ? "page" : undefined}
                className={`nav-link fw-semibold text-decoration-none ${
                  location.pathname === "/" ? "active" : ""
                }`}
                onClick={handleNavClick}
              >
                {t("Home")}
              </Link>
            </li>
            <li className="nav-item">
              <Link
                to="/categories?category=all"
                aria-current={location.pathname === "/categories" ? "page" : undefined}
                className={`nav-link fw-semibold text-decoration-none ${
                  location.pathname === "/categories" ? "active" : ""
                }`}
                onClick={handleNavClick}
              >
                {t('Book catalog')}
              </Link>
            </li>
          </ul>
        </div>
        <div className="public-nav-actions">
          <Link to={user ? '/account' : '/login'} className="btn btn-outline-primary reader-sign-in" onClick={handleNavClick}>
            <Icon name="users" size={16} /><span>{t(user ? 'My account' : 'Sign in')}</span>
          </Link>
          <LanguageSelect />
          {/* Toggle button for mobile view */}
          <button
            className="navbar-toggler"
            type="button"
            aria-controls="navbarNav"
            aria-expanded={isMenuOpen}
            aria-label={t("Toggle navigation")}
            onClick={() => setIsMenuOpen(!isMenuOpen)}
          >
            <span className="navbar-toggler-icon"></span>
          </button>
        </div>
      </div>
    </nav>
  );
}

export default Navigation;
