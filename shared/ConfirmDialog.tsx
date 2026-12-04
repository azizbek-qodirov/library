import { useEffect, useId, useRef } from 'react';
import { useI18n } from './i18n';
import type { Message } from './i18n';

export default function ConfirmDialog({ message, busy, onConfirm, onCancel }: {
  message: Message; busy: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  return <dialog ref={dialog} className="library-confirm-dialog" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    <form onSubmit={event => { event.preventDefault(); if (!busy) onConfirm(); }}>
      <h2 id={title}>{t('Confirm action')}</h2><p>{t(message)}</p>
      <div className="library-confirm-actions">
        <button type="button" className="btn btn-outline-secondary" autoFocus disabled={busy} onClick={onCancel}>{t('Cancel')}</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{t(busy ? 'Please wait…' : 'Confirm')}</button>
      </div>
    </form>
  </dialog>;
}
