// Exam code execution: sample runs, judged submissions, and finishing attempts.
// All Judge0 calls go through one FIFO queue (EXAM_JUDGE_CONCURRENCY).
const Problem = require('../../models/Problem');
const ExamAttempt = require('../../models/ExamAttempt');
const ExamSubmission = require('../../models/ExamSubmission');
const ExamCandidate = require('../../models/ExamCandidate');
const { env } = require('../../config/env');
const { STATUS, getLanguageId, runAgainstTestCases } = require('../judge0');
const { createQueue } = require('./judgeQueue');
const { scoreFor, isBetter, totalScore } = require('./scoring');
const { examError } = require('./errors');
const live = require('./live');
const { publishAttempt, iso } = require('./monitor');

const queue = createQueue({ concurrency: env.exam.judgeConcurrency, maxWaiting: env.exam.judgeMaxQueue });
const COMPILE_ERROR = 6;
const AUTO_RETRIES = 3;

// Same verdict rules as the practice judge (controllers/submission.controller.js).
const summarise = (results) => {
  let passed = 0;
  let runtime = 0;
  let memory = 0;
  let status = 'accepted';
  for (const r of results) {
    runtime += parseFloat(r.time) || 0;
    memory = Math.max(memory, r.memory || 0);
    if (r.status_id === STATUS.ACCEPTED) passed++;
    else if (status === 'accepted') status = r.status_id === STATUS.WRONG_ANSWER ? 'wrong' : 'error';
  }
  return { passed, total: results.length, status, runtime: Number(runtime.toFixed(3)), memory };
};

const compileError = (results) => {
  const r = results.find((x) => x.status_id === COMPILE_ERROR);
  return r ? String(r.compile_output || r.status?.description || 'Compilation error').slice(0, 4000) : '';
};

// Visible (sample) tests: full details are returned, as students can see these tests anyway.
const runVisible = async ({ problem, language, code }) => {
  const { value: results, queuedMs } = await queue.run(() =>
    runAgainstTestCases(code, getLanguageId(language), problem.visibleTestCases)
  );
  const summary = summarise(results);
  return {
    ...summary,
    errorMessage: compileError(results),
    queuedMs,
    testCases: results.map((t) => ({
      stdin: t.stdin,
      expectedOutput: t.expected_output,
      stdout: t.stdout,
      stderr: t.stderr,
      compileOutput: t.compile_output,
      statusId: t.status_id,
      status: t.status?.description,
      time: t.time,
      memory: t.memory,
    })),
  };
};

// Serialises updates of one attempt's best scores (single host process).
const locks = new Map();
const withAttemptLock = (attemptId, fn) => {
  const key = String(attemptId);
  const prev = locks.get(key) || Promise.resolve();
  const run = prev.then(fn, fn);
  const settled = run.catch(() => {});
  locks.set(key, settled);
  settled.then(() => locks.get(key) === settled && locks.delete(key));
  return run;
};

const submissionSummary = (sub, candidate, title) => ({
  id: String(sub._id),
  attemptId: String(sub.attemptId),
  candidateId: String(sub.candidateId),
  rollNumber: candidate?.rollNumber,
  problemId: String(sub.problemId),
  title,
  language: sub.language,
  kind: sub.kind,
  status: sub.status,
  passed: sub.passed,
  total: sub.total,
  score: sub.score,
  createdAt: iso(sub.createdAt),
  judgedAt: iso(sub.judgedAt),
});

// Never throws: it is often called without awaiting.
const publishSubmission = async (sub) => {
  try {
    if (!live.hasSubscribers(sub.examId)) return;
    const [candidate, attempt] = await Promise.all([
      ExamCandidate.findById(sub.candidateId).select('rollNumber').lean(),
      ExamAttempt.findById(sub.attemptId).select('questions').lean(),
    ]);
    const title = attempt?.questions.find((q) => String(q.problemId) === String(sub.problemId))?.title;
    live.publish(sub.examId, { type: 'submission', submission: submissionSummary(sub, candidate, title) });
  } catch (err) {
    console.error('Exam submission publish failed:', err.message);
  }
};

// Records a judged submission as the question's best if it scores higher.
// Runner failures (Judge0 unreachable) never count.
const applyResult = (sub) =>
  withAttemptLock(sub.attemptId, async () => {
    const update = {};
    if (!sub.runnerError) {
      const attempt = await ExamAttempt.findById(sub.attemptId).select('best').lean();
      if (!attempt) return;
      const current = attempt.best.find((b) => String(b.problemId) === String(sub.problemId));
      const entry = { problemId: sub.problemId, submissionId: sub._id, score: sub.score, passed: sub.passed, total: sub.total };
      if (isBetter(current, entry)) {
        const best = [...attempt.best.filter((b) => String(b.problemId) !== String(sub.problemId)), entry];
        update.$set = { best, totalScore: totalScore(best) };
      }
    }
    if (sub.kind === 'auto') update.$inc = { judgingPending: -1 };
    if (Object.keys(update).length) await ExamAttempt.updateOne({ _id: sub.attemptId }, update);
  });

// Judges a pending submission against the hidden tests.
// Manual submissions fail fast (the student is told to retry); auto submissions are retried in the background.
const judgeSubmission = async (submissionId) => {
  const sub = await ExamSubmission.findById(submissionId);
  if (!sub || sub.status !== 'pending') return sub;

  const [problem, attempt] = await Promise.all([
    Problem.findById(sub.problemId).select('hiddenTestCases').lean(),
    ExamAttempt.findById(sub.attemptId).select('questions').lean(),
  ]);
  const question = attempt?.questions.find((q) => String(q.problemId) === String(sub.problemId));

  try {
    if (!problem || !question) throw examError(422, 'QUESTION_UNAVAILABLE', 'This question is no longer available');
    const { value: results } = await queue.run(() =>
      runAgainstTestCases(sub.code, getLanguageId(sub.language), problem.hiddenTestCases)
    );
    const summary = summarise(results);
    sub.set({
      status: summary.status,
      passed: summary.passed,
      total: summary.total,
      score: scoreFor(question.points, summary.passed, summary.total),
      results: results.map((r) => ({
        statusId: r.status_id,
        status: r.status?.description,
        time: parseFloat(r.time) || 0,
        memory: r.memory || 0,
      })),
      errorMessage: compileError(results),
      runnerError: '',
      judgedAt: new Date(),
    });
    sub.tries += 1;
    await sub.save();
    await applyResult(sub);
  } catch (err) {
    sub.tries += 1;
    sub.runnerError = String(err.message || 'Runner error').slice(0, 500);
    const retry = sub.kind === 'auto' && sub.tries < AUTO_RETRIES && err.code !== 'QUESTION_UNAVAILABLE';
    if (!retry) {
      sub.status = 'error';
      sub.judgedAt = new Date();
    }
    await sub.save();
    if (retry) {
      setTimeout(() => judgeSubmission(sub._id).catch(() => {}), 5000 * sub.tries).unref();
    } else if (sub.kind === 'auto') {
      await applyResult(sub);
    }
    if (sub.kind === 'manual') {
      await publishSubmission(sub);
      publishAttempt(sub.attemptId);
      throw err.statusCode ? err : examError(502, 'RUNNER_UNAVAILABLE', 'The code runner is unavailable. Please try again.');
    }
  }
  await publishSubmission(sub);
  publishAttempt(sub.attemptId);
  return sub;
};

// Latest draft per question (any language).
const latestDrafts = (attempt) => {
  const byProblem = new Map();
  for (const d of attempt.drafts || []) {
    const key = String(d.problemId);
    const prev = byProblem.get(key);
    if (!prev || new Date(d.updatedAt) > new Date(prev.updatedAt)) byProblem.set(key, d);
  }
  return byProblem;
};

// Marks an attempt finished (once) and auto-submits every question whose latest draft
// differs from its latest submission. Judging continues in the background.
const finalizeAttempt = async (attemptId, reason) => {
  const now = new Date();
  const attempt = await ExamAttempt.findOneAndUpdate(
    { _id: attemptId, status: { $ne: 'finished' } },
    { $set: { status: 'finished', finishedAt: now, finishReason: reason } },
    { new: true }
  ).lean();
  if (!attempt) return null;

  const toJudge = [];
  if (attempt.startedAt) {
    const drafts = latestDrafts(attempt);
    for (const q of attempt.questions) {
      const draft = drafts.get(String(q.problemId));
      if (!draft || !draft.code.trim()) continue;
      const last = await ExamSubmission.findOne({ attemptId: attempt._id, problemId: q.problemId })
        .sort({ createdAt: -1 })
        .select('code language')
        .lean();
      if (last && last.code === draft.code && last.language === draft.language) continue;
      toJudge.push(
        await ExamSubmission.create({
          examId: attempt.examId,
          attemptId: attempt._id,
          candidateId: attempt.candidateId,
          problemId: q.problemId,
          language: draft.language,
          code: draft.code,
          kind: 'auto',
        })
      );
    }
    if (toJudge.length) {
      await ExamAttempt.updateOne(
        { _id: attempt._id },
        { $inc: { judgingPending: toJudge.length, submissionCount: toJudge.length } }
      );
    }
  }
  publishAttempt(attempt._id);
  for (const sub of toJudge) {
    publishSubmission(sub);
    judgeSubmission(sub._id).catch((err) => console.error('Auto-submission judging failed:', err.message));
  }
  return attempt;
};

// After a restart: fix pending counters and judge anything left pending.
const recoverPending = async () => {
  const pending = await ExamSubmission.find({ status: 'pending' }).select('_id attemptId kind').lean();
  await ExamAttempt.updateMany({ judgingPending: { $ne: 0 } }, { $set: { judgingPending: 0 } });
  const autoCounts = new Map();
  for (const p of pending) {
    if (p.kind === 'auto') autoCounts.set(String(p.attemptId), (autoCounts.get(String(p.attemptId)) || 0) + 1);
  }
  for (const [attemptId, n] of autoCounts) await ExamAttempt.updateOne({ _id: attemptId }, { $set: { judgingPending: n } });
  for (const p of pending) {
    if (p.kind === 'manual') {
      // The student's request died with the old process; judge it so the work still counts.
      await ExamSubmission.updateOne({ _id: p._id }, { $set: { kind: 'auto' } });
      await ExamAttempt.updateOne({ _id: p.attemptId }, { $inc: { judgingPending: 1 } });
    }
    judgeSubmission(p._id).catch((err) => console.error('Recovered submission judging failed:', err.message));
  }
  return pending.length;
};

module.exports = {
  queue,
  summarise,
  runVisible,
  judgeSubmission,
  finalizeAttempt,
  recoverPending,
  latestDrafts,
  publishSubmission,
  submissionSummary,
};
