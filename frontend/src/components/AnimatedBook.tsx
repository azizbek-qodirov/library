import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../shared/i18n';
import { Icon } from '../../../shared/Icon';
import type { Book } from './types';

const TURN_DURATION = 950;
const AUTO_INTERVAL = 2500;
type Direction = 1 | -1;
type Spread = { index: number; turn: { direction: Direction; next: number } | null };

function Cover({ book }: { book: Book }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  return <div className="reading-cover">
    {book.cover_image_id?.url && !failed ? <img src={book.cover_image_id.url} alt="" onError={() => setFailed(true)} draggable="false" />
      : <div className="reading-cover-fallback"><span>OXUS UNIVERSITY<br />{t('Library')}</span><Icon name="book" size={42} /><strong>{book.title}</strong><small>{book.author_ids?.map(author => author.name).join(', ')}</small></div>}
  </div>;
}

function Details({ book, page }: { book: Book; page: number }) {
  const { t, locale } = useI18n();
  return <div className="reading-details">
    <span className="reading-book-category">{book.category_ids?.[0]?.name || t('Recommended books')}</span>
    <h3>{book.title}</h3>
    {book.author_ids?.length ? <p className="reading-author">{book.author_ids.map(author => author.name).join(', ')}</p> : null}
    <span className="reading-detail-rule" />
    {book.description ? <p className="reading-description">{book.description}</p> : <p className="reading-description">{t('Discover this title in the university collection. Open its details to learn more.')}</p>}
    <dl className="reading-book-facts">
      {!!book.page_count && <div><dt>{t('Pages')}</dt><dd>{book.page_count.toLocaleString(locale)}</dd></div>}
      <div><dt>{t('Available copies')}</dt><dd>{(book.available_copies ?? 0).toLocaleString(locale)}</dd></div>
    </dl>
    <span className="reading-availability">{t(book.is_reference_only ? 'Library use only' : (book.available_copies ?? 0) > 0 ? 'Available to borrow' : 'Currently unavailable')}</span>
    <span className="reading-page-number" aria-hidden="true">{String(page).padStart(2, '0')}</span>
  </div>;
}

export default function AnimatedBook({ books, onOpen, suspended }: { books: Book[]; onOpen: (book: Book) => void; suspended: boolean }) {
  const { t } = useI18n();
  const [spread, setSpread] = useState<Spread>({ index: 0, turn: null });
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(!document.hidden);
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const direction = useRef<Direction>(1);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduced(media.matches);
    const visibility = () => setVisible(!document.hidden);
    media.addEventListener('change', change);
    document.addEventListener('visibilitychange', visibility);
    return () => { media.removeEventListener('change', change); document.removeEventListener('visibilitychange', visibility); };
  }, []);

  const move = useCallback((requested?: Direction) => {
    setSpread(current => {
      if (current.turn || books.length < 2) return current;
      let step = requested ?? direction.current;
      if (!requested && (current.index + step < 0 || current.index + step >= books.length)) step = step === 1 ? -1 : 1;
      const next = current.index + step;
      if (next < 0 || next >= books.length) return current;
      direction.current = step;
      return reduced ? { index: next, turn: null } : { ...current, turn: { direction: step, next } };
    });
  }, [books.length, reduced]);

  useEffect(() => {
    if (paused || hovered || focused || suspended || reduced || !visible || books.length < 2) return;
    const timer = window.setInterval(() => move(), AUTO_INTERVAL);
    return () => clearInterval(timer);
  }, [paused, hovered, focused, suspended, reduced, visible, books.length, move]);

  useEffect(() => {
    if (!spread.turn) return;
    const next = spread.turn.next;
    const timer = window.setTimeout(() => setSpread({ index: next, turn: null }), reduced ? 0 : TURN_DURATION);
    return () => clearTimeout(timer);
  }, [spread.turn, reduced]);

  const book = books[spread.index];
  const turning = spread.turn;
  const nextBook = books[turning?.next ?? spread.index];
  const forward = turning?.direction === 1;
  const left = turning && !forward ? nextBook : book;
  const right = turning && forward ? nextBook : book;

  return <div className="reading-showcase" role="region" aria-roledescription={t('Book carousel')} aria-label={t('Recommended books')}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
    onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); move(event.key === 'ArrowRight' ? 1 : -1); } }}>
    <div className="reading-stage" onPointerDown={event => { pointer.current = { x: event.clientX, y: event.clientY }; }}
      onPointerUp={event => {
        if (pointer.current) {
          const dx = event.clientX - pointer.current.x, dy = event.clientY - pointer.current.y;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
        }
        pointer.current = null;
      }} onPointerCancel={() => { pointer.current = null; }}>
      <div className={`reading-book ${turning ? 'is-turning' : ''}`} data-book-id={book.id} data-turn-direction={turning?.direction === 1 ? 'left' : turning ? 'right' : undefined}>
        <div className="reading-binding" />
        <div className="reading-page reading-page-left" aria-hidden="true"><Cover key={left.id} book={left} /></div>
        <div className="reading-page reading-page-right" aria-hidden={!!turning}><Details book={right} page={(turning && forward ? turning.next : spread.index) * 2 + 2} /></div>
        {turning && <div className={`reading-leaf ${forward ? 'turn-left' : 'turn-right'}`} aria-hidden="true">
          <div className="reading-leaf-front"><Details book={forward ? book : nextBook} page={(forward ? spread.index : turning.next) * 2 + 2} /><i /></div>
          <div className="reading-leaf-back"><Cover key={forward ? nextBook.id : book.id} book={forward ? nextBook : book} /><i /></div>
        </div>}
      </div>
    </div>
    <div className="reading-controls">
      <button type="button" className="reading-arrow" aria-label={t('Previous book')} onClick={() => move(-1)} disabled={!!turning || spread.index === 0}><span aria-hidden="true">←</span></button>
      <div className="reading-caption"><span className="reading-book-count">{t('Book {current} of {total}', { current: spread.index + 1, total: books.length })}</span><button type="button" className="reading-open" onClick={() => onOpen(book)} disabled={!!turning}>{t('View book details')}<Icon name="arrowRight" size={15} /></button></div>
      <button type="button" className="reading-arrow" aria-label={t('Next book')} onClick={() => move(1)} disabled={!!turning || spread.index === books.length - 1}><span aria-hidden="true">→</span></button>
      {books.length > 1 && !reduced && <button type="button" className="reading-pause" aria-label={t(paused ? 'Resume automatic page turns' : 'Pause automatic page turns')} aria-pressed={paused} onClick={() => setPaused(value => !value)}><span aria-hidden="true">{paused ? '▷' : 'Ⅱ'}</span></button>}
    </div>
  </div>;
}
