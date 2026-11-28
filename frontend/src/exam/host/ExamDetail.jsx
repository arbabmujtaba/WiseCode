import { useCallback, useEffect, useState } from 'react';
import { NavLink, useParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Pencil,
  Play,
  Pause,
  Projector,
  RefreshCw,
  Send,
  Square,
  TimerReset,
  Undo2,
} from 'lucide-react';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { ErrorState, PageSpinner } from '../../components/ui';
import { useToast } from '../../components/ui/Toast';
import { errorMessage, host } from '../api';
import { examLanguage, formatClock } from '../lib';
import { useExamConfig } from '../useExamConfig';
import { StatusPill } from './common';
import { useRemaining } from './useRemaining';
import QrCode from './QrCode';
import Candidates from './Candidates';
import Monitor from './Monitor';
import Results from './Results';
import Plagiarism from './Plagiarism';

const TABS = [
  ['', 'Overview'],
  ['candidates', 'Candidates'],
  ['monitor', 'Live monitor'],
  ['results', 'Results'],
  ['plagiarism', 'Plagiarism'],
];

const ACTIONS = {
  open: { label: 'Publish (open sign-in)', Icon: Send, tone: 'btn-primary', text: 'Students can sign in and wait in the lobby. Questions stay hidden until you start.' },
  unpublish: { label: 'Back to draft', Icon: Undo2, tone: 'btn-ghost', text: 'Sign-in closes and the exam can be edited again.' },
  start: { label: 'Start exam', Icon: Play, tone: 'btn-success', text: 'The timer starts for everyone now.' },
  pause: { label: 'Pause', Icon: Pause, tone: 'btn-warning', text: 'All students see a pause screen and their timers stop.' },
  resume: { label: 'Resume', Icon: Play, tone: 'btn-success', text: 'Timers continue; the end time moves by the length of the pause.' },
  end: { label: 'End exam', Icon: Square, tone: 'btn-error', text: 'The exam ends for everyone now. Unsubmitted drafts are submitted automatically. This cannot be undone.' },
};
const AVAILABLE = {
  draft: ['open'],
  open: ['start', 'unpublish', 'end'],
  running: ['pause', 'end'],
  paused: ['resume', 'end'],
  ended: [],
};

function Overview({ exam, reload, setExam }) {
  const toast = useToast();
  const config = useExamConfig();
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [minutes, setMinutes] = useState(5);
  const remaining = useRemaining(exam.clock);
  const url = config.lanUrls?.[0] || window.location.origin;

  const run = async () => {
    setBusy(true);
    try {
      if (confirm.action === 'regenerate') {
        const { accessCode } = await host.regenerateCode(exam.id);
        setExam((e) => ({ ...e, accessCode }));
        toast.success(`New access code: ${accessCode}`);
      } else if (confirm.action === 'extend') {
        setExam(await host.control(exam.id, 'extend', { minutes }));
        toast.success(`Extended by ${minutes} minutes for everyone`);
      } else {
        setExam(await host.control(exam.id, confirm.action));
        toast.success(`${ACTIONS[confirm.action].label}: done`);
      }
      setConfirm(null);
    } catch (err) {
      toast.error(errorMessage(err, 'Action failed'));
      reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="card border border-base-300 bg-base-100 lg:col-span-2">
        <div className="card-body gap-4">
          <h2 className="card-title">Controls</h2>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2 text-lg">
              <Clock size={18} className="text-primary" />
              {exam.clock.status === 'running' || exam.clock.status === 'paused' ? (
                <span className="font-mono font-semibold" data-testid="host-timer">
                  {formatClock(remaining)} left
                </span>
              ) : (
                <span>{exam.durationMinutes} minutes</span>
              )}
            </div>
            {exam.clock.extraMinutes > 0 && <span className="badge badge-ghost">+{exam.clock.extraMinutes} min extended</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {AVAILABLE[exam.status].map((a) => {
              const { Icon, label, tone } = ACTIONS[a];
              return (
                <button key={a} className={`btn btn-sm ${tone}`} onClick={() => setConfirm({ action: a })} data-testid={`action-${a}`}>
                  <Icon size={14} /> {label}
                </button>
              );
            })}
            {exam.status === 'draft' && (
              <NavLink to={`/host/${exam.id}/edit`} className="btn btn-sm">
                <Pencil size={14} /> Edit
              </NavLink>
            )}
          </div>
          {['running', 'paused'].includes(exam.status) && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="input input-sm w-36">
                <input type="number" min={1} max={600} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
                <span className="text-xs opacity-60">min</span>
              </label>
              <button className="btn btn-sm" onClick={() => setConfirm({ action: 'extend' })} data-testid="extend-all">
                <TimerReset size={14} /> Extend for everyone
              </button>
              <span className="text-xs text-base-content/50">Extend one student from the live monitor.</span>
            </div>
          )}
          {exam.warnings?.length > 0 && (
            <div className="alert alert-warning alert-soft items-start text-sm">
              <AlertTriangle size={16} className="mt-0.5" />
              <ul>
                {exam.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          <dl className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            <div>
              <dt className="text-base-content/60">Languages</dt>
              <dd>{exam.allowedLanguages.map((l) => examLanguage(l).label).join(', ')}</dd>
            </div>
            <div>
              <dt className="text-base-content/60">Groups</dt>
              <dd>
                {exam.groups.map((g) => `${g.name} (${g.mode === 'fixed' ? `${g.problemIds.length} fixed` : `${g.counts.easy}E/${g.counts.medium}M/${g.counts.hard}H of ${g.problemIds.length}`})`).join(', ')}
              </dd>
            </div>
            <div>
              <dt className="text-base-content/60">Points</dt>
              <dd>
                {exam.pointsByDifficulty.easy}/{exam.pointsByDifficulty.medium}/{exam.pointsByDifficulty.hard}
              </dd>
            </div>
            <div>
              <dt className="text-base-content/60">Candidates</dt>
              <dd>
                {exam.stats?.candidates} ({exam.stats?.attempts} signed in)
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="card border border-base-300 bg-base-100">
        <div className="card-body items-center gap-3 text-center">
          <h2 className="card-title">Student access</h2>
          <QrCode text={url} size={200} className="p-1" />
          <div className="font-mono text-lg font-semibold break-all" data-testid="overview-url">
            {url}
          </div>
          {config.lanUrls?.length > 1 && <div className="text-xs text-base-content/50">Also: {config.lanUrls.slice(1).join(', ')}</div>}
          <div>
            <div className="text-xs text-base-content/60">Access code</div>
            <div className="font-mono text-3xl font-bold tracking-[0.25em] text-primary" data-testid="access-code">
              {exam.accessCode}
            </div>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {exam.status !== 'ended' && (
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirm({ action: 'regenerate' })}>
                <RefreshCw size={14} /> New code
              </button>
            )}
            <NavLink to={`/host/${exam.id}/projector`} className="btn btn-primary btn-sm">
              <Projector size={14} /> Projector view
            </NavLink>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={!!confirm}
        busy={busy}
        title={
          confirm?.action === 'regenerate'
            ? 'Generate a new access code?'
            : confirm?.action === 'extend'
              ? `Extend by ${minutes} minutes?`
              : `${ACTIONS[confirm?.action]?.label}?`
        }
        tone={confirm?.action === 'end' ? 'btn-error' : 'btn-primary'}
        confirmLabel="Confirm"
        onConfirm={run}
        onCancel={() => !busy && setConfirm(null)}
      >
        {confirm?.action === 'regenerate'
          ? 'Students who have not signed in yet need the new code. Students already signed in are not affected.'
          : confirm?.action === 'extend'
            ? 'Every student gets the extra time, including those whose time had already run out.'
            : ACTIONS[confirm?.action]?.text}
      </ConfirmDialog>
    </div>
  );
}

export default function ExamDetail() {
  const { examId, tab = '' } = useParams();
  const [exam, setExam] = useState(null);
  const [error, setError] = useState('');

  const reload = useCallback(
    () =>
      host
        .exam(examId)
        .then((e) => {
          setExam(e);
          setError('');
        })
        .catch((e) => setError(errorMessage(e, 'Could not load the exam'))),
    [examId]
  );
  useEffect(() => {
    reload();
  }, [reload]);

  if (error && !exam) return <ErrorState message={error} onRetry={reload} />;
  if (!exam) return <PageSpinner />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <NavLink to="/host" className="btn btn-ghost btn-sm">
          <ArrowLeft size={14} />
        </NavLink>
        <h1 className="text-2xl font-bold" data-testid="exam-title">
          {exam.title}
        </h1>
        <StatusPill status={exam.status} />
      </div>
      <div role="tablist" className="tabs tabs-box w-fit">
        {TABS.map(([t, label]) => (
          <NavLink key={t} role="tab" to={`/host/${examId}${t ? `/${t}` : ''}`} end className={`tab ${tab === t ? 'tab-active' : ''}`}>
            {label}
          </NavLink>
        ))}
      </div>
      {tab === '' && <Overview exam={exam} reload={reload} setExam={setExam} />}
      {tab === 'candidates' && <Candidates exam={exam} onChanged={reload} />}
      {tab === 'monitor' && <Monitor exam={exam} setExam={setExam} />}
      {tab === 'results' && <Results exam={exam} setExam={setExam} />}
      {tab === 'plagiarism' && <Plagiarism exam={exam} />}
    </div>
  );
}
