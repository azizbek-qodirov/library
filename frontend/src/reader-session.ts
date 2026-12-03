import { createContext, useContext } from 'react';
import type { User } from '../../shared/library-api';
import { API_BASE_URL } from './api';

export class ReaderError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}
export async function readerRequest<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/reader${path}`, {
    method: body ? 'POST' : 'GET', credentials: 'include', signal,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ReaderError(error.code || 'unavailable');
  }
  return response.status === 204 ? undefined as T : response.json();
}
export const ReaderContext = createContext<{
  user: User | null; loading: boolean; setUser: (user: User | null) => void;
}>({ user: null, loading: true, setUser: () => {} });
export const useReader = () => useContext(ReaderContext);
