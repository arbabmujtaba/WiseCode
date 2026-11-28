import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  CircleDot,
  Clock,
  CloudOff,
  CloudUpload,
  Flag,
  Maximize,
  PauseCircle,
  Play,
  Save,
  ShieldAlert,
  Trophy,
} from 'lucide-react';
import CodeEditor from '../../components/editor/CodeEditor';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { DifficultyBadge } from '../../components/ui';
import { useToast } from '../../components/ui/Toast';
import { useTheme } from '../../hooks/useTheme';
import { errorCode, errorMessage, student } from '../api';
import { examLanguage, formatClock, starterCode } from '../lib';
import { clockOffset, useExamClock } from './useExamClock';
import { useDrafts } from './useDrafts';
import { enterFullscreen, exitFullscreen, useProctor } from './useProctor';
import { Brand, Watermark } from './parts';

const SIGNED_OUT = new Set(['NOT_SIGNED_IN', 'SESSION_EXPIRED', 'SESSION_REPLACED', 'IP_MISMATCH']);
const ENDED = new Set(['EXAM_ENDED', 'ATTEMPT_FINISHED', 'TIME_UP']);
const langKey = (attemptKey, pid) => `wisecode:exam:${attemptKey}:lang:${pid}`;
const lastQuestionKey = (attemptKey) => `wisecode:exam:${attemptKey}:current`;

// ----- small pieces -----

const STATUS_ICON = {
  not_started: { Icon: Circle, cls: 'text-base-content/30', label: 'Not started' },
  draft: { Icon: CircleDot, cls: 'text-info', label: 'Draft saved' },
  attempted: { Icon: CloudUpload, cls: 'text-warning', label: 'Submitted' },
  full: { Icon: CheckCircle2, cls: 'text-success', label: 'Full marks' },
};

function SaveIndicator({ status }) {
  const map = {
    saved: ['badge-success', Save, 'Saved'],
    saving: ['badge-info', null, 'Saving…'],
    unsaved: ['badge-ghost', Save, 'Unsaved'],
    offline: ['badge-error', CloudOff, 'Offline · saved on this PC'],
    paused: ['badge-warning', PauseCircle, 'Paused'],
  };
  const [cls, Icon, label] = map[status] || map.saved;
  return (
    <span className={`badge badge-soft ${cls} gap-1`} data-testid="save-status" data-status={status}>
      {Icon ? <Icon size={12} /> : <span className="loading loading-spinner loading-xs" />} {label}
    </span>
  );
}

function Timer({ remaining, paused }) {
  const tone = remaining == null ? '' : remaining <= 60000 ? 'text-error animate-pulse' : remaining <= 600000 ? 'text-warning' : '';
  return (
    <span className={`flex items-center gap-1.5 font-mono text-lg font-semibold tabular-nums ${tone}`} data-testid="timer">
      {paused ? <PauseCircle size={18} /> : <Clock size={18} />}
      {formatClock(remaining)}
    </span>
  );
}

function Problem({ q }) {
  return (
    <article className="space-y-5">
      <header>
        <h1 className="text-xl font-bold" data-testid="question-title">
          Q{q.order}. {q.title}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <DifficultyBadge difficulty={q.difficulty} />
          <span className="badge badge-ghost badge-sm">{q.points} points</span>
        </div>
      </header>
      <div className="text-sm leading-relaxed whitespace-pre-wrap">{q.description}</div>
      <section className="space-y-3">
        {q.visibleTestCases?.map((ex, i) => (
          <div key={i}>
            <h3 className="mb-1.5 text-sm font-semibold">Example {i + 1}</h3>
            <div className="space-y-1.5 rounded-lg border-l-2 border-primary/60 bg-base-200 p-3 font-mono text-xs">
              <div>
                <span className="font-sans font-semibold text-base-content/70">Input: </span>
                <span className="whitespace-pre-wrap">{ex.input}</span>
              </div>
              <div>
                <span className="font-sans font-semibold text-base-content/70">Output: </span>
                <span className="whitespace-pre-wrap">{ex.output}</span>
              </div>
              {ex.explanation && (
                <div className="font-sans">
                  <span className="font-semibold text-base-content/70">Explanation: </span>
                  {ex.explanation}
                </div>
              )}
            </div>
          </div>
        ))}
      </section>
    </article>
  );
}

const verdictBadge = (status) =>
  ({ accepted: 'badge-success', wrong: 'badge-error', error: 'badge-warning' })[status] || 'badge-ghost';
const verdictLabel = (status) => ({ accepted: 'Accepted', wrong: 'Wrong answer', error: 'Error' })[status] || status;

function RunResult({ result }) {
  if (result.error) return <div className="alert alert-error alert-soft text-sm">{result.error}</div>;
  const r = result.data;
  return (
    <div className="space-y-3" data-testid="run-result">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={`badge badge-soft ${verdictBadge(r.status)}`}>{verdictLabel(r.status)}</span>
        <span>
          {r.passed}/{r.total} sample tests passed
        </span>
        {r.queuedMs > 1000 && <span className="text-base-content/50">· waited {(r.queuedMs / 1000).toFixed(1)} s in queue</span>}
      </div>
      {r.errorMessage && <pre className="rounded-lg bg-error/10 p-3 text-xs whitespace-pre-wrap text-error">{r.errorMessage}</pre>}
      {r.testCases?.map((t, i) => (
        <div key={i} className="rounded-lg border border-base-300 p-3 text-xs">
          <div className="mb-2 flex items-center gap-2 font-semibold">
            Case {i + 1} <span className={`badge badge-soft badge-xs ${t.statusId === 3 ? 'badge-success' : 'badge-error'}`}>{t.status}</span>
          </div>
          <div className="grid gap-2 font-mono md:grid-cols-3">
            <div>
              <div className="font-sans text-base-content/60">Input</div>
              <pre className="whitespace-pre-wrap">{t.stdin}</pre>
            </div>
            <div>
              <div className="font-sans text-base-content/60">Expected</div>
              <pre className="whitespace-pre-wrap">{t.expectedOutput}</pre>
            </div>
            <div>
              <div className="font-sans text-base-content/60">Your output</div>
              <pre className="whitespace-pre-wrap">{t.stdout ?? ''}</pre>
              {t.stderr && <pre className="whitespace-pre-wrap text-error">{t.stderr}</pre>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function SubmitResult({ result, showResults }) {
  if (result.error) return <div className="alert alert-error alert-soft text-sm">{result.error}</div>;
  const r = result.data;
  return (
    <div className="space-y-2 text-sm" data-testid="submit-result">
      <p className="flex items-center gap-2 font-semibold">
        <CloudUpload size={16} className="text-primary" /> Submitted at {new Date(r.createdAt).toLocaleTimeString()}
      </p>
      {showResults && r.status ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`badge badge-soft ${verdictBadge(r.status)}`}>{verdictLabel(r.status)}</span>
            <span>
              {r.passed}/{r.total} hidden tests · {r.score} points
            </span>
          </div>
          {r.errorMessage && <pre className="rounded-lg bg-error/10 p-3 text-xs whitespace-pre-wrap text-error">{r.errorMessage}</pre>}
        </>
      ) : (
        <p className="text-base-content/70">Your code was judged against the hidden tests. Scores are shown by the invigilator.</p>
      )}
      <p className="text-xs text-base-content/50">
        Submissions used: {r.submissionsUsed} of {r.submissionsAllowed}. Your best submission counts.
      </p>
    </div>
  );
}

function Overlay({ children, testId }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-base-300/95 p-4 backdrop-blur" data-testid={testId}>
      <div className="card w-full max-w-md border border-base-300 bg-base-100 shadow-2xl">
        <div className="card-body items-center gap-3 text-center">{children}</div>
      </div>
    </div>
  );
}

// ----- main screen -----

export default function ExamScreen({ state, offset, setState, setOffset, onRefresh, onSignedOut }) {
  const { exam, candidate, questions } = state;
  const attemptKey = `${exam.id}:${candidate.rollNumber}`;
  const toast = useToast();
  const { isDark } = useTheme();
  const remaining = useExamClock(state, offset);
  const paused = exam.status === 'paused';
  const allowed = useMemo(() => (exam.allowedLanguages?.length ? exam.allowedLanguages : ['c++']), [exam.allowedLanguages]);

  const [currentId, setCurrentId] = useState(() => {
    const saved = localStorage.getItem(lastQuestionKey(attemptKey));
    return questions.some((q) => q.problemId === saved) ? saved : questions[0]?.problemId;
  });
  const current = questions.find((q) => q.problemId === currentId) || questions[0];

  const fatal = useCallback(
    (code) => {
      if (SIGNED_OUT.has(code)) onSignedOut('Your session ended. Sign in again on this computer to continue.');
      else if (ENDED.has(code)) onRefresh();
    },
    [onRefresh, onSignedOut]
  );

  const drafts = useDrafts({ attemptId: attemptKey, serverDrafts: state.drafts, enabled: !paused, onFatal: fatal });
  const proctor = useProctor({ attemptId: attemptKey, enabled: true });

  const languageFor = useCallback(
    (pid) => {
      const saved = localStorage.getItem(langKey(attemptKey, pid));
      if (allowed.includes(saved)) return saved;
      const latest = (state.drafts || [])
        .filter((d) => d.problemId === pid && allowed.includes(d.language))
        .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0];
      return latest?.language || allowed[0];
    },
    [allowed, attemptKey, state.drafts]
  );
  const [language, setLanguage] = useState(() => languageFor(current?.problemId));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(null); // 'run' | 'submit' | null
  const [results, setResults] = useState({}); // problemId -> { run, submit }
  const [tab, setTab] = useState('run');
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [connection, setConnection] = useState('online');
  const [timeUp, setTimeUp] = useState(false);
  const [judgeQueue, setJudgeQueue] = useState(null);
  const editorRef = useRef(null);

  // Load the draft (or start code) whenever the question or language changes.
  useEffect(() => {
    if (!current) return;
    setCode(drafts.get(current.problemId, language) ?? starterCode(current, language));
    localStorage.setItem(langKey(attemptKey, current.problemId), language);
    localStorage.setItem(lastQuestionKey(attemptKey), current.problemId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.problemId, language]);

  const onChange = (value) => {
    const v = value ?? '';
    setCode(v);
    if (!paused && current) drafts.set(current.problemId, language, v);
  };

  const switchQuestion = (pid) => {
    if (pid === currentId) return;
    drafts.sync();
    setCurrentId(pid);
    setLanguage(languageFor(pid));
  };
  const switchLanguage = (lang) => {
    drafts.sync();
    setLanguage(lang);
  };

  // Heartbeat: keeps the host monitor live and the clock/pause state in sync.
  const intervalMs = state.heartbeatIntervalMs || 10000;
  const beat = useRef(null);
  beat.current = async () => {
    const sentAt = Date.now();
    try {
      const hb = await student.heartbeat({
        currentProblemId: current?.problemId,
        focused: document.hasFocus() && document.visibilityState === 'visible',
        fullscreen: !!document.fullscreenElement,
      });
      setConnection('online');
      if (hb.judgeQueue) setJudgeQueue(hb.judgeQueue);
      setOffset(clockOffset(hb.serverTime, sentAt, Date.now()));
      setState((s) => ({
        ...s,
        exam: { ...s.exam, status: hb.examStatus, paused: hb.paused, showResults: hb.showResults },
        attempt: { ...s.attempt, status: hb.attemptStatus, deadline: hb.deadline, remainingMs: hb.remainingMs },
      }));
      if (hb.attemptStatus === 'finished' || hb.examStatus === 'ended') onRefresh();
    } catch (err) {
      const c = errorCode(err);
      if (c === 'NETWORK' || c.startsWith('HTTP_5')) setConnection('offline');
      else fatal(c);
    }
  };
  useEffect(() => {
    beat.current();
    const t = setInterval(() => beat.current(), intervalMs);
    const now = () => beat.current();
    window.addEventListener('focus', now);
    window.addEventListener('blur', now);
    document.addEventListener('fullscreenchange', now);
    document.addEventListener('visibilitychange', now);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', now);
      window.removeEventListener('blur', now);
      document.removeEventListener('fullscreenchange', now);
      document.removeEventListener('visibilitychange', now);
    };
  }, [intervalMs]);
  useEffect(() => {
    beat.current();
  }, [current?.problemId]);

  // A status change (pause/resume) should reach the screen faster than one heartbeat.
  useEffect(() => {
    if (connection === 'online') drafts.sync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection]);

  // Time warnings at 10 and 1 minute(s); auto-finish screen at 0.
  const warned = useRef({});
  useEffect(() => {
    if (remaining == null || paused) return;
    if (remaining <= 600000 && remaining > 60000 && !warned.current.ten) {
      warned.current.ten = true;
      toast.warning('10 minutes left.', 8000);
    }
    if (remaining <= 60000 && remaining > 0 && !warned.current.one) {
      warned.current.one = true;
      toast.error('1 minute left. Your latest code is submitted automatically when time is up.', 10000);
    }
    if (remaining <= 0 && !timeUp) {
      setTimeUp(true);
      drafts.sync().finally(() => setTimeout(onRefresh, 2000));
    }
  }, [remaining, paused, timeUp, toast, drafts, onRefresh]);
  useEffect(() => {
    if (!timeUp) return undefined;
    const t = setInterval(onRefresh, 3000);
    return () => clearInterval(t);
  }, [timeUp, onRefresh]);

  useEffect(() => {
    if (proctor.lastWarning && proctor.lastWarning.type !== 'reconnect') {
      toast.warning('This action was recorded and is visible to the invigilator.', 3000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proctor.lastWarning]);

  const execute = async (kind) => {
    if (!current || busy || paused) return;
    setBusy(kind);
    setTab(kind);
    const { problemId } = current;
    drafts.set(problemId, language, code);
    try {
      if (kind === 'run') {
        const data = await student.run(problemId, language, code);
        setResults((r) => ({ ...r, [problemId]: { ...r[problemId], run: { data } } }));
      } else {
        const data = await student.submit(problemId, language, code);
        setResults((r) => ({ ...r, [problemId]: { ...r[problemId], submit: { data } } }));
        setState((s) => ({
          ...s,
          questions: s.questions.map((q) => {
            if (q.problemId !== problemId) return q;
            const better = data.score != null && (!q.best || data.score > q.best.score);
            return {
              ...q,
              submissions: data.submissionsUsed,
              best: better ? { score: data.score, passed: data.passed, total: data.total } : q.best,
            };
          }),
        }));
        drafts.sync();
      }
    } catch (err) {
      const c = errorCode(err);
      const msg =
        c === 'JUDGE_QUEUE_FULL'
          ? 'The code runner is very busy. Wait a few seconds and try again.'
          : c === 'NETWORK'
            ? 'Cannot reach the exam server. Your code is saved on this computer; try again shortly.'
            : errorMessage(err, 'Something went wrong.');
      setResults((r) => ({ ...r, [problemId]: { ...r[problemId], [kind]: { error: msg } } }));
      if (SIGNED_OUT.has(c) || ENDED.has(c)) fatal(c);
    } finally {
      setBusy(null);
    }
  };
  const execRef = useRef(execute);
  execRef.current = execute;

  const finish = async () => {
    setFinishing(true);
    await drafts.sync();
    try {
      const next = await student.finish();
      exitFullscreen();
      setState(next);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not finish the exam. Try again.'));
      setFinishing(false);
      setConfirmFinish(false);
    }
  };

  const onMount = (editor, monaco) => {
    editorRef.current = editor;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => execRef.current('submit'));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Quote, () => execRef.current('run'));
    // Paste is blocked at the document level; these catch anything Monaco handles itself.
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyV, () => proctor.log('paste_blocked', 'editor shortcut'));
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.Insert, () => proctor.log('paste_blocked', 'editor shortcut'));
    editor.onDidPaste(() => {
      editor.trigger('anti-paste', 'undo', null);
      proctor.log('paste_blocked', 'editor paste');
    });
  };

  const statusOf = (q) => {
    if (exam.showResults && q.best && q.best.total > 0 && q.best.passed === q.best.total) return 'full';
    if (q.submissions > 0) return 'attempted';
    const saved = allowed.some((l) => {
      const d = drafts.get(q.problemId, l);
      return d != null && d.trim() && d !== starterCode(q, l);
    });
    return saved ? 'draft' : 'not_started';
  };

  const answered = useMemo(() => questions.filter((q) => q.submissions > 0).length, [questions]);
  const result = results[current?.problemId] || {};

  if (!current) return null;

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-base-200 select-none" data-testid="exam-screen">
      <Watermark text={`${candidate.rollNumber} · ${candidate.rollNumber}`} />

      <header className="z-40 flex flex-wrap items-center gap-3 border-b border-base-300 bg-base-100 px-4 py-2">
        <Brand subtitle={null} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{exam.title}</div>
          <div className="truncate text-xs text-base-content/60">
            {candidate.rollNumber} · {candidate.name}
          </div>
        </div>
        {connection === 'offline' && (
          <span className="badge badge-error gap-1">
            <CloudOff size={12} /> Server unreachable
          </span>
        )}
        <SaveIndicator status={drafts.status} />
        <span
          className={`badge gap-1 ${proctor.warnings ? 'badge-warning' : 'badge-ghost'}`}
          title="Leaving fullscreen, switching windows, pasting and similar actions are recorded."
          data-testid="warnings"
        >
          <ShieldAlert size={12} /> {proctor.warnings} warning{proctor.warnings === 1 ? '' : 's'} logged
        </span>
        <Timer remaining={remaining} paused={paused} />
        <button className="btn btn-error btn-sm" onClick={() => setConfirmFinish(true)} data-testid="finish">
          <Flag size={14} /> Finish exam
        </button>
      </header>

      <div className="flex min-h-0 flex-1 gap-2 p-2">
        <nav className="flex w-56 shrink-0 flex-col rounded-box border border-base-300 bg-base-100" aria-label="Questions">
          <div className="border-b border-base-300 p-3 text-sm font-semibold">
            Questions <span className="font-normal text-base-content/50">· {answered}/{questions.length} submitted</span>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto p-2" data-testid="question-list">
            {questions.map((q) => {
              const s = STATUS_ICON[statusOf(q)];
              return (
                <li key={q.problemId}>
                  <button
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-base-200 ${
                      q.problemId === current.problemId ? 'bg-primary/10 font-semibold text-primary' : ''
                    }`}
                    onClick={() => switchQuestion(q.problemId)}
                    title={s.label}
                    data-problem-id={q.problemId}
                  >
                    <s.Icon size={16} className={`shrink-0 ${s.cls}`} aria-label={s.label} />
                    <span className="min-w-0 flex-1 truncate">
                      Q{q.order}. {q.title}
                    </span>
                    {exam.showResults && q.best ? (
                      <span className="text-xs text-base-content/60">
                        {q.best.score}/{q.points}
                      </span>
                    ) : (
                      <span className="text-xs text-base-content/40">{q.points}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="space-y-1 border-t border-base-300 p-3 text-xs text-base-content/60">
            {Object.entries(STATUS_ICON)
              .filter(([k]) => k !== 'full' || exam.showResults)
              .map(([k, s]) => (
                <div key={k} className="flex items-center gap-2">
                  <s.Icon size={12} className={s.cls} /> {s.label}
                </div>
              ))}
            {state.results && (
              <div className="flex items-center gap-2 pt-1 font-semibold text-base-content">
                <Trophy size={12} className="text-warning" /> Score{' '}
                {questions.reduce((n, q) => n + (q.best?.score || 0), 0)} / {state.results.maxScore}
              </div>
            )}
          </div>
        </nav>

        <section className="min-h-0 w-[38%] shrink-0 overflow-y-auto rounded-box border border-base-300 bg-base-100 p-5">
          <Problem q={current} />
        </section>

        <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          <div className="flex min-h-0 flex-[3] flex-col overflow-hidden rounded-box border border-base-300 bg-base-100">
            <div className="flex items-center gap-2 border-b border-base-300 p-2">
              <select
                className="select select-sm w-40"
                value={language}
                onChange={(e) => switchLanguage(e.target.value)}
                aria-label="Language"
                data-testid="language"
              >
                {allowed.map((l) => (
                  <option key={l} value={l}>
                    {examLanguage(l).label}
                  </option>
                ))}
              </select>
              <span className="flex-1" />
              <button className="btn btn-sm" onClick={() => execute('run')} disabled={!!busy || paused} data-testid="run">
                {busy === 'run' ? <span className="loading loading-spinner loading-xs" /> : <Play size={14} />} Run
              </button>
              <button className="btn btn-success btn-sm" onClick={() => execute('submit')} disabled={!!busy || paused} data-testid="submit">
                {busy === 'submit' ? <span className="loading loading-spinner loading-xs" /> : <CloudUpload size={14} />} Submit
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <CodeEditor
                height="100%"
                language={examLanguage(language).monaco}
                path={`${current.problemId}.${examLanguage(language).monaco}`}
                value={code}
                onChange={onChange}
                onMount={onMount}
                theme={isDark ? 'vs-dark' : 'light'}
                options={{
                  fontSize: 14,
                  fontFamily: 'JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  automaticLayout: true,
                  tabSize: 4,
                  contextmenu: false,
                  dragAndDrop: false,
                  dropIntoEditor: { enabled: false },
                  pasteAs: { enabled: false },
                  readOnly: paused,
                  padding: { top: 12 },
                }}
              />
            </div>
          </div>

          <div className="flex min-h-0 flex-[2] flex-col overflow-hidden rounded-box border border-base-300 bg-base-100">
            <div role="tablist" className="tabs tabs-box tabs-sm m-2 w-fit">
              <button role="tab" className={`tab ${tab === 'run' ? 'tab-active' : ''}`} onClick={() => setTab('run')}>
                Run (samples)
              </button>
              <button role="tab" className={`tab ${tab === 'submit' ? 'tab-active' : ''}`} onClick={() => setTab('submit')}>
                Submission
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 select-text">
              {busy === tab ? (
                <div className="flex items-center gap-3 py-6 text-sm text-base-content/70" data-testid="judging">
                  <span className="loading loading-spinner text-primary" />
                  {tab === 'run' ? 'Running sample tests…' : 'Judging against hidden tests…'}{' '}
                  {judgeQueue?.waiting > 0
                    ? `The runner is busy: about ${judgeQueue.waiting} job(s) ahead in the queue. Please wait.`
                    : 'This usually takes a few seconds.'}
                </div>
              ) : tab === 'run' ? (
                result.run ? (
                  <RunResult result={result.run} />
                ) : (
                  <p className="py-6 text-sm text-base-content/50">Run your code against the sample tests (Ctrl + &apos;).</p>
                )
              ) : result.submit ? (
                <SubmitResult result={result.submit} showResults={exam.showResults} />
              ) : (
                <p className="py-6 text-sm text-base-content/50">
                  Submit to judge against the hidden tests (Ctrl + Enter). {current.submissions} submission
                  {current.submissions === 1 ? '' : 's'} so far.
                </p>
              )}
            </div>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmFinish}
        title="Finish the exam?"
        confirmLabel="Finish exam"
        busy={finishing}
        onConfirm={finish}
        onCancel={() => !finishing && setConfirmFinish(false)}
      >
        You have submitted {answered} of {questions.length} questions. Your latest code for each question is submitted
        automatically. You cannot return to the exam after finishing.
      </ConfirmDialog>

      {timeUp ? (
        <Overlay testId="time-up">
          <AlertTriangle size={36} className="text-warning" />
          <h2 className="text-xl font-bold">Time is up</h2>
          <p className="text-sm text-base-content/70">Your latest code is being submitted. Please wait…</p>
          <span className="loading loading-spinner text-primary" />
        </Overlay>
      ) : paused ? (
        <Overlay testId="paused">
          <PauseCircle size={36} className="text-warning" />
          <h2 className="text-xl font-bold">Exam paused</h2>
          <p className="text-sm text-base-content/70">The invigilator has paused the exam. The timer is stopped. Please wait.</p>
        </Overlay>
      ) : (
        !proctor.fullscreen && (
          <Overlay testId="fullscreen-required">
            <Maximize size={36} className="text-error" />
            <h2 className="text-xl font-bold">Return to fullscreen</h2>
            <p className="text-sm text-base-content/70">
              Leaving fullscreen was recorded. The exam continues only in fullscreen. The timer keeps running.
            </p>
            <button className="btn btn-primary" onClick={enterFullscreen} data-testid="restore-fullscreen">
              <Maximize size={16} /> Return to fullscreen
            </button>
          </Overlay>
        )
      )}
    </div>
  );
}
