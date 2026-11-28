import { useMemo, useState } from 'react';
import { Send } from 'lucide-react';
import axiosClient, { getErrorMessage } from '../../api/client';
import { POST_TYPES } from '../../lib/feed';
import { useProblems } from '../../hooks/useProblems';
import { useProgress } from '../../hooks/useProgress';
import { useCelebrate } from '../../hooks/useCelebrate';
import { useToast } from '../ui/Toast';
import { BadgeMedal } from '../achievements';

const MAX_TEXT = 1000;

const PLACEHOLDERS = {
  general: 'What are you working on? Share a tip, a question or a win…',
  solution: 'What was the key insight? (optional)',
  challenge: 'Why should people try this one? (optional)',
  achievement: 'Say something about it (optional)',
  streak: 'How are you keeping it going? (optional)',
  contest: 'How did it go? (optional)',
};

// Problem dropdown with a text filter (the problem list can be long).
function ProblemPicker({ id, problems, value, onChange, emptyLabel }) {
  const [filter, setFilter] = useState('');
  const shown = useMemo(() => {
    const term = filter.trim().toLowerCase();
    const list = term ? problems.filter((p) => p.title.toLowerCase().includes(term)) : problems;
    const selected = problems.find((p) => p._id === value);
    const top = list.slice(0, 100);
    return selected && !top.includes(selected) ? [selected, ...top] : top;
  }, [problems, filter, value]);

  if (!problems.length) return <p className="text-sm text-base-content/60">{emptyLabel}</p>;

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <input
        type="search"
        className="input input-sm sm:w-44"
        placeholder="Filter problems…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        aria-label="Filter problems"
      />
      <select id={id} className="select select-sm flex-1" value={value} onChange={(e) => onChange(e.target.value)} required>
        <option value="">Choose a problem…</option>
        {shown.map((p) => (
          <option key={p._id} value={p._id}>
            {p.title} ({p.difficulty})
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Form for creating a feed post of any type.
 * @param initial  optional preset: { type, problemId, badge, text }
 * @param onPosted (post) => void
 * @param lockType hide the type picker (used by share shortcuts)
 */
export default function PostComposer({ initial = {}, onPosted, lockType = false, autoFocus = false }) {
  const toast = useToast();
  const celebrate = useCelebrate();
  const { problems, solved } = useProblems();
  const { progress } = useProgress();

  const [type, setType] = useState(initial.type || 'general');
  const [text, setText] = useState(initial.text || '');
  const [problemId, setProblemId] = useState(initial.problemId || '');
  const [includeCode, setIncludeCode] = useState(true);
  const [badge, setBadge] = useState(initial.badge || '');
  const [contest, setContest] = useState({ name: '', platform: '', rank: '', solved: '', total: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const solvedProblems = useMemo(() => problems.filter((p) => solved.has(p._id)), [problems, solved]);
  const earnedBadges = useMemo(() => (progress?.badges || []).filter((b) => b.earned), [progress]);
  const streak = progress?.streak?.current ?? 0;

  const canSubmit =
    !busy &&
    ((type === 'general' && text.trim()) ||
      ((type === 'solution' || type === 'challenge') && problemId) ||
      (type === 'achievement' && badge) ||
      (type === 'streak' && streak > 0) ||
      (type === 'contest' && contest.name.trim()));

  const reset = () => {
    setText('');
    setProblemId('');
    setBadge('');
    setContest({ name: '', platform: '', rank: '', solved: '', total: '' });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError('');
    const body = { type, text: text.trim() };
    if (type === 'solution') Object.assign(body, { problemId, includeCode });
    if (type === 'challenge') body.problemId = problemId;
    if (type === 'achievement') body.badge = badge;
    if (type === 'contest') {
      const num = (v) => (v === '' ? undefined : Number(v));
      body.contest = { name: contest.name.trim(), platform: contest.platform.trim(), rank: num(contest.rank), solved: num(contest.solved), total: num(contest.total) };
    }
    try {
      const { data } = await axiosClient.post('/feed', body);
      toast.success('Shared to the feed');
      celebrate(data.progress);
      reset();
      onPosted?.(data.post);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not share your post'));
    } finally {
      setBusy(false);
    }
  };

  const setContestField = (k) => (e) => setContest((c) => ({ ...c, [k]: e.target.value }));

  return (
    <form onSubmit={submit} className="space-y-3">
      {!lockType && (
        <div role="radiogroup" aria-label="Post type" className="flex flex-wrap gap-1.5">
          {POST_TYPES.map(({ id, label, icon: Icon, description }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={type === id}
              title={description}
              className={`btn btn-xs gap-1 ${type === id ? 'btn-primary' : 'btn-ghost border-base-300'}`}
              onClick={() => {
                setType(id);
                setError('');
              }}
            >
              <Icon size={12} /> {label}
            </button>
          ))}
        </div>
      )}

      {type === 'solution' && (
        <div className="space-y-2">
          <ProblemPicker
            id="compose-problem"
            problems={solvedProblems}
            value={problemId}
            onChange={setProblemId}
            emptyLabel="Solve a problem first, then you can share your solution here."
          />
          {solvedProblems.length > 0 && (
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="checkbox checkbox-sm" checked={includeCode} onChange={(e) => setIncludeCode(e.target.checked)} />
              Attach my latest accepted code (hidden from people who have not solved it yet)
            </label>
          )}
        </div>
      )}

      {type === 'challenge' && (
        <ProblemPicker id="compose-problem" problems={problems} value={problemId} onChange={setProblemId} emptyLabel="Loading problems…" />
      )}

      {type === 'achievement' &&
        (earnedBadges.length ? (
          <div role="radiogroup" aria-label="Badge" className="flex flex-wrap gap-2">
            {earnedBadges.map((b) => (
              <button
                key={b.key}
                type="button"
                role="radio"
                aria-checked={badge === b.key}
                onClick={() => setBadge(b.key)}
                className={`flex items-center gap-2 rounded-box border px-2 py-1.5 text-left text-sm transition ${
                  badge === b.key ? 'border-primary bg-primary/10' : 'border-base-300 hover:border-primary/50'
                }`}
              >
                <BadgeMedal badge={b} size="sm" />
                <span className="font-medium">{b.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-base-content/60">You have not earned a badge yet. Solve a problem to get your first one.</p>
        ))}

      {type === 'streak' && (
        <p className={`text-sm ${streak ? '' : 'text-base-content/60'}`}>
          {streak
            ? `You will share your current ${streak}-day streak. 🔥`
            : 'You do not have an active streak. Make a submission today to start one.'}
        </p>
      )}

      {type === 'contest' && (
        <div className="grid gap-2 sm:grid-cols-2">
          <input className="input input-sm" placeholder="Contest name (e.g. Weekly Contest 420)" value={contest.name} onChange={setContestField('name')} maxLength={80} required aria-label="Contest name" />
          <input className="input input-sm" placeholder="Platform (e.g. LeetCode)" value={contest.platform} onChange={setContestField('platform')} maxLength={40} aria-label="Platform" />
          <input className="input input-sm" type="number" min={1} placeholder="Rank" value={contest.rank} onChange={setContestField('rank')} aria-label="Rank" />
          <div className="flex items-center gap-2">
            <input className="input input-sm" type="number" min={0} max={50} placeholder="Solved" value={contest.solved} onChange={setContestField('solved')} aria-label="Problems solved" />
            <span className="text-base-content/50">/</span>
            <input className="input input-sm" type="number" min={1} max={50} placeholder="Total" value={contest.total} onChange={setContestField('total')} aria-label="Total problems" />
          </div>
        </div>
      )}

      <textarea
        className="textarea w-full resize-y"
        rows={type === 'general' ? 3 : 2}
        placeholder={PLACEHOLDERS[type]}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={MAX_TEXT}
        aria-label="Post text"
        autoFocus={autoFocus}
      />

      {error && (
        <div role="alert" className="alert alert-error alert-soft py-2 text-sm">
          {error}
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-base-content/50 tabular-nums">
          {text.length}/{MAX_TEXT}
        </span>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!canSubmit}>
          {busy ? <span className="loading loading-spinner loading-xs" /> : <Send size={14} />} Post
        </button>
      </div>
    </form>
  );
}
