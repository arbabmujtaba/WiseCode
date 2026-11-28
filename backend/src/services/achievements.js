// Motivation and achievements: streaks, daily goal, badges, milestones, messages.
//
// Activity is derived from the submissions collection, grouped by calendar day in the
// user's time zone (sent by the browser as the X-Timezone header). Only the daily goal,
// last time zone and earned badges are stored (models/Progress.js). Badges are awarded
// once and kept, even if the underlying data later changes (e.g. a problem is deleted).
const mongoose = require('mongoose');
const Submission = require('../models/Submission');
const Problem = require('../models/Problem');
const Progress = require('../models/Progress');
const Explanation = require('../models/Explanation');
const Post = require('../models/Post');

const MIN_GOAL = 1;
const MAX_GOAL = 10;
const MILESTONES = [1, 5, 10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500];

// `metric` names a key of the stats object built in collectStats().
// `icon` is a lucide-react icon name (mapped in frontend/src/lib/achievements.js).
const BADGES = [
  { key: 'first_solve', name: 'First Blood', description: 'Solve your first problem', icon: 'Sparkles', tier: 'bronze', category: 'solving', metric: 'solved', target: 1 },
  { key: 'solved_10', name: 'Problem Crusher', description: 'Solve 10 problems', icon: 'Hammer', tier: 'bronze', category: 'solving', metric: 'solved', target: 10 },
  { key: 'solved_25', name: 'Quarter Century', description: 'Solve 25 problems', icon: 'Medal', tier: 'silver', category: 'solving', metric: 'solved', target: 25 },
  { key: 'solved_50', name: 'Half Century', description: 'Solve 50 problems', icon: 'Award', tier: 'silver', category: 'solving', metric: 'solved', target: 50 },
  { key: 'solved_100', name: 'Centurion', description: 'Solve 100 problems', icon: 'Crown', tier: 'gold', category: 'solving', metric: 'solved', target: 100 },
  { key: 'medium_10', name: 'Steady Climber', description: 'Solve 10 medium problems', icon: 'TrendingUp', tier: 'silver', category: 'mastery', metric: 'medium', target: 10 },
  { key: 'hard_1', name: 'Hard Hitter', description: 'Solve a hard problem', icon: 'Mountain', tier: 'silver', category: 'mastery', metric: 'hard', target: 1 },
  { key: 'hard_10', name: 'Fearless', description: 'Solve 10 hard problems', icon: 'Gem', tier: 'gold', category: 'mastery', metric: 'hard', target: 10 },
  { key: 'topics_5', name: 'Explorer', description: 'Solve problems in 5 different topics', icon: 'Compass', tier: 'bronze', category: 'mastery', metric: 'topics', target: 5 },
  { key: 'topics_10', name: 'Well Rounded', description: 'Solve problems in 10 different topics', icon: 'Puzzle', tier: 'gold', category: 'mastery', metric: 'topics', target: 10 },
  { key: 'polyglot', name: 'Polyglot', description: 'Get accepted in JavaScript, Java and C++', icon: 'Languages', tier: 'silver', category: 'mastery', metric: 'languages', target: 3 },
  { key: 'streak_3', name: 'On Fire', description: 'Reach a 3-day coding streak', icon: 'Flame', tier: 'bronze', category: 'streaks', metric: 'longestStreak', target: 3 },
  { key: 'streak_7', name: 'Week Warrior', description: 'Reach a 7-day coding streak', icon: 'CalendarCheck', tier: 'silver', category: 'streaks', metric: 'longestStreak', target: 7 },
  { key: 'streak_30', name: 'Unstoppable', description: 'Reach a 30-day coding streak', icon: 'Rocket', tier: 'gold', category: 'streaks', metric: 'longestStreak', target: 30 },
  { key: 'goal_7', name: 'Goal Getter', description: 'Meet your daily goal on 7 days', icon: 'Target', tier: 'silver', category: 'streaks', metric: 'goalDays', target: 7 },
  { key: 'submissions_100', name: 'Persistent', description: 'Make 100 submissions', icon: 'Repeat', tier: 'silver', category: 'solving', metric: 'submissions', target: 100 },
  { key: 'explain_1', name: 'Think Aloud', description: 'Explain your approach before coding', icon: 'Mic', tier: 'bronze', category: 'thinking', metric: 'explanations', target: 1 },
  { key: 'explain_5', name: 'Architect', description: 'Get 5 explanations rated "ready to code"', icon: 'Brain', tier: 'gold', category: 'thinking', metric: 'strongExplanations', target: 5 },
  { key: 'social_1', name: 'Sharer', description: 'Share your first post on the feed', icon: 'Megaphone', tier: 'bronze', category: 'community', metric: 'posts', target: 1 },
];

const BADGE_BY_KEY = new Map(BADGES.map((b) => [b.key, b]));

const QUOTES = [
  'Consistency beats intensity. One problem a day adds up fast.',
  'Every wrong answer narrows down the right one.',
  'Talk through the idea first; the code gets easier.',
  'Hard problems are just easy problems you have not met yet.',
  'Small, daily wins build real interview confidence.',
  'Draw it, trace it, then code it.',
  'The best time to start a streak was yesterday. The next best time is now.',
  'Edge cases are where good solutions become great ones.',
  'You do not need to be fast. You need to keep showing up.',
  'Brute force first, optimise second. Both count as progress.',
];

// ---------- dates ----------

const safeTimeZone = (tz) => {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
};

// YYYY-MM-DD for `date` in time zone `tz`.
const dayKeyIn = (date, tz) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

// Shifts a YYYY-MM-DD key by `n` days (calendar arithmetic, independent of time zone).
const shiftKey = (key, n) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const computeStreaks = (activeDays, today) => {
  let current = 0;
  let cursor = activeDays.has(today) ? today : shiftKey(today, -1); // still alive from yesterday
  while (activeDays.has(cursor)) {
    current++;
    cursor = shiftKey(cursor, -1);
  }

  let longest = 0;
  let run = 0;
  let prev = null;
  for (const key of [...activeDays].sort()) {
    run = prev && shiftKey(prev, 1) === key ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = key;
  }
  return { current, longest: Math.max(longest, current), activeToday: activeDays.has(today) };
};

// ---------- stats ----------

const dailyActivity = (userId, tz) =>
  Submission.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)) } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: tz } },
        submissions: { $sum: 1 },
        accepted: { $sum: { $cond: [{ $eq: ['$status', 'accepted'] }, 1, 0] } },
        solvedProblems: { $addToSet: { $cond: [{ $eq: ['$status', 'accepted'] }, '$problemId', null] } },
      },
    },
  ]);

const collectStats = async (user, tz, dailyGoal) => {
  const userId = user._id;
  const [days, solvedDocs, languages, explanations, strongExplanations, posts] = await Promise.all([
    dailyActivity(userId, tz),
    Problem.find({ _id: { $in: user.problemSolved || [] } }).select('difficulty tags').lean(),
    Submission.distinct('language', { userId, status: 'accepted' }),
    Explanation.countDocuments({ userId }),
    Explanation.countDocuments({ userId, verdict: 'ready' }),
    Post.countDocuments({ author: userId }),
  ]);

  const byDay = new Map(
    days.map((d) => [d._id, { submissions: d.submissions, solved: d.solvedProblems.filter(Boolean).length }])
  );
  const today = dayKeyIn(new Date(), tz);
  const streak = computeStreaks(new Set(byDay.keys()), today);

  const week = [];
  for (let i = 6; i >= 0; i--) {
    const date = shiftKey(today, -i);
    const d = byDay.get(date) || { submissions: 0, solved: 0 };
    week.push({ date, solved: d.solved, submissions: d.submissions, goalMet: d.solved >= dailyGoal });
  }

  const count = (pred) => solvedDocs.filter(pred).length;
  return {
    today,
    streak,
    week,
    todayActivity: byDay.get(today) || { submissions: 0, solved: 0 },
    metrics: {
      solved: solvedDocs.length,
      easy: count((p) => p.difficulty === 'easy'),
      medium: count((p) => p.difficulty === 'medium'),
      hard: count((p) => p.difficulty === 'hard'),
      topics: new Set(solvedDocs.map((p) => p.tags)).size,
      languages: languages.length,
      submissions: days.reduce((n, d) => n + d.submissions, 0),
      accepted: days.reduce((n, d) => n + d.accepted, 0),
      longestStreak: streak.longest,
      goalDays: [...byDay.values()].filter((d) => d.solved >= dailyGoal).length,
      explanations,
      strongExplanations,
      posts,
    },
  };
};

// ---------- presentation ----------

const publicBadge = (badge, metrics, earned) => ({
  key: badge.key,
  name: badge.name,
  description: badge.description,
  icon: badge.icon,
  tier: badge.tier,
  category: badge.category,
  target: badge.target,
  current: Math.min(metrics[badge.metric] || 0, badge.target),
  earned: !!earned,
  earnedAt: earned?.earnedAt || null,
});

const milestoneFor = (solved) => {
  const next = MILESTONES.find((m) => m > solved) ?? null;
  const previous = [...MILESTONES].reverse().find((m) => m <= solved) ?? 0;
  return { current: solved, previous, next };
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Picks the single most relevant message for the user's current state.
const motivationFor = ({ streak, goal, metrics, milestone, newBadges, today }) => {
  if (newBadges.length) {
    return { tone: 'success', title: 'New badge unlocked!', message: `You earned ${newBadges.map((b) => b.name).join(', ')}. Keep it going.` };
  }
  if (!metrics.submissions) {
    return { tone: 'primary', title: 'Welcome to WiseCode', message: 'Every expert started with a single problem. Pick an easy one and get your first win today.' };
  }
  if (streak.current > 0 && !streak.activeToday) {
    return { tone: 'warning', title: 'Keep your streak alive', message: `Your ${plural(streak.current, 'day')} streak is on the line. One submission today keeps it going.` };
  }
  if (goal.met) {
    return { tone: 'success', title: 'Daily goal complete', message: `You solved ${plural(goal.solvedToday, 'problem')} today. Anything more is a bonus.` };
  }
  if (milestone.next && milestone.next - metrics.solved <= 2) {
    const left = milestone.next - metrics.solved;
    return { tone: 'info', title: 'Milestone in sight', message: `Just ${plural(left, 'more problem')} to reach ${milestone.next} solved.` };
  }
  if (streak.activeToday) {
    const left = goal.target - goal.solvedToday;
    return { tone: 'info', title: 'Good momentum', message: `${plural(left, 'more problem')} to hit today's goal.` };
  }
  // Stable for the whole day so the message does not change on every page load.
  const n = [...today].reduce((h, c) => h + c.charCodeAt(0), 0);
  return { tone: 'primary', title: 'Daily motivation', message: QUOTES[n % QUOTES.length] };
};

// ---------- public API ----------

const getProgressDoc = async (userId, timezone) => {
  const tz = safeTimeZone(timezone);
  const update = tz ? { $set: { timezone: tz } } : {};
  return Progress.findOneAndUpdate({ userId }, { ...update, $setOnInsert: { userId } }, { upsert: true, new: true }).lean();
};

/**
 * Recomputes the user's progress, awards any newly earned badges and returns the full state.
 * @param user   Mongoose user document (needs _id and problemSolved)
 * @param opts.timezone  IANA time zone from the browser (optional)
 */
const evaluateProgress = async (user, { timezone } = {}) => {
  const doc = await getProgressDoc(user._id, timezone);
  const tz = safeTimeZone(doc.timezone) || 'UTC';
  const stats = await collectStats(user, tz, doc.dailyGoal);
  const { metrics } = stats;

  const earned = new Map(doc.badges.map((b) => [b.key, b]));
  const newBadges = [];
  for (const badge of BADGES) {
    if (earned.has(badge.key) || (metrics[badge.metric] || 0) < badge.target) continue;
    const entry = { key: badge.key, earnedAt: new Date() };
    // Conditional push: concurrent requests cannot award the same badge twice.
    const res = await Progress.updateOne({ userId: user._id, 'badges.key': { $ne: badge.key } }, { $push: { badges: entry } });
    if (res.modifiedCount) {
      earned.set(badge.key, entry);
      newBadges.push(publicBadge(badge, metrics, entry));
    }
  }

  const goal = {
    target: doc.dailyGoal,
    solvedToday: stats.todayActivity.solved,
    submissionsToday: stats.todayActivity.submissions,
    met: stats.todayActivity.solved >= doc.dailyGoal,
    daysMetThisWeek: stats.week.filter((d) => d.goalMet).length,
  };
  const streak = { ...stats.streak, atRisk: stats.streak.current > 0 && !stats.streak.activeToday };
  const milestone = milestoneFor(metrics.solved);

  return {
    timezone: tz,
    today: stats.today,
    streak,
    dailyGoal: goal,
    week: stats.week,
    totals: metrics,
    milestone,
    badges: BADGES.map((b) => publicBadge(b, metrics, earned.get(b.key))),
    newBadges,
    motivation: motivationFor({ streak, goal, metrics, milestone, newBadges, today: stats.today }),
  };
};

// Small summary attached to submit/explain/post responses so the UI can celebrate.
const progressSummary = (p) => ({
  newBadges: p.newBadges,
  streak: p.streak,
  dailyGoal: p.dailyGoal,
  motivation: p.motivation,
});

// Never lets an achievements failure break the main request.
const safeEvaluate = async (user, opts) => {
  try {
    return progressSummary(await evaluateProgress(user, opts));
  } catch (err) {
    console.error('Progress evaluation failed:', err.message);
    return null;
  }
};

const setDailyGoal = async (userId, target) => {
  const n = Number(target);
  if (!Number.isInteger(n) || n < MIN_GOAL || n > MAX_GOAL) {
    const err = new Error(`Daily goal must be a whole number from ${MIN_GOAL} to ${MAX_GOAL}`);
    err.statusCode = 400;
    throw err;
  }
  await Progress.updateOne({ userId }, { $set: { dailyGoal: n }, $setOnInsert: { userId } }, { upsert: true });
};

// Current streak only (used to verify streak posts).
const currentStreak = async (user, timezone) => {
  const doc = await getProgressDoc(user._id, timezone);
  const tz = safeTimeZone(doc.timezone) || 'UTC';
  const days = await dailyActivity(user._id, tz);
  return computeStreaks(new Set(days.map((d) => d._id)), dayKeyIn(new Date(), tz)).current;
};

const hasBadge = async (userId, key) => !!(await Progress.exists({ userId, 'badges.key': key }));

module.exports = {
  BADGES,
  BADGE_BY_KEY,
  MIN_GOAL,
  MAX_GOAL,
  evaluateProgress,
  safeEvaluate,
  setDailyGoal,
  currentStreak,
  hasBadge,
  // exported for tests
  computeStreaks,
  shiftKey,
  safeTimeZone,
};
