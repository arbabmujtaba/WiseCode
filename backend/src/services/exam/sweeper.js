// Background loop (exam mode only):
// - finishes attempts whose time is up (auto-submitting their drafts),
// - ends an exam once every candidate's deadline has passed,
// - tells hosts when a candidate stops sending heartbeats.
const Exam = require('../../models/Exam');
const ExamAttempt = require('../../models/ExamAttempt');
const { env } = require('../../config/env');
const timer = require('./timer');
const { finalizeAttempt } = require('./judging');
const { publishAttempt, publishExam, isConnected } = require('./monitor');

const connected = new Set(); // attempt ids last seen as connected

const markSeen = (attemptId) => connected.add(String(attemptId));

const endExam = async (examId, reason) => {
  const now = new Date();
  const exam = await Exam.findOneAndUpdate(
    { _id: examId, status: { $in: ['open', 'running', 'paused'] } },
    { $set: { status: 'ended', endedAt: now, endReason: reason, pausedAt: null } },
    { new: true }
  );
  if (!exam) return null;
  const open = await ExamAttempt.find({ examId, status: { $ne: 'finished' } }).select('_id').lean();
  const attemptReason = reason === 'host' ? 'host_ended' : 'time_up';
  for (const a of open) await finalizeAttempt(a._id, attemptReason);
  publishExam(exam);
  return exam;
};

const sweepExam = async (exam, now) => {
  const unfinished = await ExamAttempt.find({ examId: exam._id, status: { $ne: 'finished' } })
    .select('status extraMinutes')
    .lean();
  let latestDeadline = new Date(exam.endsAt).getTime();
  for (const a of unfinished) {
    const deadline = timer.attemptDeadline(exam, a).getTime();
    if (a.status === 'in_progress' && deadline <= now) await finalizeAttempt(a._id, 'time_up');
    else latestDeadline = Math.max(latestDeadline, deadline);
  }
  if (now >= latestDeadline) await endExam(exam._id, 'time_up');
};

const sweepPresence = async (now) => {
  if (!connected.size) return;
  const attempts = await ExamAttempt.find({ _id: { $in: [...connected] } })
    .select('status lastHeartbeatAt')
    .lean();
  for (const a of attempts) {
    if (!isConnected(a, now)) {
      connected.delete(String(a._id));
      publishAttempt(a._id);
    }
  }
};

let running = false;
const sweep = async () => {
  if (running) return;
  running = true;
  try {
    const now = Date.now();
    const exams = await Exam.find({ status: 'running' }).lean();
    for (const exam of exams) await sweepExam(exam, now);
    await sweepPresence(now);
  } catch (err) {
    console.error('Exam sweeper failed:', err.message);
  } finally {
    running = false;
  }
};

let handle = null;
const start = () => {
  if (!handle) handle = setInterval(sweep, env.exam.sweepIntervalMs);
  handle.unref?.();
  return sweep();
};
const stop = () => {
  clearInterval(handle);
  handle = null;
};

module.exports = { start, stop, sweep, endExam, markSeen };
