import { useEffect, useRef, useState } from 'react';

// Remaining time from the server's deadline, corrected for the difference between the server
// clock and this PC's clock. `offsetMs` = serverTime - local time when the state was fetched.
// While the exam is paused the server's frozen remainingMs is shown instead.
export function remainingFrom(state, offsetMs, now = Date.now()) {
  const exam = state?.exam;
  const attempt = state?.attempt;
  if (!exam) return null;
  if (exam.status === 'ended' || attempt?.status === 'finished') return 0;
  if (exam.status === 'paused') return attempt?.remainingMs ?? null;
  const deadline = attempt?.deadline || exam.endsAt;
  if (!deadline) return null;
  return Math.max(0, new Date(deadline).getTime() - (now + offsetMs));
}

// Clock offset estimate for a response received at `receivedAt` for a request sent at `sentAt`.
export const clockOffset = (serverTime, sentAt, receivedAt) => {
  if (!serverTime) return 0;
  const midpoint = sentAt + (receivedAt - sentAt) / 2;
  return new Date(serverTime).getTime() - midpoint;
};

export function useExamClock(state, offsetMs) {
  const [remaining, setRemaining] = useState(() => remainingFrom(state, offsetMs));
  const ref = useRef({ state, offsetMs });
  ref.current = { state, offsetMs };

  useEffect(() => {
    const tick = () => setRemaining(remainingFrom(ref.current.state, ref.current.offsetMs));
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, [state, offsetMs]);

  return remaining;
}
