import { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router';
import { AlertCircle, Inbox, RotateCw } from 'lucide-react';
import { difficultyMeta, statusMeta, tagLabel } from '../../lib/constants';

export function Logo({ to = '/', size = 'md' }) {
  const big = size === 'lg';
  return (
    <NavLink to={to} className="flex items-center gap-2 font-bold tracking-tight" aria-label="WiseCode home">
      <span
        className={`logo-mark grid place-items-center rounded-lg bg-gradient-to-br from-primary via-secondary to-accent text-primary-content ${
          big ? 'h-10 w-10 text-lg' : 'h-8 w-8 text-sm'
        }`}
        aria-hidden="true"
      >
        {'</>'}
      </span>
      <span className={big ? 'text-2xl' : 'text-lg'}>
        Wise<span className="text-gradient">Code</span>
      </span>
    </NavLink>
  );
}

export const DifficultyBadge = ({ difficulty, className = '' }) => {
  const m = difficultyMeta(difficulty);
  return <span className={`badge badge-soft ${m.badge} badge-sm font-medium ${className}`}>{m.label}</span>;
};

export const TagBadge = ({ tag }) => <span className="badge badge-ghost badge-sm">{tagLabel(tag)}</span>;

export const StatusBadge = ({ status }) => {
  const m = statusMeta(status);
  return <span className={`badge badge-soft ${m.badge} badge-sm font-medium`}>{m.label}</span>;
};

export const PageSpinner = ({ label = 'Loading…' }) => (
  <div className="flex min-h-[40vh] flex-col items-center justify-center gap-5 text-base-content/60" role="status">
    <div className="loader-orbit" aria-hidden="true">
      <i />
      <i />
      <i />
      <span className="logo-mark grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-primary via-secondary to-accent text-sm font-bold text-primary-content">
        {'</>'}
      </span>
    </div>
    <span className="text-sm tracking-wide">{label}</span>
  </div>
);

export const EmptyState = ({ icon: Icon = Inbox, title, children }) => (
  <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-base-content/60">
    <span className="float-y mb-1 grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-primary/15 to-secondary/10 ring-1 ring-primary/20">
      <Icon size={30} aria-hidden="true" className="text-primary/80" />
    </span>
    <p className="font-medium text-base-content/80">{title}</p>
    {children && <div className="text-sm">{children}</div>}
  </div>
);

export const ErrorState = ({ message, onRetry }) => (
  <div role="alert" className="alert alert-error alert-soft">
    <AlertCircle size={18} aria-hidden="true" />
    <span>{message}</span>
    {onRetry && (
      <button className="btn btn-sm" onClick={onRetry}>
        <RotateCw size={14} /> Retry
      </button>
    )}
  </div>
);

// Animates a number from 0 to `value` when it first appears or changes. Non-numbers render as-is.
export function CountUp({ value, duration = 900 }) {
  const numeric = typeof value === 'number' && Number.isFinite(value);
  const [shown, setShown] = useState(numeric ? 0 : value);
  const from = useRef(0);

  useEffect(() => {
    if (!numeric) return setShown(value);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setShown(value);
    const start = performance.now();
    const begin = from.current;
    let raf;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(begin + (value - begin) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, numeric, duration]);

  if (!numeric) return value;
  return Number.isInteger(value) ? Math.round(shown).toLocaleString() : shown.toFixed(1);
}

export const StatCard = ({ icon: Icon, label, value, hint, tone = 'text-primary' }) => (
  <div className="card border border-base-300 bg-base-100" data-tilt>
    <div className="card-body flex-row items-center gap-4 p-5">
      {Icon && (
        <div className={`stat-icon grid h-11 w-11 place-items-center rounded-xl bg-base-200 ${tone}`}>
          <Icon size={22} aria-hidden="true" />
        </div>
      )}
      <div className="min-w-0">
        <div className="text-sm text-base-content/60">{label}</div>
        <div className="text-2xl font-bold leading-tight tabular-nums">
          <CountUp value={value} />
        </div>
        {hint && <div className="truncate text-xs text-base-content/50">{hint}</div>}
      </div>
    </div>
  </div>
);
