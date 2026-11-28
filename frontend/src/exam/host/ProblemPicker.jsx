import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { DifficultyBadge } from '../../components/ui';
import { TAGS, tagLabel } from '../../lib/constants';
import { errorMessage, host } from '../api';

// Problem-bank picker with search, difficulty and tag filters. `selected` is a Set of ids;
// `onToggle(problem)` adds/removes; `onSeen(problems)` lets the parent cache summaries.
export default function ProblemPicker({ selected, onToggle, onSeen }) {
  const [search, setSearch] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [tag, setTag] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ problems: [], total: 0, limit: 20 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      host
        .problems({ search: search || undefined, difficulty: difficulty || undefined, tag: tag || undefined, page, limit: 20 })
        .then((d) => {
          if (cancelled) return;
          setResult(d);
          setError('');
          onSeen?.(d.problems);
        })
        .catch((e) => !cancelled && setError(errorMessage(e, 'Could not load problems')))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, difficulty, tag, page]);

  const pages = Math.max(1, Math.ceil(result.total / (result.limit || 20)));

  return (
    <div className="space-y-2 rounded-box border border-base-300 p-3">
      <div className="flex flex-wrap gap-2">
        <label className="input input-sm min-w-48 flex-1">
          <Search size={14} className="opacity-50" />
          <input
            type="search"
            placeholder="Search problems"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <select className="select select-sm w-32" value={difficulty} onChange={(e) => (setDifficulty(e.target.value), setPage(1))}>
          <option value="">Any difficulty</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        <select className="select select-sm w-40" value={tag} onChange={(e) => (setTag(e.target.value), setPage(1))}>
          <option value="">Any tag</option>
          {TAGS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="text-sm text-error">{error}</p>}
      <ul className="max-h-64 divide-y divide-base-300 overflow-y-auto">
        {result.problems.map((p) => (
          <li key={p.id}>
            <label className="flex cursor-pointer items-center gap-2 px-1 py-1.5 text-sm hover:bg-base-200">
              <input type="checkbox" className="checkbox checkbox-sm" checked={selected.has(p.id)} onChange={() => onToggle(p)} />
              <span className="min-w-0 flex-1 truncate">{p.title}</span>
              <DifficultyBadge difficulty={p.difficulty} />
              <span className="hidden text-xs text-base-content/50 md:inline">{p.tags.map(tagLabel).join(', ')}</span>
              <span className={`text-xs ${p.hiddenCount ? 'text-base-content/50' : 'text-error'}`}>{p.hiddenCount} hidden</span>
            </label>
          </li>
        ))}
        {!loading && !result.problems.length && <li className="py-4 text-center text-sm text-base-content/50">No problems match.</li>}
      </ul>
      <div className="flex items-center justify-between text-xs text-base-content/60">
        <span>
          {result.total} problem{result.total === 1 ? '' : 's'} {loading && <span className="loading loading-spinner loading-xs" />}
        </span>
        <div className="join">
          <button type="button" className="btn join-item btn-xs" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            «
          </button>
          <span className="btn join-item btn-xs no-animation">
            {page}/{pages}
          </span>
          <button type="button" className="btn join-item btn-xs" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            »
          </button>
        </div>
      </div>
    </div>
  );
}
