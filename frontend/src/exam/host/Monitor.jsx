import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Flag, Search, TimerReset, Wifi, WifiOff, X } from 'lucide-react';
import { useToast } from '../../components/ui/Toast';
import { errorMessage, host, monitorSocketUrl } from '../api';
import { eventLabel, examLanguage, formatClock, formatTime } from '../lib';
import { CodeView, StatusPill } from './common';
import { useRemaining } from './useRemaining';

const POLL_MS = 5000; // snapshot polling while the WebSocket is down
const RESYNC_MS = 30000;
const BACKOFF_MS = [1000, 2000, 5000, 10000]; // periodic snapshot even while live, to catch timed-out heartbeats

// WebSocket with exponential-backoff reconnect. Falls back to polling the snapshot meanwhile.
function useLiveMonitor(examId, onExam) {
  const [snapshot, setSnapshot] = useState(null);
  const [live, setLive] = useState(false);
  const [feed, setFeed] = useState([]);
  const onExamRef = useRef(onExam);
  onExamRef.current = onExam;

  const loadSnapshot = useCallback(async () => {
    try {
      const s = await host.monitor(examId);
      setSnapshot(s);
      onExamRef.current(s.exam);
    } catch {
      /* keep the last snapshot */
    }
  }, [examId]);

  useEffect(() => {
    let ws;
    let retry = 0;
    let closed = false;
    let reconnectTimer;

    const upsert = (row) =>
      setSnapshot((s) => {
        if (!s) return s;
        const rows = s.rows.some((r) => r.candidateId === row.candidateId)
          ? s.rows.map((r) => (r.candidateId === row.candidateId ? row : r))
          : [...s.rows, row];
        return { ...s, rows };
      });

    const connect = () => {
      ws = new WebSocket(monitorSocketUrl(examId));
      ws.onopen = () => {
        retry = 0;
        setLive(true);
        loadSnapshot();
      };
      ws.onmessage = (e) => {
        let m;
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        if (m.type === 'attempt') upsert(m.row);
        else if (m.type === 'exam') onExamRef.current(m.exam);
        else if (m.type === 'refresh') loadSnapshot();
        else if (m.type === 'event') setFeed((f) => [{ kind: 'event', ...m.event }, ...f].slice(0, 200));
        else if (m.type === 'submission') setFeed((f) => [{ kind: 'submission', ...m.submission }, ...f].slice(0, 200));
      };
      ws.onclose = () => {
        setLive(false);
        if (closed) return;
        reconnectTimer = setTimeout(connect, BACKOFF_MS[Math.min(retry, BACKOFF_MS.length - 1)]);
        retry++;
      };
      ws.onerror = () => ws.close();
    };

    loadSnapshot();
    connect();
    return () => {
      closed = true;
      clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [examId, loadSnapshot]);

  useEffect(() => {
    const t = setInterval(loadSnapshot, live ? RESYNC_MS : POLL_MS);
    return () => clearInterval(t);
  }, [live, loadSnapshot]);

  return { snapshot, live, feed, reload: loadSnapshot };
}

function Detail({ exam, row, onClose }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [minutes, setMinutes] = useState(5);
  const [view, setView] = useState(null); // { title, code, language }

  const load = useCallback(() => {
    if (row.attemptId) host.attempt(exam.id, row.attemptId).then(setData).catch(() => {});
  }, [exam.id, row.attemptId]);
  useEffect(load, [load, row]);

  const extend = async () => {
    try {
      await host.control(exam.id, 'extend', { minutes, candidateId: row.candidateId });
      toast.success(`${row.rollNumber}: +${minutes} min`);
      load();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not extend'));
    }
  };

  const titleOf = (pid) => data?.questions.find((q) => q.problemId === pid)?.title || pid;
  const timeline = useMemo(() => {
    if (!data) return [];
    return [
      ...data.events.map((e) => ({ at: e.receivedAt || e.at, kind: 'event', e })),
      ...data.submissions.map((s) => ({ at: s.createdAt, kind: 'submission', s })),
    ].sort((a, b) => new Date(b.at) - new Date(a.at));
  }, [data]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose} data-testid="candidate-detail">
      <aside className="h-full w-full max-w-3xl overflow-y-auto bg-base-100 p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start gap-3">
          <div className="flex-1">
            <h2 className="text-xl font-bold">
              {row.rollNumber} · {row.name}
            </h2>
            <p className="text-sm text-base-content/60">
              {row.group} · IP {row.ip || '—'} · <StatusPill status={row.status} /> · score {row.score}/{row.maxScore}
            </p>
          </div>
          <button className="btn btn-ghost btn-sm btn-circle" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {['running', 'paused'].includes(exam.status) && row.attemptId && (
          <div className="mb-4 flex items-center gap-2">
            <label className="input input-sm w-32">
              <input type="number" min={1} max={600} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
              <span className="text-xs opacity-60">min</span>
            </label>
            <button className="btn btn-sm" onClick={extend} data-testid="extend-one">
              <TimerReset size={14} /> Extend this student
            </button>
            {row.extraMinutes > 0 && <span className="text-sm text-base-content/60">already +{row.extraMinutes} min</span>}
          </div>
        )}

        {!row.attemptId && <p className="text-base-content/60">This candidate has not signed in.</p>}
        {row.attemptId && !data && <span className="loading loading-spinner" />}
        {data && (
          <div className="space-y-5">
            <section>
              <h3 className="mb-2 font-semibold">Questions</h3>
              <ul className="divide-y divide-base-300 rounded-box border border-base-300 text-sm">
                {data.questions.map((q) => {
                  const drafts = data.drafts.filter((d) => d.problemId === q.problemId);
                  return (
                    <li key={q.problemId} className="flex flex-wrap items-center gap-2 p-2">
                      <span className="flex-1">
                        Q{q.order}. {q.title}
                      </span>
                      <span className="font-mono text-xs">
                        {q.best ? `${q.best.score}/${q.points} (${q.best.passed}/${q.best.total})` : `0/${q.points}`}
                      </span>
                      {drafts.map((d) => (
                        <button
                          key={d.language}
                          className="btn btn-ghost btn-xs"
                          onClick={() => setView({ title: `Draft · Q${q.order} · ${examLanguage(d.language).label} · ${formatTime(d.updatedAt)}`, code: d.code, language: d.language })}
                        >
                          Draft ({examLanguage(d.language).label})
                        </button>
                      ))}
                    </li>
                  );
                })}
              </ul>
            </section>

            {view && (
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="font-semibold">{view.title}</h3>
                  <button className="btn btn-ghost btn-xs" onClick={() => setView(null)}>
                    Close code
                  </button>
                </div>
                <CodeView code={view.code} language={view.language} />
              </section>
            )}

            <section>
              <h3 className="mb-2 font-semibold">Timeline</h3>
              <ul className="space-y-1 text-sm" data-testid="timeline">
                {timeline.map((t, i) =>
                  t.kind === 'event' ? (
                    <li key={i} className="flex gap-2">
                      <span className="w-20 shrink-0 font-mono text-xs text-base-content/50">{formatTime(t.at)}</span>
                      <Flag size={14} className={t.e.source === 'server' ? 'text-error' : 'text-warning'} />
                      <span>
                        {eventLabel(t.e.type)}
                        {t.e.detail && <span className="text-base-content/50"> · {t.e.detail}</span>}
                      </span>
                    </li>
                  ) : (
                    <li key={i} className="flex items-center gap-2">
                      <span className="w-20 shrink-0 font-mono text-xs text-base-content/50">{formatTime(t.at)}</span>
                      <Activity size={14} className="text-primary" />
                      <span>
                        {t.s.kind === 'auto' ? 'Auto-submitted' : 'Submitted'} {titleOf(t.s.problemId)} ({examLanguage(t.s.language).label}):{' '}
                        {t.s.status} {t.s.passed}/{t.s.total} · {t.s.score} pts
                      </span>
                      <button
                        className="btn btn-ghost btn-xs"
                        onClick={() => setView({ title: `Submission · ${titleOf(t.s.problemId)} · ${formatTime(t.s.createdAt)}`, code: t.s.code, language: t.s.language })}
                      >
                        Code
                      </button>
                    </li>
                  )
                )}
                {!timeline.length && <li className="text-base-content/50">Nothing recorded yet.</li>}
              </ul>
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}

const shortCounts = (counts) =>
  Object.entries(counts || {})
    .filter(([, n]) => n > 0)
    .map(([t, n]) => `${eventLabel(t)}: ${n}`)
    .join('\n');

export default function Monitor({ exam, setExam }) {
  const onExam = useCallback((clock) => setExam((e) => ({ ...e, status: clock.status, clock })), [setExam]);
  const { snapshot, live, feed } = useLiveMonitor(exam.id, onExam);
  const [search, setSearch] = useState('');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [selected, setSelected] = useState(null);
  const remaining = useRemaining(exam.clock);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (snapshot?.rows || []).filter(
      (r) => (!flaggedOnly || r.flagged) && (!q || `${r.rollNumber} ${r.name} ${r.group} ${r.ip || ''}`.toLowerCase().includes(q))
    );
  }, [snapshot, search, flaggedOnly]);

  const s = snapshot?.summary;
  const selectedRow = selected && snapshot?.rows.find((r) => r.candidateId === selected);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`badge gap-1 ${live ? 'badge-success' : 'badge-warning'}`} data-testid="live-status">
          {live ? <Wifi size={12} /> : <WifiOff size={12} />} {live ? 'Live' : 'Reconnecting · polling'}
        </span>
        {['running', 'paused'].includes(exam.status) && (
          <span className="font-mono font-semibold">
            {exam.status === 'paused' ? 'Paused · ' : ''}
            {formatClock(remaining)} left
          </span>
        )}
        {s && (
          <span className="text-sm text-base-content/70">
            {s.connected} connected · {s.inProgress} writing · {s.notStarted} in lobby · {s.finished} finished · {s.notLoggedIn} not signed in ·{' '}
            <span className={s.flagged ? 'font-semibold text-error' : ''}>{s.flagged} flagged</span>
          </span>
        )}
        {snapshot?.judgeQueue && (
          <span className="badge badge-ghost">
            Judge: {snapshot.judgeQueue.active}/{snapshot.judgeQueue.concurrency} busy, {snapshot.judgeQueue.waiting} waiting
          </span>
        )}
        <span className="flex-1" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="toggle toggle-sm toggle-error" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} />
          Flagged only
        </label>
        <label className="input input-sm w-56">
          <Search size={14} className="opacity-50" />
          <input type="search" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
          {!snapshot ? (
            <div className="p-6">
              <span className="loading loading-spinner" />
            </div>
          ) : (
            <table className="table table-sm" data-testid="monitor-table">
              <thead>
                <tr>
                  <th>Roll</th>
                  <th>Name</th>
                  <th>Group</th>
                  <th>Status</th>
                  <th>Link</th>
                  <th>IP</th>
                  <th>Q</th>
                  <th>Score</th>
                  <th>Subs</th>
                  <th>Events</th>
                  <th>Time left</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.candidateId}
                    className={`cursor-pointer hover:bg-base-200 ${r.flagged ? 'bg-error/10' : ''}`}
                    onClick={() => setSelected(r.candidateId)}
                    data-roll={r.rollNumber}
                    data-flagged={r.flagged}
                  >
                    <td className="font-mono">
                      {r.flagged && <Flag size={12} className="mr-1 inline text-error" />}
                      {r.rollNumber}
                    </td>
                    <td>{r.name}</td>
                    <td>{r.group}</td>
                    <td>
                      <StatusPill status={r.status} />
                    </td>
                    <td>
                      <span
                        className={`inline-block h-2.5 w-2.5 rounded-full ${r.connected ? 'bg-success' : r.status === 'in_progress' ? 'bg-error' : 'bg-base-300'}`}
                        title={r.connected ? 'Connected' : `Disconnected${r.lastHeartbeatAt ? ` since ${formatTime(r.lastHeartbeatAt)}` : ''}`}
                      />
                      {r.connected && r.fullscreen === false && <span className="ml-1 text-xs text-warning">no FS</span>}
                      {r.connected && r.focused === false && <span className="ml-1 text-xs text-warning">away</span>}
                    </td>
                    <td className="font-mono text-xs">{r.ip || '—'}</td>
                    <td>{r.currentQuestion ? `Q${r.currentQuestion}/${r.questionCount}` : '—'}</td>
                    <td>
                      {r.score}/{r.maxScore}
                    </td>
                    <td>
                      {r.submissions}
                      {r.judgingPending > 0 && <span className="loading loading-dots loading-xs ml-1" />}
                    </td>
                    <td title={shortCounts(r.eventCounts)} className={r.eventTotal ? 'font-semibold text-warning' : ''} data-testid="event-count">
                      {r.eventTotal}
                    </td>
                    <td className="font-mono text-xs">
                      {r.status === 'in_progress' ? formatClock(r.remainingMs) : '—'}
                      {r.extraMinutes > 0 && <span className="text-base-content/50"> +{r.extraMinutes}</span>}
                    </td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={11} className="py-6 text-center text-base-content/50">
                      No candidates match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        <aside className="rounded-box border border-base-300 bg-base-100 p-3">
          <h3 className="mb-2 text-sm font-semibold">Live activity</h3>
          <ul className="max-h-[60vh] space-y-1 overflow-y-auto text-xs" data-testid="live-feed">
            {feed.map((f, i) => (
              <li key={i} className="flex gap-2">
                <span className="shrink-0 font-mono text-base-content/50">{formatTime(f.receivedAt || f.at || f.createdAt)}</span>
                {f.kind === 'event' ? (
                  <span>
                    <span className="font-mono">{f.rollNumber}</span> <span className="text-warning">{eventLabel(f.type)}</span>
                  </span>
                ) : (
                  <span>
                    <span className="font-mono">{f.rollNumber}</span> submitted {f.title}: {f.status}
                    {f.status !== 'pending' && ` ${f.passed}/${f.total}`}
                  </span>
                )}
              </li>
            ))}
            {!feed.length && <li className="text-base-content/50">Events and submissions appear here as they happen.</li>}
          </ul>
        </aside>
      </div>

      {selectedRow && <Detail exam={exam} row={selectedRow} onClose={() => setSelected(null)} />}
    </div>
  );
}
