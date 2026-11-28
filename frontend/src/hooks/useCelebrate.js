import { useCallback } from 'react';
import { useToast } from '../components/ui/Toast';
import { applyProgressSummary } from './useProgress';

// Applies a `progress` summary from the API and announces new badges / a completed daily goal.
// Returns what changed so callers can show more detail (e.g. share buttons).
export function useCelebrate() {
  const toast = useToast();
  return useCallback(
    (summary) => {
      const changes = applyProgressSummary(summary);
      for (const b of changes.newBadges) toast.success(`Badge unlocked: ${b.name}! ${b.description}.`, 6000);
      if (changes.goalJustMet) toast.success(`Daily goal reached: ${changes.dailyGoal.solvedToday}/${changes.dailyGoal.target} today 🎯`, 6000);
      return changes;
    },
    [toast]
  );
}
