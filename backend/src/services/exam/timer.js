// Exam clock. The server is authoritative. Pure functions over plain exam/attempt objects.
//
// Exam: status 'draft' | 'open' | 'running' | 'paused' | 'ended'
//       startedAt, endsAt (global deadline, already includes pauses and global extensions), pausedAt
// Attempt: extraMinutes (per-candidate extension)

const MINUTE = 60 * 1000;
const ms = (d) => (d ? new Date(d).getTime() : null);

const startExam = (exam, now = Date.now()) => ({
  status: 'running',
  startedAt: new Date(now),
  endsAt: new Date(now + exam.durationMinutes * MINUTE),
  pausedAt: null,
  totalPausedMs: 0,
});

const pauseExam = (exam, now = Date.now()) => ({ status: 'paused', pausedAt: new Date(now) });

// On resume, the deadline moves forward by the length of the pause.
const resumeExam = (exam, now = Date.now()) => {
  const pausedFor = Math.max(0, now - ms(exam.pausedAt));
  return {
    status: 'running',
    pausedAt: null,
    endsAt: new Date(ms(exam.endsAt) + pausedFor),
    totalPausedMs: (exam.totalPausedMs || 0) + pausedFor,
  };
};

const extendExam = (exam, minutes) => ({
  endsAt: new Date(ms(exam.endsAt) + minutes * MINUTE),
  extraMinutes: (exam.extraMinutes || 0) + minutes,
});

// Deadline for one candidate: global deadline + their own extension.
const attemptDeadline = (exam, attempt) => {
  if (!exam.endsAt) return null;
  return new Date(ms(exam.endsAt) + (attempt?.extraMinutes || 0) * MINUTE);
};

// Milliseconds left for this candidate. Frozen while paused; 0 once the exam has ended.
const remainingMs = (exam, attempt, now = Date.now()) => {
  if (exam.status === 'ended') return 0;
  const deadline = attemptDeadline(exam, attempt);
  if (!deadline) return null; // not started yet
  const reference = exam.status === 'paused' ? ms(exam.pausedAt) : now;
  return Math.max(0, deadline.getTime() - reference);
};

// Why work (draft/run/submit) is not accepted right now, or null if it is.
const workBlockedReason = (exam, attempt, now = Date.now()) => {
  if (exam.status === 'paused') return 'EXAM_PAUSED';
  if (exam.status === 'ended') return 'EXAM_ENDED';
  if (exam.status !== 'running') return 'EXAM_NOT_STARTED';
  if (!attempt || attempt.status === 'not_started') return 'ATTEMPT_NOT_STARTED';
  if (attempt.status === 'finished') return 'ATTEMPT_FINISHED';
  if (remainingMs(exam, attempt, now) <= 0) return 'TIME_UP';
  return null;
};

module.exports = { MINUTE, startExam, pauseExam, resumeExam, extendExam, attemptDeadline, remainingMs, workBlockedReason };
