// Student (candidate) side of exam mode. Every route runs after studentNetwork; all but login after requireCandidate.
const crypto = require('crypto');
const mongoose = require('mongoose');
const Problem = require('../models/Problem');
const Exam = require('../models/Exam');
const ExamCandidate = require('../models/ExamCandidate');
const ExamAttempt = require('../models/ExamAttempt');
const ExamSubmission = require('../models/ExamSubmission');
const { CLIENT_EVENT_TYPES } = require('../models/ProctorEvent');
const { env } = require('../config/env');
const { normalizeLanguage } = require('../services/judge0');
const { assignQuestions } = require('../services/exam/assignment');
const { pointsFor, maxScore } = require('../services/exam/scoring');
const timer = require('../services/exam/timer');
const { examError, handle } = require('../services/exam/errors');
const loginLimiter = require('../services/exam/loginLimiter');
const events = require('../services/exam/events');
const judging = require('../services/exam/judging');
const sweeper = require('../services/exam/sweeper');
const { publishAttempt, iso } = require('../services/exam/monitor');
const { issueCandidateSession, clearCandidateSession } = require('../middleware/examAccess');

const MAX_CODE_LENGTH = 100000;
const MAX_EVENTS_PER_BATCH = 50;

const BLOCKED = {
  EXAM_PAUSED: [423, 'The exam is paused by the invigilator.'],
  EXAM_ENDED: [409, 'The exam has ended.'],
  EXAM_NOT_STARTED: [409, 'The exam has not started yet.'],
  ATTEMPT_NOT_STARTED: [409, 'Start the exam first.'],
  ATTEMPT_FINISHED: [409, 'You have already finished this exam.'],
  TIME_UP: [409, 'Time is up.'],
};

const assertCanWork = (exam, attempt) => {
  const reason = timer.workBlockedReason(exam, attempt);
  if (reason) throw examError(BLOCKED[reason][0], reason, BLOCKED[reason][1]);
};

const normalizeRoll = (v) => String(v || '').trim().toUpperCase();
const normalizeCode = (v) => String(v || '').trim().toUpperCase();

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const publicCandidate = (c) => ({ rollNumber: c.rollNumber, name: c.name, group: c.group });

// ---------- state ----------

const languageOfStartCode = (lang) => normalizeLanguage(lang);

// Everything the exam screen needs. Questions are revealed only once the candidate has begun.
const attemptState = async (exam, candidate, attempt) => {
  const now = Date.now();
  const deadline = timer.attemptDeadline(exam, attempt);
  const base = {
    serverTime: new Date(now).toISOString(),
    heartbeatIntervalMs: env.exam.heartbeatIntervalMs,
    exam: {
      id: String(exam._id),
      title: exam.title,
      instructions: exam.instructions || '',
      status: exam.status,
      durationMinutes: exam.durationMinutes,
      allowedLanguages: exam.allowedLanguages,
      showResults: exam.showResults,
      startedAt: iso(exam.startedAt),
      paused: exam.status === 'paused',
    },
    candidate: publicCandidate(candidate),
    attempt: {
      status: attempt.status,
      startedAt: iso(attempt.startedAt),
      finishedAt: iso(attempt.finishedAt),
      finishReason: attempt.finishReason || null,
      extraMinutes: attempt.extraMinutes || 0,
      deadline: iso(deadline),
      remainingMs: timer.remainingMs(exam, attempt, now),
      questionCount: attempt.questions.length,
    },
    questions: [],
    drafts: [],
    results: null,
  };

  const counts = await ExamSubmission.aggregate([
    { $match: { attemptId: attempt._id } },
    { $group: { _id: '$problemId', n: { $sum: 1 }, last: { $max: '$createdAt' } } },
  ]);
  const countBy = new Map(counts.map((c) => [String(c._id), c]));
  const bestBy = new Map(attempt.best.map((b) => [String(b.problemId), b]));
  const ordered = [...attempt.questions].sort((a, b) => a.order - b.order);

  const summaryOf = (q) => {
    const c = countBy.get(String(q.problemId));
    const b = bestBy.get(String(q.problemId));
    return {
      problemId: String(q.problemId),
      order: q.order,
      title: q.title,
      difficulty: q.difficulty,
      points: q.points,
      submissions: c?.n || 0,
      lastSubmittedAt: iso(c?.last),
      best: exam.showResults && b ? { score: b.score, passed: b.passed, total: b.total } : null,
    };
  };

  if (attempt.status === 'in_progress') {
    const problems = await Problem.find({ _id: { $in: ordered.map((q) => q.problemId) } })
      .select('title description difficulty tags visibleTestCases startCode')
      .lean();
    const byId = new Map(problems.map((p) => [String(p._id), p]));
    base.questions = ordered.map((q) => {
      const p = byId.get(String(q.problemId)) || {};
      return {
        ...summaryOf(q),
        tags: p.tags ? [].concat(p.tags) : [],
        description: p.description || '',
        visibleTestCases: (p.visibleTestCases || []).map((t) => ({ input: t.input, output: t.output, explanation: t.explanation })),
        startCode: (p.startCode || [])
          .map((s) => ({ language: languageOfStartCode(s.language), code: s.initialCode }))
          .filter((s) => s.language && exam.allowedLanguages.includes(s.language)),
      };
    });
    base.drafts = (attempt.drafts || []).map((d) => ({
      problemId: String(d.problemId),
      language: d.language,
      code: d.code,
      updatedAt: iso(d.updatedAt),
    }));
  } else if (attempt.status === 'finished') {
    base.questions = ordered.map(summaryOf);
  }

  if (exam.showResults && attempt.status !== 'not_started') {
    base.results = { totalScore: attempt.totalScore || 0, maxScore: maxScore(attempt.questions) };
  }
  return base;
};

const reload = async (attemptId) => ExamAttempt.findById(attemptId).lean();

// ---------- login / session ----------

const createAttempt = async (exam, candidate) => {
  const group = exam.groups.find((g) => g.name.toLowerCase() === candidate.group.toLowerCase());
  if (!group) throw examError(409, 'GROUP_NOT_FOUND', 'Your group is not set up for this exam. Ask the invigilator.');

  const problems = await Problem.aggregate([
    { $match: { _id: { $in: group.problemIds } } },
    { $project: { title: 1, difficulty: 1, hiddenCount: { $size: { $ifNull: ['$hiddenTestCases', []] } } } },
  ]);
  const byId = new Map(problems.map((p) => [String(p._id), p]));
  let ids;
  try {
    ids = assignQuestions(group, byId, `${exam._id}:${candidate._id}`);
  } catch (err) {
    throw examError(409, 'POOL_INVALID', `Questions could not be assigned: ${err.message}`);
  }

  const questions = ids.map((id, i) => {
    const p = byId.get(id);
    return { problemId: p._id, order: i + 1, points: pointsFor(exam, id, p.difficulty), difficulty: p.difficulty, title: p.title };
  });

  try {
    return (await ExamAttempt.create({ examId: exam._id, candidateId: candidate._id, questions })).toObject();
  } catch (err) {
    if (err.code === 11000) return ExamAttempt.findOne({ examId: exam._id, candidateId: candidate._id }).lean();
    throw err;
  }
};

const login = handle(async (req, res) => {
  const ip = req.examIp;
  const rollNumber = normalizeRoll(req.body?.rollNumber);
  const accessCode = normalizeCode(req.body?.accessCode);
  if (!rollNumber || rollNumber.length > 40 || !accessCode || accessCode.length > 20) {
    throw examError(400, 'VALIDATION_ERROR', 'Enter your roll number and the exam access code.');
  }

  const wait = await loginLimiter.blockedFor(ip, rollNumber);
  if (wait) {
    res.set('Retry-After', String(wait));
    throw examError(429, 'TOO_MANY_ATTEMPTS', `Too many failed sign-in attempts. Try again in ${wait} seconds.`, { retryAfter: wait });
  }

  const exams = await Exam.find({ status: { $in: ['open', 'running', 'paused'] } }).lean();
  const exam = exams.find((e) => safeEqual(e.accessCode, accessCode));
  const candidate = exam && (await ExamCandidate.findOne({ examId: exam._id, rollNumber }).lean());
  if (!candidate) {
    await loginLimiter.recordFailure(ip, rollNumber);
    throw examError(401, 'INVALID_CREDENTIALS', 'Invalid roll number or access code.');
  }

  let attempt = (await ExamAttempt.findOne({ examId: exam._id, candidateId: candidate._id }).lean()) || (await createAttempt(exam, candidate));

  if (attempt.boundIp && attempt.boundIp !== ip) {
    await events.recordServer(attempt, 'ip_change_rejected', `Sign-in attempt from ${ip}`, ip);
    throw examError(403, 'IP_MISMATCH', 'You are already signed in on another computer. Ask the invigilator to reset your seat.');
  }
  if (!attempt.boundIp) {
    if (env.exam.oneCandidatePerIp) {
      const other = await ExamAttempt.findOne({ examId: exam._id, boundIp: ip, _id: { $ne: attempt._id } })
        .populate('candidateId', 'rollNumber')
        .lean();
      if (other) {
        await events.recordServer(attempt, 'ip_conflict_rejected', `Computer ${ip} is already used by ${other.candidateId?.rollNumber}`, ip);
        throw examError(403, 'IP_IN_USE', 'Another student is already signed in on this computer. Ask the invigilator for help.');
      }
    }
    const bound = await ExamAttempt.findOneAndUpdate(
      { _id: attempt._id, boundIp: null },
      { $set: { boundIp: ip, boundAt: new Date() } },
      { new: true }
    ).lean();
    attempt = bound || (await reload(attempt._id));
    if (attempt.boundIp !== ip) throw examError(403, 'IP_MISMATCH', 'You are already signed in on another computer.');
  }

  const relogin = Boolean(attempt.lastLoginAt);
  const now = new Date();
  await ExamAttempt.updateOne(
    { _id: attempt._id },
    { $set: { lastLoginAt: now, lastIp: ip, ...(attempt.firstLoginAt ? {} : { firstLoginAt: now }) } }
  );
  const fresh = await ExamCandidate.findByIdAndUpdate(candidate._id, { $inc: { sessionVersion: 1 } }, { new: true }).lean();
  if (relogin) await events.recordServer(attempt, 'relogin', '', ip);

  issueCandidateSession(res, { candidate: fresh, attempt });
  publishAttempt(attempt._id);
  res.json({
    candidate: publicCandidate(fresh),
    exam: { id: String(exam._id), title: exam.title, status: exam.status },
    attempt: { status: attempt.status },
  });
});

const me = handle(async (req, res) => {
  const { exam, candidate, attempt } = req.exam;
  res.json({
    candidate: publicCandidate(candidate),
    exam: { id: String(exam._id), title: exam.title, status: exam.status },
    attempt: { status: attempt.status },
  });
});

const logout = handle(async (req, res) => {
  await ExamCandidate.updateOne({ _id: req.exam.candidate._id }, { $inc: { sessionVersion: 1 } });
  clearCandidateSession(res);
  res.json({ message: 'Signed out' });
});

// ---------- attempt ----------

const getState = handle(async (req, res) => {
  const { exam, candidate, attempt } = req.exam;
  res.json(await attemptState(exam, candidate, attempt));
});

const begin = handle(async (req, res) => {
  const { exam, candidate } = req.exam;
  let { attempt } = req.exam;
  if (attempt.status === 'finished') throw examError(409, 'ATTEMPT_FINISHED', BLOCKED.ATTEMPT_FINISHED[1]);
  if (attempt.status === 'not_started') {
    if (exam.status === 'paused') throw examError(423, 'EXAM_PAUSED', BLOCKED.EXAM_PAUSED[1]);
    if (exam.status === 'ended') throw examError(409, 'EXAM_ENDED', BLOCKED.EXAM_ENDED[1]);
    if (exam.status !== 'running') throw examError(409, 'EXAM_NOT_STARTED', BLOCKED.EXAM_NOT_STARTED[1]);
    if (timer.remainingMs(exam, attempt) <= 0) throw examError(409, 'TIME_UP', BLOCKED.TIME_UP[1]);
    await ExamAttempt.updateOne({ _id: attempt._id, status: 'not_started' }, { $set: { status: 'in_progress', startedAt: new Date() } });
    attempt = await reload(attempt._id);
    publishAttempt(attempt._id);
  }
  res.json(await attemptState(exam, candidate, attempt));
});

// Validates { problemId, language, code } against this attempt and exam.
const parseWork = (req, { allowEmpty = false } = {}) => {
  const { exam, attempt } = req.exam;
  const { problemId, code } = req.body || {};
  const language = normalizeLanguage(req.body?.language);
  if (!mongoose.isValidObjectId(problemId)) throw examError(400, 'VALIDATION_ERROR', 'Invalid question id');
  const question = attempt.questions.find((q) => String(q.problemId) === String(problemId));
  if (!question) throw examError(404, 'QUESTION_NOT_FOUND', 'This question is not part of your exam');
  if (!language || !exam.allowedLanguages.includes(language)) {
    throw examError(400, 'LANGUAGE_NOT_ALLOWED', `Allowed languages: ${exam.allowedLanguages.join(', ')}`);
  }
  if (typeof code !== 'string') throw examError(400, 'VALIDATION_ERROR', 'Code is required');
  if (!allowEmpty && !code.trim()) throw examError(400, 'VALIDATION_ERROR', 'Code is empty');
  if (code.length > MAX_CODE_LENGTH) throw examError(413, 'CODE_TOO_LONG', `Code is longer than ${MAX_CODE_LENGTH} characters`);
  return { question, problemId: question.problemId, language, code };
};

const saveDraft = async (attemptId, problemId, language, code) => {
  const now = new Date();
  const updated = await ExamAttempt.updateOne(
    { _id: attemptId, drafts: { $elemMatch: { problemId, language } } },
    { $set: { 'drafts.$.code': code, 'drafts.$.updatedAt': now } }
  );
  if (!updated.matchedCount) {
    await ExamAttempt.updateOne(
      { _id: attemptId, drafts: { $not: { $elemMatch: { problemId, language } } } },
      { $push: { drafts: { problemId, language, code, updatedAt: now } } }
    );
  }
  return now;
};

const draft = handle(async (req, res) => {
  const { exam, attempt } = req.exam;
  assertCanWork(exam, attempt);
  const { problemId, language, code } = parseWork(req, { allowEmpty: true });
  const savedAt = await saveDraft(attempt._id, problemId, language, code);
  res.json({ savedAt: savedAt.toISOString() });
});

// One judge job per attempt at a time.
const inFlight = new Set();
const withJudgeSlot = async (attemptId, fn) => {
  const key = String(attemptId);
  if (inFlight.has(key)) throw examError(429, 'JUDGE_BUSY', 'Your previous run or submission is still being judged.');
  inFlight.add(key);
  try {
    return await fn();
  } finally {
    inFlight.delete(key);
  }
};

const run = handle(async (req, res) => {
  const { exam, attempt } = req.exam;
  assertCanWork(exam, attempt);
  const { problemId, language, code } = parseWork(req);
  const problem = await Problem.findById(problemId).select('visibleTestCases').lean();
  if (!problem?.visibleTestCases?.length) throw examError(422, 'NO_SAMPLE_TESTS', 'This question has no sample tests to run.');
  const result = await withJudgeSlot(attempt._id, () => judging.runVisible({ problem, language, code }));
  res.json(result);
});

const submit = handle(async (req, res) => {
  const { exam, attempt } = req.exam;
  assertCanWork(exam, attempt);
  const { problemId, language, code } = parseWork(req);

  const used = await ExamSubmission.countDocuments({ attemptId: attempt._id, problemId, kind: 'manual' });
  if (used >= env.exam.maxSubmissionsPerQuestion) {
    throw examError(429, 'SUBMISSION_LIMIT', `You have used all ${env.exam.maxSubmissionsPerQuestion} submissions for this question.`);
  }

  const sub = await withJudgeSlot(attempt._id, async () => {
    await saveDraft(attempt._id, problemId, language, code);
    const created = await ExamSubmission.create({
      examId: exam._id,
      attemptId: attempt._id,
      candidateId: attempt.candidateId,
      problemId,
      language,
      code,
      kind: 'manual',
    });
    await ExamAttempt.updateOne({ _id: attempt._id }, { $inc: { submissionCount: 1 } });
    judging.publishSubmission(created);
    return judging.judgeSubmission(created._id);
  });

  const body = {
    submissionId: String(sub._id),
    createdAt: iso(sub.createdAt),
    submissionsUsed: used + 1,
    submissionsAllowed: env.exam.maxSubmissionsPerQuestion,
    judged: true,
  };
  if (exam.showResults) {
    Object.assign(body, { status: sub.status, passed: sub.passed, total: sub.total, score: sub.score, errorMessage: sub.errorMessage });
  }
  res.status(201).json(body);
});

const heartbeat = handle(async (req, res) => {
  const { exam, attempt } = req.exam;
  const { currentProblemId, focused, fullscreen } = req.body || {};
  const current =
    currentProblemId && attempt.questions.some((q) => String(q.problemId) === String(currentProblemId))
      ? currentProblemId
      : null;
  const update = {
    lastHeartbeatAt: new Date(),
    lastIp: req.examIp,
    currentProblemId: current,
    focused: focused !== false,
    fullscreen: fullscreen === true,
  };
  await ExamAttempt.updateOne({ _id: attempt._id }, { $set: update });

  const wasConnected = attempt.lastHeartbeatAt && Date.now() - new Date(attempt.lastHeartbeatAt).getTime() < env.exam.disconnectAfterMs;
  const changed =
    !wasConnected ||
    String(attempt.currentProblemId || '') !== String(current || '') ||
    attempt.focused !== update.focused ||
    attempt.fullscreen !== update.fullscreen;
  if (attempt.status !== 'finished') sweeper.markSeen(attempt._id);
  if (changed) publishAttempt(attempt._id);

  res.json({
    serverTime: new Date().toISOString(),
    examStatus: exam.status,
    paused: exam.status === 'paused',
    attemptStatus: attempt.status,
    deadline: iso(timer.attemptDeadline(exam, attempt)),
    remainingMs: timer.remainingMs(exam, attempt),
    showResults: exam.showResults,
    heartbeatIntervalMs: env.exam.heartbeatIntervalMs,
    judgeQueue: judging.queue.stats(),
  });
});

const postEvents = handle(async (req, res) => {
  const { attempt } = req.exam;
  const list = Array.isArray(req.body?.events) ? req.body.events : null;
  if (!list) throw examError(400, 'VALIDATION_ERROR', 'events must be an array');
  if (list.length > MAX_EVENTS_PER_BATCH) throw examError(400, 'VALIDATION_ERROR', `At most ${MAX_EVENTS_PER_BATCH} events per request`);
  if (attempt.status === 'finished') return res.json({ accepted: 0, ignored: list.length });

  const now = Date.now();
  const valid = list
    .filter((e) => e && CLIENT_EVENT_TYPES.includes(e.type))
    .map((e) => {
      const at = Date.parse(e.at);
      return {
        type: e.type,
        at: Number.isFinite(at) && Math.abs(at - now) < 24 * 60 * 60 * 1000 ? new Date(at) : new Date(now),
        detail: typeof e.detail === 'string' ? e.detail : '',
      };
    });
  await events.record(attempt, valid, { source: 'client', ip: req.examIp });
  res.json({ accepted: valid.length, ignored: list.length - valid.length });
});

const finish = handle(async (req, res) => {
  const { exam, candidate } = req.exam;
  let { attempt } = req.exam;
  if (attempt.status === 'not_started') throw examError(409, 'ATTEMPT_NOT_STARTED', BLOCKED.ATTEMPT_NOT_STARTED[1]);
  if (attempt.status === 'in_progress') {
    await judging.finalizeAttempt(attempt._id, 'student');
    attempt = await reload(attempt._id);
  }
  res.json(await attemptState(exam, candidate, attempt));
});

module.exports = { login, me, logout, getState, begin, draft, run, submit, heartbeat, postEvents, finish, attemptState };
