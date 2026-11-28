// Exam scoring. Pure functions.

const DEFAULT_POINTS = { easy: 10, medium: 20, hard: 30 };

// Points for one question: per-problem override, else by difficulty.
const pointsFor = (exam, problemId, difficulty) => {
  const override = (exam.problemPoints || []).find((p) => String(p.problemId) === String(problemId));
  if (override) return override.points;
  const byDifficulty = { ...DEFAULT_POINTS, ...(exam.pointsByDifficulty || {}) };
  return byDifficulty[difficulty] ?? DEFAULT_POINTS.easy;
};

// points * passed / total, rounded to 2 decimals.
const scoreFor = (points, passed, total) => {
  if (!total || total < 0 || !points) return 0;
  const ratio = Math.min(1, Math.max(0, passed / total));
  return Math.round(points * ratio * 100) / 100;
};

// Decides whether a new judged submission replaces the stored best for its question.
// A higher score wins; on a tie the earlier submission is kept.
const isBetter = (current, candidate) => !current || candidate.score > current.score;

// Recomputes an attempt's total from its best entries.
const totalScore = (best = []) => Math.round(best.reduce((sum, b) => sum + (b.score || 0), 0) * 100) / 100;

const maxScore = (questions = []) => Math.round(questions.reduce((sum, q) => sum + (q.points || 0), 0) * 100) / 100;

module.exports = { DEFAULT_POINTS, pointsFor, scoreFor, isBetter, totalScore, maxScore };
