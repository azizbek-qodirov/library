import { useEffect, useId, useRef } from 'react';
import { useI18n } from '../../../shared/i18n';
import { notify } from '../../../shared/notifications';

export default function ReaderSetupLinkDialog({ name, url, onClose }: { name: string; url: string; onClose: () => void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const title = useId();
  const field = useId();
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(url);
      notify.success('Setup link copied.');
    } catch {
      input.current?.focus(); input.current?.select();
      notify.info('Select and copy the setup link manually.');
    }
  }
  return <dialog ref={dialog} className="book-relation-dialog" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="modal-header">
      <h2 id={title} className="modal-title fs-5">{t('Development password setup')}</h2>
      <button type="button" className="btn-close" aria-label={t('Close')} onClick={onClose} />
    </div>
    <div className="modal-body">
      <p className="fw-semibold text-break">{name}</p>
      <p>{t('Open this link to set the borrower password without sending email. It expires in 24 hours and can be used once.')}</p>
      <label className="form-label" htmlFor={field}>{t('Password setup link')}</label>
      <input ref={input} id={field} className="form-control" value={url} readOnly onFocus={event => event.currentTarget.select()} />
    </div>
    <div className="modal-footer flex-wrap gap-2">
      <button type="button" className="btn btn-outline-secondary" onClick={copy}>{t('Copy setup link')}</button>
      <a className="btn btn-primary" href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{t('Open password setup')}</a>
    </div>
  </dialog>;
}
