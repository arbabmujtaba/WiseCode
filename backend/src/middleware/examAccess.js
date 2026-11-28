// Exam mode access control: LAN allow-lists, candidate sessions and IP binding.
const jwt = require('jsonwebtoken');
const Exam = require('../models/Exam');
const ExamCandidate = require('../models/ExamCandidate');
const ExamAttempt = require('../models/ExamAttempt');
const { env } = require('../config/env');
const { parseCidrs, ipAllowed, clientIp } = require('../services/exam/network');
const { examError, sendExamError } = require('../services/exam/errors');
const events = require('../services/exam/events');

const EXAM_COOKIE = 'exam_token';
const TOKEN_AUDIENCE = 'exam-candidate';

// Parsed once at startup: an invalid CIDR stops the server with a clear message.
const studentList = parseCidrs(env.exam.allowedCidrs);
const hostList = env.exam.hostCidrs.length ? parseCidrs(env.exam.hostCidrs) : null;

const studentNetwork = (req, res, next) => {
  req.examIp = clientIp(req, env.exam.trustProxy);
  if (!ipAllowed(studentList, req.examIp)) {
    return sendExamError(
      res,
      examError(403, 'NETWORK_NOT_ALLOWED', 'This exam can only be taken from the exam hall network.')
    );
  }
  next();
};

const hostNetwork = (req, res, next) => {
  req.examIp = clientIp(req, env.exam.trustProxy);
  if (hostList && !ipAllowed(hostList, req.examIp)) {
    return sendExamError(res, examError(403, 'HOST_NETWORK_NOT_ALLOWED', 'The exam dashboard is not available from this computer.'));
  }
  next();
};

const cookieOptions = () => ({
  httpOnly: true,
  // Strict on the LAN; online the frontend may be on another site (Vercel + Render), so follow COOKIE_SAMESITE.
  sameSite: env.isExamMode ? 'strict' : env.cookieSameSite,
  secure: env.cookieSecure,
  path: '/api/exam',
  maxAge: env.exam.sessionHours * 60 * 60 * 1000,
});

const issueCandidateSession = (res, { candidate, attempt }) => {
  const token = jwt.sign(
    { cid: String(candidate._id), aid: String(attempt._id), eid: String(candidate.examId), sv: candidate.sessionVersion },
    env.jwtKey,
    { audience: TOKEN_AUDIENCE, expiresIn: `${env.exam.sessionHours}h` }
  );
  res.cookie(EXAM_COOKIE, token, cookieOptions());
};

const clearCandidateSession = (res) => {
  const { maxAge: _maxAge, ...opts } = cookieOptions();
  res.clearCookie(EXAM_COOKIE, opts);
};

// Throttles repeated ip_change_rejected events from the same attempt (e.g. a copied cookie polling).
const lastIpWarning = new Map();

// Loads req.exam = { exam, candidate, attempt } for a signed-in candidate. Use after studentNetwork.
const requireCandidate = async (req, res, next) => {
  try {
    const token = req.cookies?.[EXAM_COOKIE];
    if (!token) throw examError(401, 'NOT_SIGNED_IN', 'Please sign in to the exam.');

    let payload;
    try {
      payload = jwt.verify(token, env.jwtKey, { audience: TOKEN_AUDIENCE });
    } catch {
      clearCandidateSession(res);
      throw examError(401, 'SESSION_EXPIRED', 'Your exam session has expired. Please sign in again.');
    }

    const [candidate, attempt, exam] = await Promise.all([
      ExamCandidate.findById(payload.cid).lean(),
      ExamAttempt.findById(payload.aid).lean(),
      Exam.findById(payload.eid).lean(),
    ]);
    if (!candidate || !attempt || !exam) {
      clearCandidateSession(res);
      throw examError(401, 'SESSION_EXPIRED', 'Your exam session is no longer valid. Please sign in again.');
    }
    if (candidate.sessionVersion !== payload.sv) {
      clearCandidateSession(res);
      throw examError(401, 'SESSION_REPLACED', 'You signed in somewhere else, or the invigilator reset your session. Please sign in again.');
    }
    if (attempt.boundIp && attempt.boundIp !== req.examIp) {
      const key = String(attempt._id);
      if (Date.now() - (lastIpWarning.get(key) || 0) > 60000) {
        lastIpWarning.set(key, Date.now());
        events.recordServer(attempt, 'ip_change_rejected', `Session used from ${req.examIp}`, req.examIp).catch(() => {});
      }
      throw examError(403, 'IP_MISMATCH', 'This exam session is locked to another computer. Ask the invigilator for help.');
    }

    req.exam = { exam, candidate, attempt };
    next();
  } catch (err) {
    sendExamError(res, err);
  }
};

module.exports = {
  EXAM_COOKIE,
  studentNetwork,
  hostNetwork,
  requireCandidate,
  issueCandidateSession,
  clearCandidateSession,
};
