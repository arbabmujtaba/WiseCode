import { useState } from 'react';
import { Bot, Lightbulb, RotateCcw, Sparkles } from 'lucide-react';
import axiosClient, { getErrorMessage } from '../../api/client';
import Markdown from '../ui/Markdown';

const MAX_LEVEL = 3;
const LEVEL_NAMES = ['Nudge', 'Diagnosis', 'Fix direction'];
const CATEGORY_LABELS = {
  logic: 'Logic',
  'edge-case': 'Edge case',
  'off-by-one': 'Off by one',
  complexity: 'Complexity',
  syntax: 'Syntax',
  runtime: 'Runtime error',
  'output-format': 'Output format',
  approach: 'Approach',
};

const storageKey = (pid) => `wisecode:hints:${pid}`;

const readHints = (pid) => {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey(pid))) || [];
  } catch {
    return [];
  }
};

// Called when the problem is solved so the next attempt starts fresh.
// eslint-disable-next-line react-refresh/only-export-components
export const clearHints = (pid) => sessionStorage.removeItem(storageKey(pid));

/**
 * Progressive AI hints for a failing Run or Submit. Each request asks for the next level
 * (nudge -> diagnosis -> fix direction); the server never returns a full solution.
 * @param kind        'run' | 'submit'
 * @param request     body fields for POST /ai/hint besides problemId/level/previousHints
 *                    (run: { code, language, run }, submit: { submissionId })
 * @param onFocusLine (lineNumber) => void, reveals a line in the editor
 * @param onAskTutor  (prompt) => void, continues in the AI tutor chat
 */
export default function SmartHints({ problemId, kind, request, onFocusLine, onAskTutor }) {
  const [hints, setHints] = useState(() => readHints(problemId));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const save = (list) => {
    setHints(list);
    sessionStorage.setItem(storageKey(problemId), JSON.stringify(list));
  };

  const next = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await axiosClient.post('/ai/hint', {
        problemId,
        level: hints.length + 1,
        previousHints: hints.map((h) => h.hint),
        ...request,
      });
      save([...hints, { ...data.hint, kind }]);
    } catch (e) {
      setError(getErrorMessage(e, 'Could not get a hint right now.'));
    } finally {
      setLoading(false);
    }
  };

  const level = hints.length;
  const done = level >= MAX_LEVEL;

  return (
    <section className="rounded-box border border-warning/40 bg-warning/5 p-4" aria-labelledby="hints-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id="hints-title" className="flex items-center gap-2 font-semibold">
          <Lightbulb size={16} className="text-warning" /> Smart hints
        </h4>
        <ol className="flex items-center gap-1" aria-label={`Hint ${level} of ${MAX_LEVEL}`}>
          {LEVEL_NAMES.map((name, i) => (
            <li
              key={name}
              title={name}
              className={`h-1.5 w-8 rounded-full ${i < level ? 'bg-warning' : 'bg-base-300'}`}
              aria-label={`${name}${i < level ? ' (shown)' : ''}`}
            />
          ))}
        </ol>
      </div>

      {level === 0 && (
        <p className="mt-1 text-sm text-base-content/70">
          Stuck on this {kind === 'run' ? 'run' : 'submission'}? Hints start small and get more specific. None of them give away the
          full solution.
        </p>
      )}

      {hints.length > 0 && (
        <ol className="mt-3 space-y-3">
          {hints.map((h, i) => (
            <li key={i} className="rounded-lg border border-base-300 bg-base-100 p-3">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="badge badge-warning badge-soft badge-sm">
                  {i + 1}. {LEVEL_NAMES[i]}
                </span>
                <span className="text-sm font-semibold">{h.title}</span>
                <span className="badge badge-ghost badge-xs">{CATEGORY_LABELS[h.category] || h.category}</span>
              </div>
              <Markdown text={h.hint} />
              {h.focusLines?.length > 0 && onFocusLine && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-base-content/60">
                  Look at line{h.focusLines.length > 1 ? 's' : ''}
                  {h.focusLines.map((n) => (
                    <button key={n} className="btn btn-ghost btn-xs px-1.5 font-mono" onClick={() => onFocusLine(n)}>
                      {n}
                    </button>
                  ))}
                  {h.kind === 'submit' && <span className="opacity-70">(of the submitted code)</span>}
                </div>
              )}
              {h.encouragement && <p className="mt-1.5 text-xs text-base-content/60 italic">{h.encouragement}</p>}
            </li>
          ))}
        </ol>
      )}

      {error && (
        <div role="alert" className="alert alert-error alert-soft mt-3 py-2 text-sm">
          {error}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!done ? (
          <button className="btn btn-warning btn-sm" onClick={next} disabled={loading}>
            {loading ? <span className="loading loading-spinner loading-xs" /> : <Sparkles size={14} />}
            {level === 0 ? 'Get a hint' : `Next hint: ${LEVEL_NAMES[level]}`}
          </button>
        ) : (
          onAskTutor && (
            <button
              className="btn btn-ghost btn-sm border-base-300"
              onClick={() =>
                onAskTutor(
                  `I used all ${MAX_LEVEL} smart hints and I'm still stuck. The last hint was:\n"${hints[hints.length - 1].hint}"\n\nCan you walk me through what to change, step by step, without writing the whole solution?`
                )
              }
            >
              <Bot size={14} /> Still stuck? Ask the AI tutor
            </button>
          )
        )}
        {hints.length > 0 && (
          <button className="btn btn-ghost btn-xs" onClick={() => save([])} disabled={loading}>
            <RotateCcw size={12} /> Start over
          </button>
        )}
      </div>
    </section>
  );
}
