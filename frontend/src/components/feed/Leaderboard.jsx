import { useEffect, useState } from 'react';
import { Crown, Trophy } from 'lucide-react';
import axiosClient, { getErrorMessage } from '../../api/client';
import { Avatar } from './PostCard';

const PERIODS = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'all', label: 'All time' },
];

const MEDALS = ['text-yellow-400', 'text-slate-300', 'text-orange-400'];

// Top solvers by distinct problems accepted in the period.
export default function Leaderboard() {
  const [period, setPeriod] = useState('week');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError('');
    axiosClient
      .get('/feed/leaderboard', { params: { period } })
      .then(({ data: d }) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(getErrorMessage(e, 'Could not load the leaderboard')));
    return () => {
      cancelled = true;
    };
  }, [period]);

  return (
    <section className="card border border-base-300 bg-base-100">
      <div className="card-body gap-3">
        <h2 className="card-title text-base">
          <Trophy size={18} className="text-warning" /> Top solvers
        </h2>
        <div role="tablist" className="tabs tabs-box tabs-xs w-fit">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              role="tab"
              aria-selected={period === p.id}
              className={`tab ${period === p.id ? 'tab-active' : ''}`}
              onClick={() => setPeriod(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        {error ? (
          <p className="text-sm text-error">{error}</p>
        ) : !data ? (
          <div className="flex justify-center py-6">
            <span className="loading loading-spinner text-primary" />
          </div>
        ) : !data.leaders.length ? (
          <p className="py-4 text-center text-sm text-base-content/60">No solves yet in this period. Be the first!</p>
        ) : (
          <ol className="space-y-1">
            {data.leaders.map((l) => (
              <li
                key={l.user._id}
                className={`flex items-center gap-3 rounded-lg px-2 py-1.5 ${l.me ? 'bg-primary/10' : ''}`}
              >
                <span className={`w-5 text-center text-sm font-bold tabular-nums ${MEDALS[l.rank - 1] || 'text-base-content/50'}`}>
                  {l.rank === 1 ? <Crown size={16} className="mx-auto" aria-label="1" /> : l.rank}
                </span>
                <Avatar author={l.user} size="w-7" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {l.user.name}
                  {l.me && <span className="font-normal text-base-content/50"> (you)</span>}
                </span>
                <span className="text-sm tabular-nums text-base-content/70">{l.solved}</span>
              </li>
            ))}
          </ol>
        )}

        {data && !data.leaders.some((l) => l.me) && (
          <p className="border-t border-base-300 pt-2 text-xs text-base-content/60">
            {data.me.rank ? `You are #${data.me.rank} with ${data.me.solved} solved.` : 'Solve a problem to join the board.'}
          </p>
        )}
      </div>
    </section>
  );
}
