import { useMemo, useState } from 'react';
import { NavLink } from 'react-router';
import { Award, CheckCircle2, Flag, Mic, Send, Trophy } from 'lucide-react';
import { useProgress } from '../hooks/useProgress';
import { BADGE_CATEGORIES } from '../lib/achievements';
import { ErrorState, PageSpinner, StatCard } from '../components/ui';
import { BadgeCard, DailyGoalCard, MilestoneBar, MotivationBanner, Ring, StreakCard } from '../components/achievements';
import ShareDialog from '../components/feed/ShareDialog';

function Achievements() {
  const { progress, loading, error, reload, setGoal } = useProgress();
  const [share, setShare] = useState(null);
  const [filter, setFilter] = useState('all');

  const groups = useMemo(() => {
    const badges = progress?.badges || [];
    const shown = filter === 'earned' ? badges.filter((b) => b.earned) : filter === 'locked' ? badges.filter((b) => !b.earned) : badges;
    return BADGE_CATEGORIES.map((c) => ({ ...c, badges: shown.filter((b) => b.category === c.id) })).filter((g) => g.badges.length);
  }, [progress, filter]);

  if (loading) return <PageSpinner label="Loading your achievements…" />;
  if (error && !progress) return <ErrorState message={error} onRetry={reload} />;

  const earned = progress.badges.filter((b) => b.earned).length;
  const t = progress.totals;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold">
            <Trophy size={26} className="text-warning" /> Achievements
          </h1>
          <p className="text-base-content/60">Daily goals, streaks, badges and milestones.</p>
        </div>
        <NavLink to="/problems" className="btn btn-primary btn-sm">
          Solve a problem
        </NavLink>
      </div>

      <MotivationBanner motivation={progress.motivation} />

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        <DailyGoalCard progress={progress} onSetGoal={setGoal} />
        <StreakCard progress={progress} onShare={() => setShare({ type: 'streak' })} />
        <section className="card border border-base-300 bg-base-100 md:col-span-2 lg:col-span-1">
          <div className="card-body gap-4">
            <h2 className="card-title text-base">
              <Flag size={18} /> Milestones
            </h2>
            <MilestoneBar milestone={progress.milestone} />
            <div className="flex items-center gap-3">
              <Ring value={Math.round((earned / progress.badges.length) * 100)} size="4rem" thickness="0.4rem" tone="text-warning" label="Badges earned">
                <span className="text-sm font-bold text-base-content">{earned}</span>
              </Ring>
              <p className="text-sm text-base-content/70">
                {earned} of {progress.badges.length} badges earned
              </p>
            </div>
          </div>
        </section>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={CheckCircle2} label="Problems solved" value={t.solved} hint={`${t.easy} easy · ${t.medium} medium · ${t.hard} hard`} tone="text-success" />
        <StatCard icon={Send} label="Submissions" value={t.submissions} hint={`${t.accepted} accepted`} tone="text-info" />
        <StatCard icon={Award} label="Topics covered" value={t.topics} hint={`${t.languages} language${t.languages === 1 ? '' : 's'} used`} tone="text-primary" />
        <StatCard icon={Mic} label="Approaches explained" value={t.explanations} hint={`${t.strongExplanations} rated ready to code`} tone="text-secondary" />
      </div>

      <section aria-labelledby="badges-title" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="badges-title" className="text-xl font-bold">
            Badges
          </h2>
          <div role="tablist" className="tabs tabs-box tabs-sm">
            {['all', 'earned', 'locked'].map((f) => (
              <button
                key={f}
                role="tab"
                aria-selected={filter === f}
                className={`tab capitalize ${filter === f ? 'tab-active' : ''}`}
                onClick={() => setFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        {groups.length === 0 && <p className="text-sm text-base-content/60">No badges here yet.</p>}
        {groups.map((g) => (
          <div key={g.id}>
            <h3 className="mb-2 text-sm font-semibold text-base-content/60">{g.label}</h3>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {g.badges.map((b) => (
                <BadgeCard key={b.key} badge={b} onShare={(badge) => setShare({ type: 'achievement', badge: badge.key })} />
              ))}
            </ul>
          </div>
        ))}
      </section>

      <ShareDialog share={share} onClose={() => setShare(null)} />
    </div>
  );
}

export default Achievements;
