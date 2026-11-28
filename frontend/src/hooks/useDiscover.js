import { useCallback, useEffect, useState } from 'react';
import axiosClient, { getErrorMessage } from '../api/client';

// Home-page data from /api/discover/{contests|news|jobs}. Cached for the session and refreshed
// in the background every 10 minutes while a page using it is open.
const cache = new Map(); // kind -> { data, at }
const MAX_AGE = 10 * 60 * 1000;

export function useDiscover(kind) {
  const [state, setState] = useState(() => ({ data: cache.get(kind)?.data || null, loading: !cache.get(kind), error: '' }));

  const load = useCallback(
    async (force = false) => {
      const hit = cache.get(kind);
      if (!force && hit && Date.now() - hit.at < MAX_AGE) return setState({ data: hit.data, loading: false, error: '' });
      setState((s) => ({ ...s, loading: !s.data, error: '' }));
      try {
        const { data } = await axiosClient.get(`/discover/${kind}`, { timeout: 30000 });
        cache.set(kind, { data, at: Date.now() });
        setState({ data, loading: false, error: '' });
      } catch (err) {
        setState((s) => ({ ...s, loading: false, error: getErrorMessage(err, 'Could not load this right now') }));
      }
    },
    [kind]
  );

  useEffect(() => {
    load();
    const id = setInterval(() => load(), MAX_AGE);
    return () => clearInterval(id);
  }, [load]);

  return { ...state, reload: () => load(true) };
}

// A clock that re-renders every `ms` (for countdowns).
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
