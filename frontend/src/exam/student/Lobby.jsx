import { useEffect, useState } from 'react';
import { Clock, Maximize, ShieldAlert } from 'lucide-react';
import { errorMessage, student } from '../api';
import { formatClock } from '../lib';
import { useExamClock } from './useExamClock';
import { Brand, FullPage } from './parts';
import { enterFullscreen } from './useProctor';

const RULES = [
  'The exam runs in fullscreen. Leaving fullscreen, switching tabs or windows is recorded.',
  'Pasting is disabled. Copying, right-clicking and developer tools are recorded.',
  'Your code is saved automatically every few seconds and when you switch questions.',
  'Run checks your code against the sample tests. Submit judges it against hidden tests.',
  'If your computer crashes, sign in again on the same computer. Your work and time are kept.',
  'When the time is up, your latest code is submitted automatically.',
];

// Waiting room before the student begins. Polls the server until the host starts the exam.
export default function Lobby({ state, offset, onRefresh, onBegun }) {
  const { exam, candidate, attempt } = state;
  const remaining = useExamClock(state, offset);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = exam.status === 'running';

  useEffect(() => {
    const t = setInterval(onRefresh, 5000);
    return () => clearInterval(t);
  }, [onRefresh]);

  const begin = async () => {
    setError('');
    setBusy(true);
    const ok = await enterFullscreen();
    if (!ok) {
      setBusy(false);
      setError('Fullscreen is required. Allow fullscreen in the browser and try again.');
      return;
    }
    const sentAt = Date.now();
    try {
      onBegun(await student.begin(), sentAt);
    } catch (err) {
      setError(errorMessage(err, 'Could not start the exam.'));
      setBusy(false);
    }
  };

  return (
    <FullPage>
      <div className="flex items-center justify-between gap-2">
        <Brand />
        <span className="text-sm text-base-content/60">
          {candidate.rollNumber} · {candidate.name}
        </span>
      </div>
      <div>
        <h1 className="text-2xl font-bold" data-testid="lobby-title">
          {exam.title}
        </h1>
        <p className="text-sm text-base-content/60">
          {exam.durationMinutes} minutes · {attempt.questionCount} question{attempt.questionCount === 1 ? '' : 's'} · Group{' '}
          {candidate.group}
        </p>
      </div>

      {exam.instructions && (
        <div className="rounded-box bg-base-200 p-4 text-sm whitespace-pre-wrap">{exam.instructions}</div>
      )}

      <section>
        <h2 className="mb-2 flex items-center gap-2 font-semibold">
          <ShieldAlert size={16} className="text-warning" aria-hidden="true" /> Rules
        </h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-base-content/80">
          {RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-box border border-base-300 p-4">
        <div className="flex items-center gap-2">
          <Clock size={18} className="text-primary" aria-hidden="true" />
          {exam.status === 'open' && <span>Waiting for the invigilator to start the exam…</span>}
          {exam.status === 'paused' && <span>The exam is paused. Please wait.</span>}
          {running && (
            <span>
              The exam has started. Time left: <span className="font-mono font-semibold">{formatClock(remaining)}</span>
            </span>
          )}
        </div>
        <button className="btn btn-primary" disabled={!running || busy} onClick={begin} data-testid="begin">
          {busy ? <span className="loading loading-spinner loading-sm" /> : <Maximize size={16} />}
          Begin in fullscreen
        </button>
      </div>
      {error && (
        <div role="alert" className="alert alert-error alert-soft text-sm">
          {error}
        </div>
      )}
    </FullPage>
  );
}
