// Builds the host's view of candidates (monitor rows) and pushes updates to the live WebSocket.
const Exam = require('../../models/Exam');
const ExamCandidate = require('../../models/ExamCandidate');
const ExamAttempt = require('../../models/ExamAttempt');
const { env } = require('../../config/env');
const timer = require('./timer');
const { maxScore } = require('./scoring');
const live = require('./live');

const FLAG_TYPES = ['ip_change_rejected', 'ip_conflict_rejected', 'devtools_suspected'];

const iso = (d) => (d ? new Date(d).toISOString() : null);
const countsObject = (counts) => (counts instanceof Map ? Object.fromEntries(counts) : { ...(counts || {}) });

// Public timer state of an exam.
const examClock = (exam, now = Date.now()) => ({
  id: String(exam._id),
  status: exam.status,
  durationMinutes: exam.durationMinutes,
  startedAt: iso(exam.startedAt),
  endsAt: iso(exam.endsAt),
  pausedAt: iso(exam.pausedAt),
  extraMinutes: exam.extraMinutes || 0,
  endedAt: iso(exam.endedAt),
  endReason: exam.endReason || null,
  remainingMs: timer.remainingMs(exam, null, now),
  serverTime: new Date(now).toISOString(),
});

const isConnected = (attempt, now = Date.now()) =>
  Boolean(
    attempt?.lastHeartbeatAt &&
      attempt.status !== 'finished' &&
      now - new Date(attempt.lastHeartbeatAt).getTime() < env.exam.disconnectAfterMs
  );

// One row per candidate. `attempt` is null if the candidate never logged in.
const buildRow = (candidate, attempt, exam, now = Date.now()) => {
  const eventCounts = countsObject(attempt?.eventCounts);
  const eventTotal = attempt?.eventTotal || 0;
  const current = attempt?.currentProblemId
    ? attempt.questions.find((q) => String(q.problemId) === String(attempt.currentProblemId))
    : null;
  const deadline = attempt ? timer.attemptDeadline(exam, attempt) : null;

  return {
    candidateId: String(candidate._id),
    attemptId: attempt ? String(attempt._id) : null,
    rollNumber: candidate.rollNumber,
    name: candidate.name,
    group: candidate.group,
    status: attempt ? attempt.status : 'not_logged_in',
    connected: isConnected(attempt, now),
    lastHeartbeatAt: iso(attempt?.lastHeartbeatAt),
    ip: attempt?.boundIp || null,
    currentProblemId: attempt?.currentProblemId ? String(attempt.currentProblemId) : null,
    currentQuestion: current ? current.order : null,
    focused: attempt ? attempt.focused : null,
    fullscreen: attempt ? attempt.fullscreen : null,
    questionCount: attempt?.questions.length || 0,
    score: attempt?.totalScore || 0,
    maxScore: attempt ? maxScore(attempt.questions) : 0,
    solved: attempt ? attempt.best.filter((b) => b.total > 0 && b.passed === b.total).length : 0,
    submissions: attempt?.submissionCount || 0,
    judgingPending: attempt?.judgingPending || 0,
    eventTotal,
    eventCounts,
    flagged: eventTotal >= env.exam.flagEventThreshold || FLAG_TYPES.some((t) => eventCounts[t] > 0),
    extraMinutes: attempt?.extraMinutes || 0,
    deadline: iso(deadline),
    remainingMs: attempt ? timer.remainingMs(exam, attempt, now) : null,
    startedAt: iso(attempt?.startedAt),
    finishedAt: iso(attempt?.finishedAt),
    finishReason: attempt?.finishReason || null,
  };
};

const summarize = (rows) => ({
  total: rows.length,
  notLoggedIn: rows.filter((r) => r.status === 'not_logged_in').length,
  notStarted: rows.filter((r) => r.status === 'not_started').length,
  inProgress: rows.filter((r) => r.status === 'in_progress').length,
  finished: rows.filter((r) => r.status === 'finished').length,
  connected: rows.filter((r) => r.connected).length,
  flagged: rows.filter((r) => r.flagged).length,
  judgingPending: rows.reduce((n, r) => n + r.judgingPending, 0),
});

const snapshot = async (exam, judgeQueueStats) => {
  const now = Date.now();
  const [candidates, attempts] = await Promise.all([
    ExamCandidate.find({ examId: exam._id }).sort({ rollNumber: 1 }).lean(),
    ExamAttempt.find({ examId: exam._id }).select('-drafts').lean(),
  ]);
  const byCandidate = new Map(attempts.map((a) => [String(a.candidateId), a]));
  const rows = candidates.map((c) => buildRow(c, byCandidate.get(String(c._id)) || null, exam, now));
  return { serverTime: new Date(now).toISOString(), exam: examClock(exam, now), summary: summarize(rows), judgeQueue: judgeQueueStats, rows };
};

// Pushes the latest row for one attempt to connected hosts.
const publishAttempt = async (attemptId) => {
  try {
    const attempt = await ExamAttempt.findById(attemptId).select('-drafts').lean();
    if (!attempt || !live.hasSubscribers(attempt.examId)) return;
    const [candidate, exam] = await Promise.all([
      ExamCandidate.findById(attempt.candidateId).lean(),
      Exam.findById(attempt.examId).lean(),
    ]);
    if (candidate && exam) live.publish(exam._id, { type: 'attempt', row: buildRow(candidate, attempt, exam) });
  } catch (err) {
    console.error('Exam monitor publish failed:', err.message);
  }
};

const publishExam = (exam) => live.publish(exam._id, { type: 'exam', exam: examClock(exam) });

const publishRefresh = (examId, reason) => live.publish(examId, { type: 'refresh', reason });

module.exports = { examClock, buildRow, snapshot, publishAttempt, publishExam, publishRefresh, isConnected, iso, countsObject };
