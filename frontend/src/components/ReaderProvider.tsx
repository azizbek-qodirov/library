import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { User } from '../../../shared/library-api';
import { ReaderContext, readerRequest } from '../reader-session';

export default function ReaderProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    readerRequest<{ user: User }>('/me', undefined, controller.signal)
      .then(result => setUser(result.user)).catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);
  return <ReaderContext.Provider value={{ user, setUser, loading }}>{children}</ReaderContext.Provider>;
}
