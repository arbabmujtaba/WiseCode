import { useEffect, useState } from 'react';

// Live remaining time for the exam clock, corrected for the server/client clock offset.
export function useRemaining(clock) {
  const [now, setNow] = useState(Date.now());
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (clock?.serverTime) setOffset(new Date(clock.serverTime).getTime() - Date.now());
  }, [clock]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!clock) return null;
  if (clock.status === 'running' && clock.endsAt) return Math.max(0, new Date(clock.endsAt).getTime() - (now + offset));
  return clock.remainingMs;
}
