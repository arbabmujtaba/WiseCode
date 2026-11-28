import { useCallback, useEffect, useState } from 'react';
import axiosClient, { getErrorMessage } from '../api/client';

// Shared cache for GET /progress (streak, daily goal, badges, milestone, motivation),
// following the same pattern as useProblems: one fetch, many subscribers.
const cache = { data: null, promise: null, error: null, listeners: new Set() };

const notify = () => cache.listeners.forEach((l) => l());

export const refreshProgress = () => {
  if (cache.promise) return cache.promise;
  cache.promise = axiosClient
    .get('/progress')
    .then(({ data }) => {
      cache.data = data;
      cache.error = null;
      notify();
      return data;
    })
    .catch((e) => {
      cache.error = getErrorMessage(e, 'Could not load your progress');
      notify();
      throw e;
    })
    .finally(() => {
      cache.promise = null;
    });
  return cache.promise;
};

export const setProgress = (data) => {
  cache.data = data;
  cache.error = null;
  notify();
};

export const clearProgressCache = () => {
  cache.data = null;
  cache.error = null;
  notify();
};

/**
 * Applies the `progress` summary returned by submit/explain/post and reports what changed,
 * so callers can celebrate. Refreshes the full state in the background.
 * @returns {{ newBadges: object[], goalJustMet: boolean, streak: object|null, dailyGoal: object|null }}
 */
export const applyProgressSummary = (summary) => {
  if (!summary) return { newBadges: [], goalJustMet: false, streak: null, dailyGoal: null };
  const wasMet = cache.data?.dailyGoal?.met ?? false;
  const goalJustMet = !!summary.dailyGoal?.met && !wasMet && cache.data !== null;
  if (cache.data) {
    cache.data = { ...cache.data, streak: summary.streak, dailyGoal: summary.dailyGoal, motivation: summary.motivation };
    notify();
  }
  refreshProgress().catch(() => {});
  return { newBadges: summary.newBadges || [], goalJustMet, streak: summary.streak, dailyGoal: summary.dailyGoal };
};

export function useProgress() {
  const [, force] = useState(0);

  useEffect(() => {
    const listener = () => force((n) => n + 1);
    cache.listeners.add(listener);
    if (!cache.data && !cache.promise) refreshProgress().catch(() => {});
    return () => cache.listeners.delete(listener);
  }, []);

  const reload = useCallback(() => refreshProgress().catch(() => {}), []);

  const setGoal = useCallback(async (target) => {
    const { data } = await axiosClient.put('/progress/goal', { target });
    setProgress(data);
    return data;
  }, []);

  return {
    progress: cache.data,
    loading: !cache.data && !cache.error,
    error: cache.error,
    reload,
    setGoal,
  };
}
