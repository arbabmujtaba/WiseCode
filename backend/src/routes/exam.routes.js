// /api/exam: LAN exam mode. Only GET /config exists in online mode.
const os = require('os');
const express = require('express');
const { env } = require('../config/env');
const { requireAdmin } = require('../middleware/auth');
const { studentNetwork, hostNetwork, requireCandidate } = require('../middleware/examAccess');
const { parseCidrs, ipAllowed, clientIp } = require('../services/exam/network');
const host = require('../controllers/examHost.controller');
const student = require('../controllers/examStudent.controller');

const router = express.Router();

// URLs students can type. EXAM_PUBLIC_URLS wins (needed inside Docker, where interfaces are container-only).
const lanUrls = () => {
  const configured = (process.env.EXAM_PUBLIC_URLS || '').split(',').map((u) => u.trim()).filter(Boolean);
  if (configured.length) return configured;
  const port = Number(process.env.EXAM_PUBLIC_PORT) || env.port;
  const suffix = port === 80 ? '' : `:${port}`;
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}${suffix}`);
};

router.get('/config', (req, res) => {
  if (!env.isExamMode) {
    // Online: exams are integrated into the normal app at /exam (or disabled with EXAM_ENABLED=false).
    return res.json({
      mode: 'online',
      exams: env.exam.enabled,
      serverTime: new Date().toISOString(),
      ...(env.exam.enabled
        ? {
            lanUrls: (process.env.EXAM_PUBLIC_URLS || '').split(',').map((u) => u.trim()).filter(Boolean),
            heartbeatIntervalMs: env.exam.heartbeatIntervalMs,
            disconnectAfterMs: env.exam.disconnectAfterMs,
            maxCodeLength: 100000,
            maxSubmissionsPerQuestion: env.exam.maxSubmissionsPerQuestion,
            languages: ['c++', 'java', 'javascript'],
          }
        : {}),
    });
  }
  const ip = clientIp(req, env.exam.trustProxy);
  res.json({
    mode: 'exam',
    serverTime: new Date().toISOString(),
    lanUrls: lanUrls(),
    clientIp: ip,
    clientAllowed: ipAllowed(parseCidrs(env.exam.allowedCidrs), ip),
    heartbeatIntervalMs: env.exam.heartbeatIntervalMs,
    disconnectAfterMs: env.exam.disconnectAfterMs,
    maxCodeLength: 100000,
    maxSubmissionsPerQuestion: env.exam.maxSubmissionsPerQuestion,
    languages: ['c++', 'java', 'javascript'],
  });
});

if (env.exam.enabled) {
  // ----- student -----
  router.post('/session/login', studentNetwork, student.login);
  router.get('/session/me', studentNetwork, requireCandidate, student.me);
  router.post('/session/logout', studentNetwork, requireCandidate, student.logout);

  router.get('/attempt', studentNetwork, requireCandidate, student.getState);
  router.post('/attempt/begin', studentNetwork, requireCandidate, student.begin);
  router.put('/attempt/draft', studentNetwork, requireCandidate, student.draft);
  router.post('/attempt/run', studentNetwork, requireCandidate, student.run);
  router.post('/attempt/submit', studentNetwork, requireCandidate, student.submit);
  router.post('/attempt/heartbeat', studentNetwork, requireCandidate, student.heartbeat);
  router.post('/attempt/events', studentNetwork, requireCandidate, student.postEvents);
  router.post('/attempt/finish', studentNetwork, requireCandidate, student.finish);

  // ----- host -----
  const admin = [hostNetwork, requireAdmin];
  router.get('/problems', admin, host.listProblems);

  router.get('/exams', admin, host.listExams);
  router.post('/exams', admin, host.createExam);
  router.get('/exams/:id', admin, host.getExam);
  router.patch('/exams/:id', admin, host.updateExam);
  router.delete('/exams/:id', admin, host.deleteExam);
  router.patch('/exams/:id/settings', admin, host.updateSettings);
  router.post('/exams/:id/access-code', admin, host.regenerateAccessCode);

  router.post('/exams/:id/open', admin, host.openExam);
  router.post('/exams/:id/unpublish', admin, host.unpublishExam);
  router.post('/exams/:id/start', admin, host.startExam);
  router.post('/exams/:id/pause', admin, host.pauseExam);
  router.post('/exams/:id/resume', admin, host.resumeExam);
  router.post('/exams/:id/end', admin, host.endExam);
  router.post('/exams/:id/extend', admin, host.extendExam);

  router.get('/exams/:id/candidates', admin, host.listCandidates);
  router.post('/exams/:id/candidates', admin, host.addCandidate);
  router.post('/exams/:id/candidates/import', admin, host.importCandidates);
  router.delete('/exams/:id/candidates/:candidateId', admin, host.deleteCandidate);
  router.post('/exams/:id/candidates/:candidateId/reset-binding', admin, host.resetBinding);

  router.get('/exams/:id/monitor', admin, host.getMonitor);
  router.get('/exams/:id/events', admin, host.listEvents);
  router.get('/exams/:id/attempts/:attemptId', admin, host.getAttempt);

  router.get('/exams/:id/results.csv', admin, host.resultsCsv);
  router.get('/exams/:id/results.json', admin, host.resultsJson);

  router.post('/exams/:id/plagiarism', admin, host.runPlagiarism);
  router.get('/exams/:id/plagiarism', admin, host.getPlagiarism);
  router.get('/exams/:id/plagiarism/compare', admin, host.comparePlagiarism);
}

module.exports = router;
