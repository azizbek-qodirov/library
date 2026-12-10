import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { PageCurl } from './page-curl';
import { useI18n } from '../../../shared/i18n';
import { Icon } from '../../../shared/Icon';
import type { Book } from './types';

const TURN_DURATION = 1500;
const AUTO_INTERVAL = 4000;
type Direction = 1 | -1;
type Turn = { direction: Direction; next: number; dragging: boolean; duration: number };
type Spread = { index: number; turn: Turn | null };
type Drag = { id: number; x: number; y: number; dragging: boolean; progress: number; released?: boolean; cancelled?: boolean };

function Cover({ book }: { book: Book }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  return <div className="reading-cover">
    <div className="reading-cover-fallback"><span>OXUS UNIVERSITY<br />{t('Library')}</span><Icon name="book" size={42} /><strong>{book.title}</strong><small>{book.author_ids?.map(author => author.name).join(', ')}</small></div>
    {book.cover_image_id?.url && !failed && <img src={book.cover_image_id.url} alt="" onError={() => setFailed(true)} draggable="false" />}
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

function CurlSheet({ frontBook, backBook, page, initial, engine, cast }: {
  frontBook: Book; backBook: Book; page: number; initial: number;
  engine: RefObject<PageCurl | null>; cast: RefObject<HTMLDivElement | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!host.current || !front.current?.firstElementChild || !back.current?.firstElementChild || !cast.current) return;
    const curl = new PageCurl(host.current, front.current.firstElementChild as HTMLElement, back.current.firstElementChild as HTMLElement, cast.current);
    curl.paint(initial);
    engine.current = curl;
    return () => { curl.destroy(); if (engine.current === curl) engine.current = null; };
  }, [engine, cast, initial]);
  return <div ref={host} className="reading-leaf" aria-hidden="true">
    <div className="reading-curl-templates"><div ref={front}><Details book={frontBook} page={page} /></div><div ref={back}><Cover key={backBook.id} book={backBook} /></div></div>
  </div>;
}

export default function AnimatedBook({ books, onOpen, suspended }: { books: Book[]; onOpen: (book: Book) => void; suspended: boolean }) {
  const { t } = useI18n();
  const [spread, setSpread] = useState<Spread>({ index: 0, turn: null });
  const current = useRef(spread);
  const wanted = useRef(0);
  const engine = useRef<PageCurl | null>(null);
  const cast = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [interactionVersion, restartAutoplay] = useState(0);
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const [visible, setVisible] = useState(!document.hidden);
  const direction = useRef<Direction>(1);
  const pointer = useRef<Drag | null>(null);
  const inputMethod = useRef<'pointer' | 'keyboard'>('pointer');
  useEffect(() => {
    // The original HTML already had every cover on its stacked leaves. Decode
    // live catalog covers ahead of time so a turn never waits for a new image.
    books.forEach(book => {
      if (!book.cover_image_id?.url) return;
      const image = new Image();
      image.decoding = 'async';
      image.src = book.cover_image_id.url;
      void image.decode().catch(() => { /* The rendered cover supplies a fallback. */ });
    });
  }, [books]);

  useEffect(() => {
    const keyboard = () => { inputMethod.current = 'keyboard'; };
    document.addEventListener('keydown', keyboard, true);
    return () => document.removeEventListener('keydown', keyboard, true);
  }, []);

  useEffect(() => {
    const visibility = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, []);

  const update = useCallback((next: Spread) => { current.current = next; setSpread(next); }, []);
  const begin = useCallback((step: Direction, dragging = false) => {
    const state = current.current, next = state.index + step;
    if (state.turn || next < 0 || next >= books.length) return;
    direction.current = step;
    update({ ...state, turn: { direction: step, next, dragging, duration: Math.abs(wanted.current - state.index) > 1 ? 700 : TURN_DURATION } });
  }, [books.length, update]);

  const finish = useCallback((commit: boolean) => {
    const state = current.current;
    if (!state.turn) return;
    const index = commit ? state.turn.next : state.index;
    if (state.turn.dragging) { wanted.current = index; pointer.current = null; restartAutoplay(version => version + 1); }
    update({ index, turn: null });
  }, [update]);

  const settleDrag = useCallback((cancelled: boolean) => {
    const turn = current.current.turn, curl = engine.current;
    if (!turn?.dragging || !curl) return;
    const fraction = turn.direction === 1 ? curl.progress : 1 - curl.progress;
    const commit = !cancelled && fraction > .25;
    const end = commit ? (turn.direction === 1 ? 1 : 0) : (turn.direction === 1 ? 0 : 1);
    curl.animateTo(end, 750, () => finish(commit));
  }, [finish]);

  const move = useCallback((requested?: Direction) => {
    const state = current.current;
    if (books.length < 2 || state.turn?.dragging || (!requested && (state.turn || pointer.current))) return;
    if (requested) restartAutoplay(version => version + 1);
    let step = requested ?? direction.current;
    if (!requested && (state.index + step < 0 || state.index + step >= books.length)) step = step === 1 ? -1 : 1;
    wanted.current = Math.max(0, Math.min(books.length - 1, (requested ? wanted.current : state.index) + step));
    if (!state.turn && state.index !== wanted.current) begin(wanted.current > state.index ? 1 : -1);
  }, [books.length, begin]);

  useEffect(() => {
    if (hovered || keyboardFocused || suspended || !visible || books.length < 2) return;
    const timer = window.setInterval(() => move(), AUTO_INTERVAL);
    return () => clearInterval(timer);
  }, [hovered, keyboardFocused, suspended, visible, books.length, move, interactionVersion]);

  useEffect(() => {
    const curl = engine.current;
    if (!spread.turn) {
      if (wanted.current !== spread.index) {
        begin(wanted.current > spread.index ? 1 : -1);
      }
      return;
    }
    if (!curl) return;
    if (spread.turn.dragging) {
      curl.paint(pointer.current?.progress ?? (spread.turn.direction === 1 ? 0 : 1));
      if (pointer.current?.released) settleDrag(!!pointer.current.cancelled);
    } else curl.animateTo(spread.turn.direction === 1 ? 1 : 0, spread.turn.duration, () => finish(true));
    return () => curl.stop();
  }, [spread, begin, finish, settleDrag]);

  const endPointer = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = pointer.current;
    if (!drag || drag.id !== event.pointerId) return;
    drag.released = true; drag.cancelled = cancelled;
    if (drag.dragging) settleDrag(cancelled);
    else pointer.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const book = books[spread.index];
  const turning = spread.turn;
  const nextBook = books[turning?.next ?? spread.index];
  const forward = turning?.direction === 1;
  const left = turning && !forward ? nextBook : book;
  const right = turning && forward ? nextBook : book;

  return <div className="reading-showcase" role="region" aria-roledescription={t('Book carousel')} aria-label={t('Recommended books')}
    onPointerDownCapture={() => {
      inputMethod.current = 'pointer';
      setKeyboardFocused(false);
    }}
    onFocusCapture={() => {
      if (inputMethod.current === 'keyboard') setKeyboardFocused(true);
      else setKeyboardFocused(false);
    }}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setKeyboardFocused(false); }}
    onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); setKeyboardFocused(true); move(event.key === 'ArrowRight' ? 1 : -1); } }}>
    <div className="reading-stage"
      onPointerEnter={event => { if (event.pointerType === 'mouse' || event.pointerType === 'pen') setHovered(true); }}
      onPointerLeave={event => { if (event.pointerType === 'mouse' || event.pointerType === 'pen') setHovered(false); }}
      onPointerDown={event => {
      if (current.current.turn || suspended || books.length < 2 || event.button !== 0) return;
      setKeyboardFocused(false);
      pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, progress: 0 };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => {
      const drag = pointer.current;
      if (!drag || drag.id !== event.pointerId || drag.released) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.dragging) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return;
        if (Math.abs(dy) > Math.abs(dx)) { pointer.current = null; return; }
        const step = dx < 0 ? 1 : -1;
        const index = current.current.index;
        if (index + step < 0 || index + step >= books.length) { pointer.current = null; return; }
        drag.dragging = true;
        wanted.current = index + step;
        begin(step, true);
      }
      const step = current.current.turn?.direction ?? 1;
      const width = event.currentTarget.querySelector<HTMLElement>('.reading-book')!.offsetWidth / 2;
      const fraction = Math.min(1, Math.max(0, -dx * step) / (width * 1.4));
      drag.progress = step === 1 ? fraction : 1 - fraction;
      engine.current?.paint(drag.progress);
      event.preventDefault();
    }} onPointerUp={event => endPointer(event, false)} onPointerCancel={event => endPointer(event, true)}>
      <div className={`reading-book ${turning ? 'is-turning' : ''}`} data-animate="true" data-book-id={book.id} data-turn-direction={turning?.direction === 1 ? 'left' : turning ? 'right' : undefined} data-dragging={turning?.dragging || undefined}>
        <div className="reading-binding" />
        <div className="reading-page reading-page-left" aria-hidden="true"><Cover key={left.id} book={left} /></div>
        <div className="reading-page reading-page-right" aria-hidden={!!turning}><Details book={right} page={(turning && forward ? turning.next : spread.index) * 2 + 2} /></div>
        <div ref={cast} className="reading-cast" aria-hidden="true" />
        {turning && <CurlSheet frontBook={forward ? book : nextBook} backBook={forward ? nextBook : book} page={(forward ? spread.index : turning.next) * 2 + 2} initial={forward ? 0 : 1} engine={engine} cast={cast} />}
      </div>
    </div>
    <div className="reading-controls">
      <button type="button" className="reading-arrow" aria-label={t('Previous book')} onClick={() => move(-1)} disabled={spread.index === 0}><span aria-hidden="true">←</span></button>
      <div className="reading-caption"><span className="reading-book-count">{t('Book {current} of {total}', { current: spread.index + 1, total: books.length })}</span><button type="button" className="reading-open" onClick={() => onOpen(book)} disabled={!!turning}>{t('View book details')}<Icon name="arrowRight" size={15} /></button></div>
      <button type="button" className="reading-arrow" aria-label={t('Next book')} onClick={() => move(1)} disabled={spread.index === books.length - 1}><span aria-hidden="true">→</span></button>
    </div>
  </div>;
}
