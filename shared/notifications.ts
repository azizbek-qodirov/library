import { useCallback, useEffect, useState } from 'react';
import type { Message } from './i18n';
import { errorMessage } from './api-errors';

export type NoticeKind = 'success' | 'info' | 'warning' | 'error';
export type NoticeValues = Record<string, string | number>;
export interface Notice { id: number; kind: NoticeKind; message: Message; values?: NoticeValues }
let notices: Notice[] = [];
let sequence = 0;
const listeners = new Set<() => void>();
let previous = { fingerprint: '', time: 0 };

function add(kind: NoticeKind, message: Message, values?: NoticeValues) {
  const fingerprint = JSON.stringify([kind, message, values]);
  const time = Date.now();
  // StrictMode and parallel list failures should not repeat the same announcement.
  if (previous.fingerprint === fingerprint && time - previous.time < 1000) return;
  previous = { fingerprint, time };
  notices = [...notices.slice(-3), { id: ++sequence, kind, message, values }];
  listeners.forEach(listener => listener());
}

export const notify = {
  success: (message: Message, values?: NoticeValues) => add('success', message, values),
  info: (message: Message, values?: NoticeValues) => add('info', message, values),
  warning: (message: Message, values?: NoticeValues) => add('warning', message, values),
  error: (message: Message, values?: NoticeValues) => add('error', message, values),
  failure: (error: unknown, fallback: Message) => {
    if (error instanceof Error && error.name === 'AbortError') return;
    add('error', errorMessage(error, fallback));
  },
};
export const noticeSnapshot = () => notices;
export function subscribeNotices(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function dismissNotice(id: number) {
  notices = notices.filter(notice => notice.id !== id);
  listeners.forEach(listener => listener());
}
export function useNotice(message: Message | null | false, kind: NoticeKind = 'error') {
  useEffect(() => { if (message) notify[kind](message); }, [message, kind]);
}

// Keep actionable inline guidance while announcing every submission failure,
// including retries that produce the same message after the toast was dismissed.
export function useFeedbackState() {
  const [message, setMessage] = useState<Message | null>(null);
  const report = useCallback((next: Message | null) => {
    setMessage(next);
    if (next) notify.error(next);
  }, []);
  return [message, report] as const;
}
