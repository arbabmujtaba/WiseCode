import { useState } from 'react';
import { NavLink } from 'react-router';
import { Check, Flame, Lock, Pencil, Share2, Sparkles, Target, X } from 'lucide-react';
import { badgeIcon, motivationTone, tierMeta } from '../../lib/achievements';
import { useToast } from '../ui/Toast';
import { getErrorMessage } from '../../api/client';

// DaisyUI radial progress with a visible track (the plain component shows only a dot at 0%).
export function Ring({ value, size, thickness, tone = 'text-primary', label, children }) {
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <span className="absolute inset-0 rounded-full border-base-300" style={{ borderWidth: thickness }} aria-hidden="true" />
      <div
        className={`radial-progress absolute inset-0 ${tone} ${value > 0 ? '' : 'after:hidden'}`}
        style={{ '--value': value, '--size': size, '--thickness': thickness }}
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        {children}
      </div>
    </div>
  );
}

// Round medallion for a badge. Locked badges are greyed out.
export function BadgeMedal({ badge, size = 'md' }) {
  const Icon = badgeIcon(badge.icon);
  const tier = tierMeta(badge.tier);
  const dims = { sm: 'h-9 w-9', md: 'h-14 w-14', lg: 'h-20 w-20' }[size];
  const icon = { sm: 16, md: 24, lg: 34 }[size];
  return (
    <span
      className={`relative grid shrink-0 place-items-center rounded-full p-[3px] ${dims} ${
        badge.earned === false ? 'bg-base-300' : `bg-gradient-to-br ${tier.ring}`
      }`}
      aria-hidden="true"
    >
      <span className={`grid h-full w-full place-items-center rounded-full bg-base-100 ${badge.earned === false ? 'text-base-content/30' : tier.text}`}>
        <Icon size={icon} />
      </span>
      {badge.earned === false && (
        <span className="absolute -right-0.5 -bottom-0.5 grid h-5 w-5 place-items-center rounded-full border border-base-300 bg-base-200 text-base-content/50">
          <Lock size={10} />
        </span>
      )}
    </span>
  );
}

export function BadgeCard({ badge, onShare }) {
  const tier = tierMeta(badge.tier);
  const pct = Math.round((badge.current / badge.target) * 100);
  return (
    <li
      className={`flex gap-3 rounded-box border p-4 transition ${
        badge.earned ? 'border-base-300 bg-base-100' : 'border-dashed border-base-300 bg-base-100/50'
      }`}
    >
      <BadgeMedal badge={badge} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className={`font-semibold ${badge.earned ? '' : 'text-base-content/70'}`}>{badge.name}</p>
            <p className="text-xs text-base-content/60">{badge.description}</p>
          </div>
          <span className={`badge badge-xs badge-ghost shrink-0 ${badge.earned ? tier.text : ''}`}>{tier.label}</span>
        </div>
        {badge.earned ? (
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-base-content/50">Earned {new Date(badge.earnedAt).toLocaleDateString()}</span>
            {onShare && (
              <button className="btn btn-ghost btn-xs" onClick={() => onShare(badge)}>
                <Share2 size={12} /> Share
              </button>
            )}
          </div>
        ) : (
          <div className="mt-2">
            <div className="mb-0.5 flex justify-between text-[0.7rem] text-base-content/50">
              <span>Progress</span>
              <span className="tabular-nums">
                {badge.current}/{badge.target}
              </span>
            </div>
            <progress className="progress progress-primary h-1.5" value={pct} max={100} />
          </div>
        )}
      </div>
    </li>
  );
}

// Compact streak indicator for top bars. Links to the achievements page.
export function StreakChip({ progress }) {
  if (!progress) return null;
  const { current, activeToday, atRisk } = progress.streak;
  const { solvedToday, target, met } = progress.dailyGoal;
  const title = atRisk
    ? `Your ${current}-day streak ends tonight unless you submit today`
    : `${current}-day streak · daily goal ${solvedToday}/${target}`;
  return (
    <NavLink
      to="/achievements"
      className={`btn btn-ghost btn-sm gap-1.5 px-2 ${atRisk ? 'text-warning' : activeToday ? 'text-orange-400' : 'text-base-content/60'}`}
      title={title}
      aria-label={title}
    >
      <Flame size={17} className={atRisk ? 'animate-pulse' : ''} fill={activeToday ? 'currentColor' : 'none'} />
      <span className="font-semibold tabular-nums">{current}</span>
      <span
        className={`hidden items-center gap-0.5 text-xs font-normal sm:flex ${met ? 'text-success' : 'text-base-content/60'}`}
        aria-hidden="true"
      >
        <Target size={13} />
        {solvedToday}/{target}
      </span>
    </NavLink>
  );
}

export function MotivationBanner({ motivation, action }) {
  if (!motivation) return null;
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-box border p-4 ${motivationTone(motivation.tone)}`} role="status">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-base-100/70">
        <Sparkles size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{motivation.title}</p>
        <p className="text-sm text-base-content/70">{motivation.message}</p>
      </div>
      {action}
    </div>
  );
}

const GOAL_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const weekday = (key) => new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' });

export function DailyGoalCard({ progress, onSetGoal, compact = false }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(progress.dailyGoal.target);
  const [saving, setSaving] = useState(false);
  const { solvedToday, target, met, daysMetThisWeek } = progress.dailyGoal;
  const pct = Math.min(100, Math.round((solvedToday / target) * 100));

  const save = async () => {
    setSaving(true);
    try {
      await onSetGoal(Number(value));
      toast.success(`Daily goal set to ${value} problem${Number(value) === 1 ? '' : 's'}`);
      setEditing(false);
    } catch (e) {
      toast.error(getErrorMessage(e, 'Could not update your goal'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card border border-base-300 bg-base-100">
      <div className="card-body gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="card-title text-base">
            <Target size={18} /> Daily goal
          </h2>
          {onSetGoal && !editing && (
            <button
              className="btn btn-ghost btn-xs"
              onClick={() => {
                setValue(target);
                setEditing(true);
              }}
              aria-label="Change daily goal"
            >
              <Pencil size={12} /> Edit
            </button>
          )}
        </div>

        {editing ? (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="goal-select" className="text-sm text-base-content/70">
              Problems per day
            </label>
            <select id="goal-select" className="select select-sm w-20" value={value} onChange={(e) => setValue(e.target.value)}>
              {GOAL_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <button className="btn btn-primary btn-sm btn-square" onClick={save} disabled={saving} aria-label="Save goal">
              {saving ? <span className="loading loading-spinner loading-xs" /> : <Check size={14} />}
            </button>
            <button className="btn btn-ghost btn-sm btn-square" onClick={() => setEditing(false)} aria-label="Cancel">
              <X size={14} />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <Ring value={pct} size={compact ? '4.5rem' : '5.5rem'} thickness="0.45rem" tone={met ? 'text-success' : 'text-primary'} label="Daily goal progress">
              <span className="text-center text-base-content">
                <span className="block text-lg leading-none font-bold tabular-nums">
                  {solvedToday}/{target}
                </span>
                <span className="text-[0.6rem] text-base-content/60">today</span>
              </span>
            </Ring>
            <div className="min-w-0 text-sm">
              <p className="font-medium">
                {met ? 'Goal complete. Nice work!' : `${target - solvedToday} more problem${target - solvedToday === 1 ? '' : 's'} to go`}
              </p>
              <p className="text-xs text-base-content/60">
                Met on {daysMetThisWeek} of the last 7 days
              </p>
            </div>
          </div>
        )}

        <ol className="flex justify-between gap-1" aria-label="Last 7 days">
          {progress.week.map((d) => (
            <li key={d.date} className="flex flex-1 flex-col items-center gap-1">
              <span
                className={`grid h-7 w-full max-w-9 place-items-center rounded-md text-[0.65rem] font-semibold ${
                  d.goalMet ? 'bg-success text-success-content' : d.submissions ? 'bg-primary/30' : 'bg-base-300/70 text-base-content/40'
                }`}
                title={`${d.date}: ${d.solved} solved, ${d.submissions} submission${d.submissions === 1 ? '' : 's'}`}
              >
                {d.goalMet ? <Check size={12} /> : d.solved || ''}
              </span>
              <span className={`text-[0.65rem] ${d.date === progress.today ? 'font-bold text-primary' : 'text-base-content/50'}`}>
                {weekday(d.date)}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function StreakCard({ progress, onShare }) {
  const { current, longest, activeToday, atRisk } = progress.streak;
  return (
    <section className="card border border-base-300 bg-base-100">
      <div className="card-body gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="card-title text-base">
            <Flame size={18} className="text-orange-400" /> Coding streak
          </h2>
          {onShare && current > 0 && (
            <button className="btn btn-ghost btn-xs" onClick={onShare}>
              <Share2 size={12} /> Share
            </button>
          )}
        </div>
        <div className="flex items-end gap-6">
          <div>
            <div className="flex items-baseline gap-1">
              <span className="text-4xl font-extrabold tabular-nums">{current}</span>
              <span className="text-sm text-base-content/60">day{current === 1 ? '' : 's'}</span>
            </div>
            <p className="text-xs text-base-content/50">current</p>
          </div>
          <div>
            <div className="text-xl font-bold tabular-nums">{longest}</div>
            <p className="text-xs text-base-content/50">longest</p>
          </div>
        </div>
        <p className={`text-sm ${atRisk ? 'text-warning' : activeToday ? 'text-success' : 'text-base-content/60'}`}>
          {atRisk
            ? 'Submit anything today to keep your streak alive.'
            : activeToday
              ? 'You have coded today. Streak safe!'
              : 'Make a submission to start a new streak.'}
        </p>
      </div>
    </section>
  );
}

export function MilestoneBar({ milestone }) {
  const { current, previous, next } = milestone;
  if (!next) {
    return <p className="text-sm text-base-content/70">You have passed every milestone. Legendary.</p>;
  }
  const pct = Math.round(((current - previous) / (next - previous)) * 100);
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span className="text-base-content/70">
          Next milestone: <span className="font-semibold text-base-content">{next} solved</span>
        </span>
        <span className="tabular-nums text-base-content/60">
          {current}/{next}
        </span>
      </div>
      <progress className="progress progress-accent" value={pct} max={100} aria-label="Progress to next milestone" />
    </div>
  );
}
