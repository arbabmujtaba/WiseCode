import { Flame, Share2, Swords, Target } from 'lucide-react';
import { BadgeMedal } from '../achievements';

// Shown under an accepted submission: goal/streak status, newly unlocked badges and share shortcuts.
export default function AcceptedActions({ progress, onShare }) {
  const goal = progress?.dailyGoal;
  const streak = progress?.streak;
  const badges = progress?.newBadges || [];

  return (
    <div className="space-y-3">
      {(goal || streak) && (
        <div className="flex flex-wrap gap-2 text-sm">
          {streak && (
            <span className="badge badge-soft badge-warning gap-1">
              <Flame size={12} /> {streak.current}-day streak
            </span>
          )}
          {goal && (
            <span className={`badge badge-soft gap-1 ${goal.met ? 'badge-success' : 'badge-info'}`}>
              <Target size={12} /> Daily goal {goal.solvedToday}/{goal.target}
              {goal.met ? ' · done' : ''}
            </span>
          )}
        </div>
      )}

      {badges.length > 0 && (
        <ul className="space-y-2" aria-label="Badges unlocked">
          {badges.map((b) => (
            <li key={b.key} className="flex items-center gap-3 rounded-box border border-warning/40 bg-warning/5 p-3">
              <BadgeMedal badge={{ ...b, earned: true }} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Badge unlocked: {b.name}</p>
                <p className="text-xs text-base-content/60">{b.description}</p>
              </div>
              <button className="btn btn-ghost btn-xs" onClick={() => onShare({ type: 'achievement', badge: b.key })}>
                <Share2 size={12} /> Share
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <button className="btn btn-sm btn-ghost border-base-300" onClick={() => onShare({ type: 'solution' })}>
          <Share2 size={14} /> Share solution
        </button>
        <button className="btn btn-sm btn-ghost border-base-300" onClick={() => onShare({ type: 'challenge' })}>
          <Swords size={14} /> Challenge others
        </button>
      </div>
    </div>
  );
}
