import { useCallback, useEffect, useRef, useState } from 'react';
import { student } from '../api';

// Client-side proctoring: detection and deterrence only. The server is authoritative.
// Events are queued (and kept in localStorage while offline) and sent in batches.

const FLUSH_MS = 5000;
const FLUSH_AT = 20;
const SAME_TYPE_GAP_MS = 2000; // collapse bursts (e.g. many blur events) of the same type
const DEVTOOLS_GAP_PX = 160;

const queueKey = (attemptId) => `wisecode:exam:${attemptId}:events`;
const readQueue = (attemptId) => {
  try {
    return JSON.parse(localStorage.getItem(queueKey(attemptId)) || '[]');
  } catch {
    return [];
  }
};

const isPasteKey = (e) =>
  ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'v') || (e.shiftKey && e.key === 'Insert');

const isDevtoolsKey = (e) => {
  const k = e.key.toLowerCase();
  if (e.key === 'F12') return true;
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) return true;
  if ((e.ctrlKey || e.metaKey) && k === 'u') return true;
  return false;
};

export function useProctor({ attemptId, enabled, initialCount = 0 }) {
  const [warnings, setWarnings] = useState(initialCount);
  const [fullscreen, setFullscreen] = useState(() => !!document.fullscreenElement);
  const [lastWarning, setLastWarning] = useState(null);
  const lastByType = useRef({});
  const flushing = useRef(false);
  const flushRef = useRef(null);

  const persist = (q) => localStorage.setItem(queueKey(attemptId), JSON.stringify(q.slice(-500)));

  const log = useCallback(
    (type, detail = '') => {
      if (!enabled) return;
      const now = Date.now();
      if (now - (lastByType.current[type] || 0) < SAME_TYPE_GAP_MS) return;
      lastByType.current[type] = now;
      persist([...readQueue(attemptId), { type, at: new Date(now).toISOString(), detail: String(detail).slice(0, 300) }]);
      setWarnings((n) => n + 1);
      setLastWarning({ type, at: now });
      if (readQueue(attemptId).length >= FLUSH_AT) flushRef.current?.();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attemptId, enabled]
  );

  const flush = useCallback(async () => {
    if (flushing.current) return;
    const batch = readQueue(attemptId);
    if (!batch.length) return;
    flushing.current = true;
    try {
      await student.events(batch.slice(0, 50));
      persist(readQueue(attemptId).slice(Math.min(batch.length, 50)));
    } catch {
      // Kept for the next try (offline or server busy).
    } finally {
      flushing.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId]);

  flushRef.current = flush;

  useEffect(() => {
    if (!enabled) return undefined;
    const t = setInterval(flush, FLUSH_MS);
    const onOnline = () => {
      log('reconnect', 'Network connection restored');
      flush();
    };
    window.addEventListener('online', onOnline);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', onOnline);
    };
  }, [enabled, flush, log]);

  useEffect(() => {
    if (!enabled) return undefined;

    const onFullscreen = () => {
      const on = !!document.fullscreenElement;
      setFullscreen(on);
      if (!on) log('fullscreen_exit');
    };
    const onVisibility = () => document.visibilityState === 'hidden' && log('tab_hidden');
    const onBlur = () => log('window_blur');
    const block = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const onPaste = (e) => {
      block(e);
      log('paste_blocked', 'paste');
    };
    const onDrop = (e) => {
      block(e);
      log('paste_blocked', 'drag and drop');
    };
    const onDragOver = (e) => e.preventDefault();
    const onCopy = () => log('copy');
    const onContext = (e) => {
      block(e);
      log('context_menu');
    };
    const onKey = (e) => {
      if (isPasteKey(e)) {
        block(e);
        log('paste_blocked', 'keyboard shortcut');
      } else if (isDevtoolsKey(e)) {
        block(e);
        log('devtools_suspected', `shortcut ${e.key}`);
      }
    };

    // Capture phase, so these run before Monaco's own handlers.
    document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('paste', onPaste, true);
    document.addEventListener('drop', onDrop, true);
    document.addEventListener('dragover', onDragOver, true);
    document.addEventListener('copy', onCopy, true);
    document.addEventListener('contextmenu', onContext, true);
    document.addEventListener('keydown', onKey, true);

    // Docked devtools shrink the page's inner size well below the window's outer size.
    let devtoolsOpen = false;
    const probe = setInterval(() => {
      const open =
        window.outerWidth - window.innerWidth > DEVTOOLS_GAP_PX || window.outerHeight - window.innerHeight > DEVTOOLS_GAP_PX;
      if (open && !devtoolsOpen) log('devtools_suspected', 'window size gap');
      devtoolsOpen = open;
    }, 2000);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('paste', onPaste, true);
      document.removeEventListener('drop', onDrop, true);
      document.removeEventListener('dragover', onDragOver, true);
      document.removeEventListener('copy', onCopy, true);
      document.removeEventListener('contextmenu', onContext, true);
      document.removeEventListener('keydown', onKey, true);
      clearInterval(probe);
    };
  }, [enabled, log]);

  return { warnings, fullscreen, lastWarning, log, flush };
}

export const enterFullscreen = async () => {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    return true;
  } catch {
    return !!document.fullscreenElement;
  }
};

export const exitFullscreen = () => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
};
