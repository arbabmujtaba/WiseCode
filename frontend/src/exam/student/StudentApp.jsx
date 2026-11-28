import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { PageSpinner } from '../../components/ui';
import { errorCode, errorMessage, student } from '../api';
import { clockOffset } from './useExamClock';
import ExamLogin from './ExamLogin';
import Lobby from './Lobby';
import Finished from './Finished';
import { exitFullscreen } from './useProctor';
import { useExamConfig } from '../useExamConfig';

// The exam screen pulls in Monaco, so it is loaded only once the student begins.
const ExamScreen = lazy(() => import('./ExamScreen'));

const SIGNED_OUT = new Set(['NOT_SIGNED_IN', 'SESSION_EXPIRED', 'SESSION_REPLACED', 'IP_MISMATCH', 'HTTP_401']);

// Student flow: sign in -> lobby -> exam -> finished. All state comes from GET /exam/state, so a
// refresh or a crash followed by signing in again restores the same questions, drafts and time.
export default function StudentApp() {
  const [phase, setPhase] = useState('loading'); // loading | login | ready | error
  const [state, setState] = useState(null);
  const [offset, setOffset] = useState(0);
  const config = useExamConfig();
  const [notice, setNotice] = useState(
    config.clientAllowed === false ? 'This computer is not on the exam hall network. Connect to the exam network, or ask the invigilator.' : ''
  );
  const [loadError, setLoadError] = useState('');
  const mounted = useRef(true);
  const hasState = useRef(false);
  hasState.current = Boolean(state);

  const signedOut = useCallback((message) => {
    exitFullscreen();
    setState(null);
    setNotice(message || '');
    setPhase('login');
  }, []);

  const apply = useCallback((next, sentAt) => {
    setOffset(clockOffset(next.serverTime, sentAt, Date.now()));
    setState(next);
    setPhase('ready');
  }, []);

  const refresh = useCallback(async () => {
    const sentAt = Date.now();
    try {
      const next = await student.state();
      if (mounted.current) apply(next, sentAt);
      return next;
    } catch (err) {
      const code = errorCode(err);
      if (SIGNED_OUT.has(code)) signedOut(code === 'NOT_SIGNED_IN' || code === 'HTTP_401' ? '' : errorMessage(err));
      else if (code === 'NETWORK_NOT_ALLOWED') signedOut(errorMessage(err));
      else if (!hasState.current) {
        setLoadError(errorMessage(err, 'Cannot reach the exam server.'));
        setPhase('error');
      }
      return null;
    }
  }, [apply, signedOut]);

  useEffect(() => {
    mounted.current = true;
    document.title = 'Exam · WiseCode';
    refresh();
    return () => {
      mounted.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase === 'loading') {
    return (
      <div className="grid min-h-screen place-items-center">
        <PageSpinner label="Connecting to the exam server…" />
      </div>
    );
  }
  if (phase === 'error') {
    return (
      <div className="grid min-h-screen place-items-center p-4">
        <div role="alert" className="alert alert-error alert-soft max-w-md">
          <span>{loadError}</span>
          <button className="btn btn-sm" onClick={() => { setPhase('loading'); refresh(); }}>
            Retry
          </button>
        </div>
      </div>
    );
  }
  if (phase === 'login' || !state) {
    return (
      <ExamLogin
        notice={notice}
        onSignedIn={async () => {
          setNotice('');
          await refresh();
        }}
      />
    );
  }

  const { exam, attempt } = state;
  if (attempt.status === 'finished' || exam.status === 'ended') {
    return <Finished state={state} onRefresh={refresh} onSignOut={async () => { await student.logout().catch(() => {}); signedOut(''); }} />;
  }
  if (attempt.status === 'not_started') {
    return <Lobby state={state} offset={offset} onRefresh={refresh} onBegun={(next, sentAt) => apply(next, sentAt)} />;
  }
  return (
    <Suspense
      fallback={
        <div className="grid min-h-screen place-items-center">
          <PageSpinner label="Loading your questions…" />
        </div>
      }
    >
      <ExamScreen state={state} offset={offset} setState={setState} setOffset={setOffset} onRefresh={refresh} onSignedOut={signedOut} />
    </Suspense>
  );
}
