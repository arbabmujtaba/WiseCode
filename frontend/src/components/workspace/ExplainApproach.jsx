import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  Code2,
  History,
  Keyboard,
  Lightbulb,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import axiosClient, { getErrorMessage } from '../../api/client';
import { VOICE_SUPPORTED } from '../../lib/voiceAudio';
import { WavRecorder } from '../../lib/wavRecorder';
import { formatDuration, timeAgo } from '../../lib/format';
import { useCelebrate } from '../../hooks/useCelebrate';
import Waveform from '../voice/Waveform';

const MAX_SECONDS = 180;
const MIN_SECONDS = 3;
const MIN_TEXT = 20;

const CHECKLIST = [
  'The core idea in one sentence',
  'Data structures you will use',
  'The steps, in order',
  'Time and space complexity',
  'Edge cases (empty, duplicates, negatives…)',
];

const VERDICTS = {
  ready: { label: 'Ready to code', cls: 'text-success', border: 'border-success/40 bg-success/10', progress: 'text-success' },
  almost: { label: 'Almost there', cls: 'text-warning', border: 'border-warning/40 bg-warning/10', progress: 'text-warning' },
  rethink: { label: 'Rethink the approach', cls: 'text-error', border: 'border-error/40 bg-error/10', progress: 'text-error' },
  unclear: { label: 'Could not evaluate', cls: 'text-base-content/70', border: 'border-base-300 bg-base-200', progress: 'text-base-content/40' },
};

const permissionMessage = (err) => {
  if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError')
    return 'Microphone access was blocked. Allow it in your browser’s site settings, or type your explanation instead.';
  if (err?.name === 'NotFoundError') return 'No microphone was found. Type your explanation instead.';
  if (err?.name === 'NotReadableError') return 'Your microphone is in use by another app.';
  return err?.message || 'Could not start the microphone.';
};

function List({ items, icon: Icon, tone }) {
  return (
    <ul className="space-y-1.5">
      {items.map((s, i) => (
        <li key={i} className="flex gap-2 text-sm">
          <Icon size={15} className={`mt-0.5 shrink-0 ${tone}`} aria-hidden="true" />
          <span>{s}</span>
        </li>
      ))}
    </ul>
  );
}

function Feedback({ explanation, onStartCoding, onDiscuss, onRetry }) {
  const v = VERDICTS[explanation.verdict] || VERDICTS.unclear;
  const f = explanation.feedback || {};
  const [showTranscript, setShowTranscript] = useState(explanation.mode === 'voice');

  return (
    <div className="space-y-4" aria-live="polite">
      <div className={`flex items-center gap-4 rounded-box border p-4 ${v.border}`}>
        <div
          className={`radial-progress shrink-0 ${v.progress}`}
          style={{ '--value': explanation.score, '--size': '4.25rem', '--thickness': '0.4rem' }}
          role="progressbar"
          aria-valuenow={explanation.score}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Approach score"
        >
          <span className="text-lg font-bold text-base-content tabular-nums">{explanation.score}</span>
        </div>
        <div className="min-w-0">
          <p className={`text-lg font-bold ${v.cls}`}>{v.label}</p>
          <p className="text-sm">{f.summary}</p>
        </div>
      </div>

      {f.strengths?.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-sm font-semibold">What works</h4>
          <List items={f.strengths} icon={CheckCircle2} tone="text-success" />
        </section>
      )}
      {f.gaps?.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-sm font-semibold">Gaps to close</h4>
          <List items={f.gaps} icon={AlertTriangle} tone="text-warning" />
        </section>
      )}
      {f.edgeCases?.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-sm font-semibold">Edge cases to consider</h4>
          <List items={f.edgeCases} icon={Lightbulb} tone="text-info" />
        </section>
      )}

      {(f.complexity?.time || f.complexity?.space) && (
        <section className="rounded-box border border-base-300 p-3">
          <h4 className="mb-2 text-sm font-semibold">Complexity of your approach</h4>
          <div className="flex flex-wrap gap-2">
            <span className="badge badge-ghost font-mono">Time {f.complexity.time || '?'}</span>
            <span className="badge badge-ghost font-mono">Space {f.complexity.space || '?'}</span>
          </div>
          {f.complexity.assessment && <p className="mt-2 text-sm text-base-content/70">{f.complexity.assessment}</p>}
        </section>
      )}

      {f.nextStep && (
        <section className="rounded-box border-l-2 border-primary bg-primary/5 p-3">
          <h4 className="mb-1 text-sm font-semibold">Next step</h4>
          <p className="text-sm">{f.nextStep}</p>
        </section>
      )}

      {explanation.transcript && (
        <section>
          <button className="btn btn-ghost btn-xs gap-1" onClick={() => setShowTranscript((s) => !s)} aria-expanded={showTranscript}>
            <ChevronDown size={12} className={showTranscript ? 'rotate-180' : ''} />
            {explanation.mode === 'voice' ? 'What we heard' : 'Your explanation'}
          </button>
          {showTranscript && (
            <blockquote className="mt-1 border-l-2 border-base-300 pl-3 text-sm whitespace-pre-wrap text-base-content/70">
              {explanation.transcript}
            </blockquote>
          )}
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        {explanation.verdict !== 'unclear' && (
          <button className="btn btn-primary btn-sm" onClick={onStartCoding}>
            <Code2 size={14} /> Start coding
          </button>
        )}
        <button className="btn btn-ghost btn-sm border-base-300" onClick={onRetry}>
          <RotateCcw size={14} /> Explain again
        </button>
        {explanation.verdict !== 'unclear' && (
          <button className="btn btn-ghost btn-sm border-base-300" onClick={onDiscuss}>
            <Bot size={14} /> Discuss with AI tutor
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * "Explain before coding": the student talks (or types) through their algorithm and the AI
 * evaluates the reasoning. Recordings are 16 kHz WAV and are not stored; only the transcript is.
 */
export default function ExplainApproach({ problem, voiceActive, onStopVoice, onStartCoding, onDiscuss }) {
  const celebrate = useCelebrate();
  const [mode, setMode] = useState(VOICE_SUPPORTED ? 'voice' : 'text');
  const [phase, setPhase] = useState('idle'); // idle | recording | paused | recorded | evaluating | done
  const [seconds, setSeconds] = useState(0);
  const [audio, setAudio] = useState(null); // { blob, url, seconds }
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const recorder = useRef(null);
  const stopRef = useRef(null);

  const loadHistory = useCallback(() => {
    axiosClient
      .get(`/ai/explanations/${problem._id}`)
      .then(({ data }) => setHistory(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, [problem._id]);
  useEffect(loadHistory, [loadHistory]);

  // Release the microphone and preview URL on unmount.
  useEffect(
    () => () => {
      recorder.current?.cancel();
    },
    []
  );
  useEffect(() => () => audio?.url && URL.revokeObjectURL(audio.url), [audio]);

  const startRecording = async () => {
    setError('');
    if (voiceActive) await onStopVoice?.();
    const rec = new WavRecorder({
      maxSeconds: MAX_SECONDS,
      onTick: (s) => setSeconds(s),
      onLimit: () => stopRef.current?.(),
      onEnded: () => {
        setError('The microphone was disconnected.');
        stopRef.current?.();
      },
    });
    recorder.current = rec;
    try {
      await rec.start();
      setSeconds(0);
      setPhase('recording');
    } catch (err) {
      recorder.current = null;
      await rec.cancel();
      setError(permissionMessage(err));
    }
  };

  const stopRecording = async () => {
    const rec = recorder.current;
    if (!rec) return;
    recorder.current = null;
    const secs = rec.seconds;
    const blob = await rec.stop();
    if (secs < MIN_SECONDS) {
      setPhase('idle');
      setError('That was very short. Talk through your idea for at least a few seconds.');
      return;
    }
    setAudio({ blob, url: URL.createObjectURL(blob), seconds: secs });
    setPhase('recorded');
  };
  stopRef.current = stopRecording;

  const togglePause = () => {
    const paused = phase === 'recording';
    recorder.current?.setPaused(paused);
    setPhase(paused ? 'paused' : 'recording');
  };

  const discard = async () => {
    await recorder.current?.cancel();
    recorder.current = null;
    setAudio(null);
    setSeconds(0);
    setPhase('idle');
  };

  const evaluate = async () => {
    setError('');
    setPhase('evaluating');
    try {
      const { data } =
        mode === 'voice'
          ? await axiosClient.post(`/ai/explain?problemId=${encodeURIComponent(problem._id)}`, audio.blob, {
              headers: { 'Content-Type': 'audio/wav' },
              timeout: 90000,
            })
          : await axiosClient.post('/ai/explain', { problemId: problem._id, text: text.trim() });
      setResult(data.explanation);
      setPhase('done');
      if (data.saved) {
        celebrate(data.progress);
        loadHistory();
      }
    } catch (e) {
      setError(getErrorMessage(e, 'Could not evaluate your explanation. Please try again.'));
      setPhase(mode === 'voice' ? 'recorded' : 'idle');
    }
  };

  const retry = () => {
    setResult(null);
    setAudio(null);
    setSeconds(0);
    setPhase('idle');
  };

  const discuss = () => {
    const r = result;
    onDiscuss(
      `I explained my planned approach before coding:\n"${r.transcript.slice(0, 1500)}"\n\nThe review said: ${r.feedback?.summary || ''}${
        r.feedback?.gaps?.length ? `\nGaps: ${r.feedback.gaps.join('; ')}` : ''
      }\n\nHelp me improve this approach without giving me the full code.`
    );
  };

  const busy = phase === 'evaluating';
  const recordingActive = phase === 'recording' || phase === 'paused';
  const getAnalysers = useCallback(() => ({ mic: recorder.current?.analyser }), []);

  if (phase === 'done' && result) {
    return (
      <div className="space-y-5">
        <Feedback explanation={result} onStartCoding={onStartCoding} onDiscuss={discuss} onRetry={retry} />
        <HistoryList history={history} onOpen={(h) => setResult(h)} currentId={result._id} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header>
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Lightbulb size={20} className="text-warning" /> Explain before you code
        </h2>
        <p className="text-sm text-base-content/60">
          Talk through your algorithm like in an interview. The AI checks your reasoning and tells you what is missing, without
          giving away the answer.
        </p>
      </header>

      <div role="tablist" aria-label="Explain by" className="tabs tabs-box tabs-sm w-fit">
        <button
          role="tab"
          aria-selected={mode === 'voice'}
          className={`tab gap-1 ${mode === 'voice' ? 'tab-active' : ''}`}
          onClick={() => setMode('voice')}
          disabled={!VOICE_SUPPORTED || recordingActive || busy}
        >
          <Mic size={13} /> Speak
        </button>
        <button
          role="tab"
          aria-selected={mode === 'text'}
          className={`tab gap-1 ${mode === 'text' ? 'tab-active' : ''}`}
          onClick={() => setMode('text')}
          disabled={recordingActive || busy}
        >
          <Keyboard size={13} /> Type
        </button>
      </div>

      <details className="rounded-box border border-base-300 bg-base-200/50 px-3 py-2 text-sm" open={!history.length}>
        <summary className="cursor-pointer font-medium">What to cover</summary>
        <ul className="mt-2 ml-5 list-disc space-y-0.5 text-base-content/70">
          {CHECKLIST.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </details>

      {mode === 'voice' ? (
        <div className="space-y-4 rounded-box border border-base-300 p-4">
          {voiceActive && phase === 'idle' && (
            <p className="text-xs text-warning">Recording will end your live voice tutor session so it does not hear you.</p>
          )}

          <div className="flex flex-col items-center gap-3">
            {phase === 'idle' && (
              <button
                className="grid h-20 w-20 place-items-center rounded-full bg-gradient-to-br from-primary to-secondary text-primary-content shadow-lg transition hover:scale-105 focus-visible:ring-4 focus-visible:ring-primary/40 focus-visible:outline-none"
                onClick={startRecording}
                aria-label="Start recording your explanation"
              >
                <Mic size={30} />
              </button>
            )}

            {recordingActive && (
              <>
                <div className="flex items-center gap-2 text-sm font-medium" role="status" aria-live="polite">
                  <span className={`h-2.5 w-2.5 rounded-full ${phase === 'recording' ? 'animate-pulse bg-error' : 'bg-base-content/40'}`} />
                  {phase === 'recording' ? 'Recording' : 'Paused'}
                  <span className="tabular-nums text-base-content/60">
                    {formatDuration(seconds)} / {formatDuration(MAX_SECONDS)}
                  </span>
                </div>
                <Waveform getAnalysers={getAnalysers} status={phase === 'recording' ? 'userSpeaking' : 'idle'} height={48} />
                <progress className="progress progress-primary h-1" value={seconds} max={MAX_SECONDS} aria-hidden="true" />
                <div className="flex flex-wrap justify-center gap-2">
                  <button className="btn btn-ghost btn-sm border-base-300" onClick={togglePause}>
                    {phase === 'recording' ? <Pause size={14} /> : <Play size={14} />} {phase === 'recording' ? 'Pause' : 'Resume'}
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={stopRecording}>
                    <Square size={14} /> Done
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={discard} aria-label="Discard recording">
                    <Trash2 size={14} />
                  </button>
                </div>
              </>
            )}

            {(phase === 'recorded' || phase === 'evaluating') && audio && (
              <div className="w-full space-y-3">
                <p className="text-center text-sm text-base-content/70">
                  Recorded {formatDuration(audio.seconds)}. Listen back, or send it for feedback.
                </p>
                <audio controls src={audio.url} className="w-full" aria-label="Your recording" />
                <div className="flex flex-wrap justify-center gap-2">
                  <button className="btn btn-primary btn-sm" onClick={evaluate} disabled={busy}>
                    {busy ? <span className="loading loading-spinner loading-xs" /> : <Send size={14} />}
                    {busy ? 'Evaluating…' : 'Get feedback'}
                  </button>
                  <button className="btn btn-ghost btn-sm border-base-300" onClick={discard} disabled={busy}>
                    <RotateCcw size={14} /> Re-record
                  </button>
                </div>
              </div>
            )}

            {phase === 'idle' && <p className="text-xs text-base-content/50">Up to {MAX_SECONDS / 60} minutes. Audio is not stored.</p>}
          </div>
        </div>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim().length >= MIN_TEXT && !busy) evaluate();
          }}
        >
          <textarea
            className="textarea w-full"
            rows={7}
            placeholder="e.g. I will walk the array once, keeping a hash map from value to index. For each number I check whether target minus it is already in the map…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={4000}
            aria-label="Your approach"
            disabled={busy}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-base-content/50 tabular-nums">{text.length}/4000</span>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || text.trim().length < MIN_TEXT}>
              {busy ? <span className="loading loading-spinner loading-xs" /> : <Send size={14} />}
              {busy ? 'Evaluating…' : 'Get feedback'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div role="alert" className="alert alert-error alert-soft text-sm">
          {error}
        </div>
      )}

      <HistoryList history={history} onOpen={(h) => {
        setResult(h);
        setPhase('done');
      }} />
    </div>
  );
}

function HistoryList({ history, onOpen, currentId }) {
  if (!history.length) return null;
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-base-content/70">
        <History size={14} /> Your past explanations
      </h3>
      <ul className="space-y-1.5">
        {history.map((h) => {
          const v = VERDICTS[h.verdict] || VERDICTS.unclear;
          return (
            <li key={h._id}>
              <button
                className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition hover:border-primary/50 ${
                  currentId === h._id ? 'border-primary/60 bg-primary/5' : 'border-base-300'
                }`}
                onClick={() => onOpen(h)}
              >
                {h.mode === 'voice' ? <Mic size={14} className="shrink-0" /> : <Keyboard size={14} className="shrink-0" />}
                <span className={`font-medium ${v.cls}`}>{v.label}</span>
                <span className="tabular-nums text-base-content/60">{h.score}</span>
                <span className="ml-auto text-xs text-base-content/50">{timeAgo(h.createdAt)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
