import { useEffect } from 'react';
import { CheckCircle2, LogOut } from 'lucide-react';
import { DifficultyBadge } from '../../components/ui';
import { Brand, FullPage } from './parts';
import { exitFullscreen } from './useProctor';

const REASONS = {
  student: 'You finished the exam.',
  time_up: 'Time is up. Your latest code was submitted automatically.',
  host_ended: 'The invigilator ended the exam. Your latest code was submitted automatically.',
};

export default function Finished({ state, onRefresh, onSignOut }) {
  const { exam, candidate, attempt, questions = [], results } = state;
  const finalising = attempt.status !== 'finished';

  useEffect(() => {
    exitFullscreen();
  }, []);

  // The server may still be auto-submitting when the exam has just ended.
  useEffect(() => {
    if (!finalising) return undefined;
    const t = setInterval(onRefresh, 3000);
    return () => clearInterval(t);
  }, [finalising, onRefresh]);

  return (
    <FullPage>
      <Brand />
      <div className="flex items-center gap-3">
        {finalising ? (
          <span className="loading loading-spinner text-primary" />
        ) : (
          <CheckCircle2 size={32} className="text-success" aria-hidden="true" />
        )}
        <div>
          <h1 className="text-2xl font-bold" data-testid="finished-title">
            {finalising ? 'Submitting your work…' : 'Exam submitted'}
          </h1>
          <p className="text-sm text-base-content/60">
            {exam.title} · {candidate.rollNumber} · {candidate.name}
          </p>
        </div>
      </div>
      {!finalising && <p>{REASONS[attempt.finishReason] || 'Your exam is over.'}</p>}

      {results && (
        <div className="rounded-box border border-base-300">
          <div className="flex items-center justify-between border-b border-base-300 p-4">
            <span className="font-semibold">Score</span>
            <span className="text-2xl font-bold">
              {results.totalScore} <span className="text-base text-base-content/50">/ {results.maxScore}</span>
            </span>
          </div>
          <ul className="divide-y divide-base-300">
            {questions.map((q) => (
              <li key={q.problemId} className="flex items-center justify-between gap-2 p-3 text-sm">
                <span className="flex items-center gap-2">
                  Q{q.order}. {q.title} <DifficultyBadge difficulty={q.difficulty} />
                </span>
                <span className="font-mono">
                  {q.best ? `${q.best.score} / ${q.points} (${q.best.passed}/${q.best.total} tests)` : `0 / ${q.points}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!results && !finalising && <p className="text-sm text-base-content/60">Results will be published by the invigilator.</p>}

      <p className="text-sm text-base-content/60">You can close this window or call the invigilator.</p>
      <div>
        <button className="btn btn-ghost btn-sm" onClick={onSignOut}>
          <LogOut size={14} /> Sign out
        </button>
      </div>
    </FullPage>
  );
}
