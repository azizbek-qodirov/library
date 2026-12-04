import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from './i18n';
import { dismissNotice, noticeSnapshot, notify, subscribeNotices } from './notifications';
import type { Notice } from './notifications';
import './notifications.css';

function Toast({ notice }: { notice: Notice }) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remaining = useRef(notice.kind === 'error' || notice.kind === 'warning' ? 8000 : 5000);
  useEffect(() => {
    if (hovered || focused) return;
    const start = Date.now();
    const timer = window.setTimeout(() => dismissNotice(notice.id), remaining.current);
    return () => { window.clearTimeout(timer); remaining.current = Math.max(0, remaining.current - (Date.now() - start)); };
  }, [notice.id, hovered, focused]);
  return <article className={`library-toast library-toast-${notice.kind}`} data-kind={notice.kind}
    role={notice.kind === 'error' ? 'alert' : 'status'} aria-atomic="true"
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <span className="library-toast-symbol" aria-hidden="true">{notice.kind === 'success' ? '✓' : notice.kind === 'error' ? '!' : 'i'}</span>
    <div className="library-toast-content"><strong>{t(notice.kind === 'success' ? 'Success' : notice.kind === 'error' ? 'Error' : notice.kind === 'warning' ? 'Warning' : 'Information')}</strong>
      <p>{t(notice.message, notice.values)}</p></div>
    <button type="button" className="library-toast-close" aria-label={t('Dismiss notification')} onClick={() => dismissNotice(notice.id)}>×</button>
  </article>;
}

export default function Notifications() {
  const { t } = useI18n();
  const notices = useSyncExternalStore(subscribeNotices, noticeSnapshot);
  const [target, setTarget] = useState<HTMLElement>(document.body);
  useEffect(() => {
    // Native modal dialogs are in the browser's top layer. Keep notices inside
    // the active dialog so creation errors remain visible above its backdrop.
    const sync = () => { const dialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]'); setTarget(dialogs[dialogs.length - 1] ?? document.body); };
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    sync();
    const invalid = (event: Event) => {
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
      event.preventDefault();
      if (field.form?.querySelector(':invalid') !== field) return;
      field.focus();
      notify.error(field.validity.valueMissing ? 'Complete the required fields.'
        : field instanceof HTMLInputElement && field.type === 'email' && field.validity.typeMismatch ? 'Enter a valid email address.'
        : 'Check the entered information and try again.');
    };
    document.addEventListener('invalid', invalid, true);
    return () => { observer.disconnect(); document.removeEventListener('invalid', invalid, true); };
  }, []);
  return createPortal(<aside className="library-notifications" aria-label={t('Notifications')}>{notices.map(notice => <Toast key={notice.id} notice={notice} />)}</aside>, target);
}
