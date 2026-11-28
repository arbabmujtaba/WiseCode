import { useCallback, useEffect, useRef, useState } from 'react';
import { errorCode, student } from '../api';

// Drafts per (question, language). Every edit goes to a localStorage backup immediately; the
// server copy is saved every AUTOSAVE_MS, on question/language switch and before finishing.
// Backups not yet confirmed by the server are re-sent after a reconnect.

const AUTOSAVE_MS = 5000;
const prefix = (attemptId) => `wisecode:exam:${attemptId}:draft:`;
const key = (attemptId, problemId, lang) => `${prefix(attemptId)}${problemId}:${lang}`;

const readBackup = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k) || 'null');
  } catch {
    return null;
  }
};

const allBackups = (attemptId) => {
  const p = prefix(attemptId);
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(p)) {
      const [problemId, language] = k.slice(p.length).split(':');
      const v = readBackup(k);
      if (v) out.push({ k, problemId, language, ...v });
    }
  }
  return out;
};

// Codes that mean the server will never accept this draft; retrying is pointless.
const FINAL_CODES = new Set(['EXAM_ENDED', 'ATTEMPT_FINISHED', 'TIME_UP', 'NOT_SIGNED_IN', 'SESSION_EXPIRED', 'SESSION_REPLACED', 'IP_MISMATCH']);

export function useDrafts({ attemptId, serverDrafts, enabled, onFatal }) {
  // saved | saving | unsaved | offline | paused
  const [status, setStatus] = useState('saved');
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const pending = useRef(false);

  // Merge server drafts into the local backups once: whichever copy is newer wins.
  const merged = useRef(false);
  useEffect(() => {
    if (merged.current || !attemptId || !serverDrafts) return;
    merged.current = true;
    for (const d of serverDrafts) {
      const k = key(attemptId, String(d.problemId), d.language);
      const local = readBackup(k);
      const serverAt = new Date(d.updatedAt || 0).getTime();
      if (!local || (local.synced && local.updatedAt <= serverAt) || (!local.synced && local.updatedAt < serverAt)) {
        localStorage.setItem(k, JSON.stringify({ code: d.code, updatedAt: serverAt, synced: true }));
      }
    }
    if (allBackups(attemptId).some((b) => !b.synced)) setStatus('unsaved');
  }, [attemptId, serverDrafts]);

  const get = useCallback(
    (problemId, lang) => readBackup(key(attemptId, problemId, lang))?.code,
    [attemptId]
  );

  const set = useCallback(
    (problemId, lang, code) => {
      const k = key(attemptId, problemId, lang);
      const prev = readBackup(k);
      if (prev?.code === code) return;
      localStorage.setItem(k, JSON.stringify({ code, updatedAt: Date.now(), synced: false }));
      setStatus((s) => (s === 'offline' ? s : 'unsaved'));
    },
    [attemptId]
  );

  // Sends every unsynced backup. Returns true when all were saved.
  const sync = useCallback(async () => {
    if (!enabled || pending.current) return false;
    const dirty = allBackups(attemptId).filter((b) => !b.synced);
    if (!dirty.length) {
      setStatus((s) => (s === 'offline' || s === 'unsaved' ? 'saved' : s));
      return true;
    }
    pending.current = true;
    setStatus('saving');
    let ok = true;
    for (const b of dirty) {
      try {
        await student.saveDraft(b.problemId, b.language, b.code);
        const now = readBackup(b.k);
        // Only mark synced if nothing changed while the request was in flight.
        if (now && now.updatedAt === b.updatedAt) localStorage.setItem(b.k, JSON.stringify({ ...now, synced: true }));
      } catch (err) {
        ok = false;
        const code = errorCode(err);
        if (code === 'EXAM_PAUSED') setStatus('paused');
        else if (FINAL_CODES.has(code)) onFatal?.(code);
        else setStatus('offline');
        break;
      }
    }
    pending.current = false;
    if (ok) {
      const stillDirty = allBackups(attemptId).some((b) => !b.synced);
      setStatus(stillDirty ? 'unsaved' : 'saved');
      setLastSavedAt(Date.now());
    }
    return ok;
  }, [attemptId, enabled, onFatal]);

  useEffect(() => {
    if (!enabled) return undefined;
    const t = setInterval(sync, AUTOSAVE_MS);
    window.addEventListener('online', sync);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', sync);
    };
  }, [enabled, sync]);

  return { status, lastSavedAt, get, set, sync };
}

export const hasDraft = (attemptId, problemId) => allBackups(attemptId).some((b) => b.problemId === String(problemId));
