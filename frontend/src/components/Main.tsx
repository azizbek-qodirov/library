import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useNotice } from '../../../shared/notifications';
import type { Message } from '../../../shared/i18n';
import { useI18n } from '../../../shared/i18n';
import { Icon } from '../../../shared/Icon';
import { API_BASE_URL } from '../api';
import AnimatedBook from './AnimatedBook';
import BookPopup from './BookPopup';
import type { Book } from './types';

function Main() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [books, setBooks] = useState<Book[]>([]);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Message | null>(null);
  const [attempt, setAttempt] = useState(0);
  useNotice(error);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError(null);
      try {
        const response = await fetch(`${API_BASE_URL}/recommended?limit=8`, { signal: controller.signal });
        if (!response.ok) throw new Error('recommended');
        const data: { recommendeds?: { book_id: Book }[] } = await response.json();
        if (!controller.signal.aborted) setBooks(data.recommendeds?.map(item => item.book_id).filter(book => book?.id) ?? []);
      } catch {
        if (!controller.signal.aborted) setError('Could not load recommended books');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  return (
    <div className="oxus-home">
      <section className="oxus-hero" aria-labelledby="library-welcome">
        <div className="oxus-hero-inner">
          <div className="oxus-intro">
            <p className="oxus-eyebrow"><span />{t('Oxus University Library')}</p>
            <h1 id="library-welcome">{t('A place for knowledge.')}<br /><em>{t('A space for discovery.')}</em></h1>
            <p className="oxus-intro-copy">{t('Explore the university collection, find available books, and make room for your next idea.')}</p>
            <form className="oxus-catalog-search" role="search" onSubmit={event => {
              event.preventDefault();
              const params = new URLSearchParams({ category: 'all' });
              if (search.trim()) params.set('search', search.trim());
              navigate(`/categories?${params}`);
            }}>
              <label className="visually-hidden" htmlFor="home-book-search">{t('Search books')}</label>
              <input id="home-book-search" type="search" placeholder={t('Search by title, author or ISBN')} value={search} onChange={event => setSearch(event.target.value)} maxLength={250} />
              <button type="submit" aria-label={t('Search books')}><Icon name="arrowRight" size={22} /></button>
            </form>
            <div className="oxus-hero-links">
              <Link to="/categories?category=all">{t('Browse the collection')}<Icon name="arrowRight" size={17} /></Link>
              <span>{t('For students and teachers')}</span>
            </div>
          </div>
          <section className="oxus-reading-room" aria-labelledby="reading-room-title">
            <div className="reading-room-heading"><span className="oxus-section-number" aria-hidden="true">01 /</span><h2 id="reading-room-title">{t('The reading room')}</h2><span className="reading-room-line" /></div>
            {loading ? <div className="reading-room-state" role="status"><Icon name="book" size={38} /><p>{t('Loading recommended books…')}</p></div>
              : error ? <div className="reading-room-state"><Icon name="warning" size={32} /><p role="alert">{t(error)}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>{t('Try again')}</button></div>
                : books.length ? <AnimatedBook key={attempt} books={books} onOpen={setSelectedBook} suspended={selectedBook !== null} />
                  : <div className="reading-room-state"><Icon name="book" size={38} /><p>{t('No books have been recommended yet.')}</p><Link to="/categories?category=all">{t('Browse the collection')} →</Link></div>}
            <p className="reading-room-note"><Icon name="star" size={14} />{t('Selected by your librarian')}</p>
          </section>
        </div>
        <div className="oxus-hero-bottom"><span>{t('Learn. Discover. Grow.')}</span><a href="#library-services">{t('Discover your library')}<span aria-hidden="true">↓</span></a></div>
      </section>
      <section id="library-services" className="oxus-services" aria-labelledby="services-title">
        <div className="oxus-services-heading"><p className="oxus-eyebrow">{t('Your academic companion')}</p><h2 id="services-title">{t('More than a collection.')}</h2><p>{t('The resources you need, with a simpler way to find them.')}</p></div>
        <div className="oxus-service-grid">
          <Link className="oxus-service" to="/categories?category=all"><Icon name="library" size={27} /><span className="oxus-service-number">01</span><h3>{t('Explore the collection')}</h3><p>{t('Search books by subject, author or publisher and see which copies are available.')}</p><span className="oxus-service-link">{t('Open catalog')}<Icon name="arrowRight" size={18} /></span></Link>
          <Link className="oxus-service" to="/account"><Icon name="users" size={27} /><span className="oxus-service-number">02</span><h3>{t('Your library account')}</h3><p>{t('Keep track of your borrowed book, check its due date and request your next read.')}</p><span className="oxus-service-link">{t('My account')}<Icon name="arrowRight" size={18} /></span></Link>
          <div className="oxus-service"><Icon name="building" size={27} /><span className="oxus-service-number">03</span><h3>{t('Here to help you')}</h3><p>{t('Ask your librarian for help finding a book or setting up your student or teacher account.')}</p><span className="oxus-service-footnote">{t('Visit the university library')}</span></div>
        </div>
      </section>
      <section className="oxus-campus" aria-labelledby="campus-title">
        <img src={`${import.meta.env.BASE_URL}branding/oxus-campus.jpg`} alt="" loading="lazy" width="1600" height="900" />
        <div><p className="oxus-eyebrow">OXUS UNIVERSITY</p><h2 id="campus-title">{t('Part of your university.')}<br /><em>{t('Part of your journey.')}</em></h2><p>{t('Supporting learning, teaching and curiosity across our university community.')}</p><a href="https://oxusuniversity.uz/" target="_blank" rel="noopener noreferrer">{t('Visit Oxus University')}<Icon name="arrowRight" size={18} /></a></div>
      </section>
      <footer className="oxus-footer"><Link to="/" aria-label={t('Oxus University Library')}><img src={`${import.meta.env.BASE_URL}branding/oxus-university-logo.png`} width="1920" height="541" alt="OXUS University" /></Link><span>{t('Oxus University Library')}</span><span>© {new Date().getFullYear()} OXUS University</span></footer>
      {selectedBook && <BookPopup book={selectedBook} onClose={() => setSelectedBook(null)} />}
    </div>
  );
}
export default Main;
