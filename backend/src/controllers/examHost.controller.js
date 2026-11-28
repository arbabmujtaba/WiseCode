// Host (admin) side of exam mode. Every route runs after hostNetwork + requireAdmin.
const crypto = require('crypto');
const mongoose = require('mongoose');
const Problem = require('../models/Problem');
const { PROBLEM_TAGS } = require('../models/Problem');
const Exam = require('../models/Exam');
const { EXAM_LANGUAGES } = require('../models/Exam');
const ExamCandidate = require('../models/ExamCandidate');
const ExamAttempt = require('../models/ExamAttempt');
const ExamSubmission = require('../models/ExamSubmission');
const ProctorEvent = require('../models/ProctorEvent');
const { CLIENT_EVENT_TYPES, SERVER_EVENT_TYPES } = require('../models/ProctorEvent');
const ExamPlagiarismReport = require('../models/ExamPlagiarismReport');
const { env } = require('../config/env');
const { normalizeLanguage } = require('../services/judge0');
const { validateGroup } = require('../services/exam/assignment');
const { maxScore } = require('../services/exam/scoring');
const timer = require('../services/exam/timer');
const { toCsv, parseCsv } = require('../services/exam/csv');
const { comparePairs, similarity } = require('../services/exam/plagiarism');
const { examError, handle } = require('../services/exam/errors');
const judging = require('../services/exam/judging');
const sweeper = require('../services/exam/sweeper');
const events = require('../services/exam/events');
const monitor = require('../services/exam/monitor');

const { iso } = monitor;
const ACCESS_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const ACCESS_CODE_LENGTH = 6;
const ACTIVE = ['open', 'running', 'paused'];
const MAX_IMPORT_ROWS = 5000;

// ---------- helpers ----------

const loadExam = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw examError(400, 'VALIDATION_ERROR', 'Invalid exam id');
  const exam = await Exam.findById(id);
  if (!exam) throw examError(404, 'EXAM_NOT_FOUND', 'Exam not found');
  return exam;
};

const requireStatus = (exam, allowed, action) => {
  if (!allowed.includes(exam.status)) {
    throw examError(409, 'INVALID_STATUS', `Cannot ${action} an exam that is ${exam.status} (allowed: ${allowed.join(', ')})`, {
      status: exam.status,
    });
  }
};

const generateAccessCode = async (excludeExamId) => {
  for (let i = 0; i < 20; i++) {
    let code = '';
    for (let j = 0; j < ACCESS_CODE_LENGTH; j++) code += ACCESS_CODE_ALPHABET[crypto.randomInt(ACCESS_CODE_ALPHABET.length)];
    const clash = await Exam.exists({ accessCode: code, status: { $ne: 'ended' }, _id: { $ne: excludeExamId } });
    if (!clash) return code;
  }
  throw examError(500, 'INTERNAL', 'Could not generate a unique access code');
};

const problemSummaries = async (ids) => {
  const unique = [...new Set(ids.map(String))].filter((id) => mongoose.isValidObjectId(id));
  if (!unique.length) return new Map();
  const docs = await Problem.aggregate([
    { $match: { _id: { $in: unique.map((id) => new mongoose.Types.ObjectId(id)) } } },
    {
      $project: {
        title: 1,
        difficulty: 1,
        tags: 1,
        visibleCount: { $size: { $ifNull: ['$visibleTestCases', []] } },
        hiddenCount: { $size: { $ifNull: ['$hiddenTestCases', []] } },
        languages: { $ifNull: ['$startCode.language', []] },
      },
    },
  ]);
  return new Map(
    docs.map((p) => [
      String(p._id),
      {
        id: String(p._id),
        title: p.title,
        difficulty: p.difficulty,
        tags: [].concat(p.tags || []),
        visibleCount: p.visibleCount,
        hiddenCount: p.hiddenCount,
        languages: [...new Set(p.languages.map(normalizeLanguage).filter(Boolean))],
      },
    ])
  );
};

const poolWarnings = (exam, problems) =>
  exam.groups.flatMap((g) => {
    const group = g.toObject ? g.toObject() : g;
    return validateGroup({ ...group, problemIds: group.problemIds.map(String) }, problems);
  });

const serializeExam = async (exam, { withStats = true } = {}) => {
  const doc = exam.toObject ? exam.toObject() : exam;
  const problems = await problemSummaries(doc.groups.flatMap((g) => g.problemIds));
  const out = {
    id: String(doc._id),
    title: doc.title,
    instructions: doc.instructions || '',
    durationMinutes: doc.durationMinutes,
    allowedLanguages: doc.allowedLanguages,
    showResults: doc.showResults,
    pointsByDifficulty: doc.pointsByDifficulty,
    problemPoints: (doc.problemPoints || []).map((p) => ({ problemId: String(p.problemId), points: p.points })),
    groups: doc.groups.map((g) => ({
      name: g.name,
      mode: g.mode,
      problemIds: g.problemIds.map(String),
      counts: g.mode === 'random' ? { easy: g.counts?.easy || 0, medium: g.counts?.medium || 0, hard: g.counts?.hard || 0 } : null,
    })),
    problems: Object.fromEntries(problems),
    accessCode: doc.accessCode,
    status: doc.status,
    clock: monitor.examClock(doc),
    openedAt: iso(doc.openedAt),
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
    warnings: poolWarnings(doc, problems),
  };
  if (withStats) {
    const [candidates, attempts] = await Promise.all([
      ExamCandidate.countDocuments({ examId: doc._id }),
      ExamAttempt.countDocuments({ examId: doc._id }),
    ]);
    out.stats = { candidates, attempts };
  }
  return out;
};

// ---------- input validation ----------

const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

// Validates a create/update body. Returns { values, errors }.
const parseExamInput = (body, { partial }) => {
  const errors = [];
  const values = {};
  const has = (k) => body[k] !== undefined;
  const need = (k) => !partial || has(k);

  if (need('title')) {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 120) errors.push('title: 1-120 characters');
    else values.title = body.title.trim();
  }
  if (has('instructions')) {
    if (typeof body.instructions !== 'string' || body.instructions.length > 5000) errors.push('instructions: up to 5000 characters');
    else values.instructions = body.instructions;
  }
  if (need('durationMinutes')) {
    if (!isInt(body.durationMinutes, 1, 1440)) errors.push('durationMinutes: whole number from 1 to 1440');
    else values.durationMinutes = body.durationMinutes;
  }
  if (has('allowedLanguages')) {
    const langs = Array.isArray(body.allowedLanguages) ? [...new Set(body.allowedLanguages.map(normalizeLanguage))] : [];
    if (!langs.length || langs.some((l) => !EXAM_LANGUAGES.includes(l))) errors.push(`allowedLanguages: one or more of ${EXAM_LANGUAGES.join(', ')}`);
    else values.allowedLanguages = langs;
  }
  if (has('showResults')) {
    if (typeof body.showResults !== 'boolean') errors.push('showResults: boolean');
    else values.showResults = body.showResults;
  }
  if (has('pointsByDifficulty')) {
    const p = body.pointsByDifficulty || {};
    const out = {};
    for (const d of ['easy', 'medium', 'hard']) {
      if (p[d] === undefined) continue;
      if (typeof p[d] !== 'number' || p[d] < 0 || p[d] > 1000) errors.push(`pointsByDifficulty.${d}: number from 0 to 1000`);
      else out[d] = p[d];
    }
    values.pointsByDifficulty = { easy: 10, medium: 20, hard: 30, ...out };
  }
  if (has('problemPoints')) {
    if (!Array.isArray(body.problemPoints) || body.problemPoints.length > 500) errors.push('problemPoints: array (max 500)');
    else {
      const seen = new Set();
      values.problemPoints = [];
      body.problemPoints.forEach((p, i) => {
        if (!p || !mongoose.isValidObjectId(p.problemId)) return errors.push(`problemPoints[${i}].problemId: invalid id`);
        if (typeof p.points !== 'number' || p.points < 0 || p.points > 1000) return errors.push(`problemPoints[${i}].points: 0-1000`);
        if (seen.has(String(p.problemId))) return errors.push(`problemPoints[${i}]: duplicate problem`);
        seen.add(String(p.problemId));
        values.problemPoints.push({ problemId: p.problemId, points: p.points });
      });
    }
  }
  if (has('groups')) {
    if (!Array.isArray(body.groups) || body.groups.length > 50) errors.push('groups: array (max 50)');
    else {
      const names = new Set();
      values.groups = [];
      body.groups.forEach((g, i) => {
        const at = `groups[${i}]`;
        if (!g || typeof g.name !== 'string' || !g.name.trim() || g.name.trim().length > 40) return errors.push(`${at}.name: 1-40 characters`);
        const name = g.name.trim();
        if (names.has(name.toLowerCase())) return errors.push(`${at}.name: duplicate group "${name}"`);
        names.add(name.toLowerCase());
        if (!['fixed', 'random'].includes(g.mode)) return errors.push(`${at}.mode: "fixed" or "random"`);
        if (!Array.isArray(g.problemIds) || g.problemIds.length > 500) return errors.push(`${at}.problemIds: array (max 500)`);
        const bad = g.problemIds.filter((id) => !mongoose.isValidObjectId(id));
        if (bad.length) return errors.push(`${at}.problemIds: invalid id(s) ${bad.slice(0, 3).join(', ')}`);
        const group = { name, mode: g.mode, problemIds: [...new Set(g.problemIds.map(String))] };
        if (g.mode === 'random') {
          const c = g.counts || {};
          const counts = {};
          for (const d of ['easy', 'medium', 'hard']) {
            const n = c[d] === undefined ? 0 : c[d];
            if (!isInt(n, 0, 50)) return errors.push(`${at}.counts.${d}: whole number 0-50`);
            counts[d] = n;
          }
          group.counts = counts;
        }
        values.groups.push(group);
      });
    }
  }
  return { values, errors };
};

const validationFailed = (errors) => examError(400, 'VALIDATION_ERROR', errors.join('; '), { errors });

// ---------- exams ----------

const listExams = handle(async (req, res) => {
  const exams = await Exam.find().sort({ createdAt: -1 }).lean();
  const [candidateCounts, attemptCounts] = await Promise.all([
    ExamCandidate.aggregate([{ $group: { _id: '$examId', n: { $sum: 1 } } }]),
    ExamAttempt.aggregate([{ $group: { _id: '$examId', n: { $sum: 1 } } }]),
  ]);
  const cc = new Map(candidateCounts.map((c) => [String(c._id), c.n]));
  const ac = new Map(attemptCounts.map((c) => [String(c._id), c.n]));
  res.json({
    exams: exams.map((e) => ({
      id: String(e._id),
      title: e.title,
      status: e.status,
      durationMinutes: e.durationMinutes,
      accessCode: e.accessCode,
      groups: e.groups.map((g) => g.name),
      clock: monitor.examClock(e),
      candidates: cc.get(String(e._id)) || 0,
      attempts: ac.get(String(e._id)) || 0,
      createdAt: iso(e.createdAt),
    })),
  });
});

const createExam = handle(async (req, res) => {
  const { values, errors } = parseExamInput(req.body || {}, { partial: false });
  if (errors.length) throw validationFailed(errors);
  const exam = await Exam.create({ ...values, accessCode: await generateAccessCode(), createdBy: req.result._id });
  res.status(201).json(await serializeExam(exam));
});

const getExam = handle(async (req, res) => {
  res.json(await serializeExam(await loadExam(req.params.id)));
});

const updateExam = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['draft'], 'edit');
  const { values, errors } = parseExamInput(req.body || {}, { partial: true });
  if (errors.length) throw validationFailed(errors);
  exam.set(values);
  await exam.save();
  res.json(await serializeExam(exam));
});

const deleteExam = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['draft'], 'delete');
  if (await ExamAttempt.exists({ examId: exam._id })) throw examError(409, 'HAS_ATTEMPTS', 'Students have already signed in to this exam');
  await ExamCandidate.deleteMany({ examId: exam._id });
  await exam.deleteOne();
  res.json({ message: 'Exam deleted' });
});

const updateSettings = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  if (typeof req.body?.showResults !== 'boolean') throw validationFailed(['showResults: boolean']);
  exam.showResults = req.body.showResults;
  await exam.save();
  monitor.publishExam(exam);
  res.json(await serializeExam(exam));
});

const regenerateAccessCode = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['draft', ...ACTIVE], 'change the access code of');
  exam.accessCode = await generateAccessCode(exam._id);
  await exam.save();
  res.json({ accessCode: exam.accessCode });
});

// ---------- lifecycle ----------

const openExam = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['draft'], 'open');
  const problems = await problemSummaries(exam.groups.flatMap((g) => g.problemIds));
  const errors = [];
  if (!exam.groups.length) errors.push('Add at least one group');
  errors.push(...poolWarnings(exam, problems));
  const groupNames = new Set(exam.groups.map((g) => g.name.toLowerCase()));
  const candidates = await ExamCandidate.find({ examId: exam._id }).select('rollNumber group').lean();
  if (!candidates.length) errors.push('Import at least one candidate');
  const orphans = candidates.filter((c) => !groupNames.has(c.group.toLowerCase()));
  if (orphans.length) {
    errors.push(`${orphans.length} candidate(s) are in groups that don't exist: ${[...new Set(orphans.map((c) => c.group))].join(', ')}`);
  }
  if (errors.length) throw examError(422, 'EXAM_NOT_READY', errors.join('; '), { errors });

  exam.set({ status: 'open', openedAt: new Date() });
  await exam.save();
  monitor.publishExam(exam);
  res.json(await serializeExam(exam));
});

const unpublishExam = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['open'], 'move back to draft');
  if (await ExamAttempt.exists({ examId: exam._id })) {
    throw examError(409, 'HAS_ATTEMPTS', 'Students have already signed in; the exam can no longer be edited');
  }
  exam.set({ status: 'draft', openedAt: null });
  await exam.save();
  monitor.publishExam(exam);
  res.json(await serializeExam(exam));
});

const startExam = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['open'], 'start');
  exam.set(timer.startExam(exam));
  await exam.save();
  monitor.publishExam(exam);
  res.json(await serializeExam(exam));
});

const pauseExam = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['running'], 'pause');
  exam.set(timer.pauseExam(exam));
  await exam.save();
  monitor.publishExam(exam);
  res.json(await serializeExam(exam));
});

const resumeExam = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['paused'], 'resume');
  exam.set(timer.resumeExam(exam));
  await exam.save();
  monitor.publishExam(exam);
  res.json(await serializeExam(exam));
});

const endExam = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ACTIVE, 'end');
  await sweeper.endExam(exam._id, 'host');
  res.json(await serializeExam(await loadExam(exam._id)));
});

const extendExam = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['running', 'paused'], 'extend');
  const minutes = req.body?.minutes;
  if (!isInt(minutes, 1, 600)) throw validationFailed(['minutes: whole number from 1 to 600']);
  const { candidateId } = req.body;

  if (!candidateId) {
    exam.set(timer.extendExam(exam, minutes));
    await exam.save();
    // Candidates who ran out of time before the extension get their time back.
    const timedOut = await ExamAttempt.find({ examId: exam._id, status: 'finished', finishReason: 'time_up' }).lean();
    for (const a of timedOut) await reopenIfTimeLeft(exam, a);
    monitor.publishExam(exam);
    monitor.publishRefresh(exam._id, 'extended');
    return res.json(await serializeExam(exam));
  }

  if (!mongoose.isValidObjectId(candidateId)) throw validationFailed(['candidateId: invalid id']);
  const attempt = await ExamAttempt.findOneAndUpdate(
    { examId: exam._id, candidateId },
    { $inc: { extraMinutes: minutes } },
    { new: true }
  ).lean();
  if (!attempt) throw examError(409, 'NOT_LOGGED_IN', 'This candidate has not signed in yet; extend after they sign in');
  if (attempt.status === 'finished' && attempt.finishReason === 'time_up') await reopenIfTimeLeft(exam, attempt);
  monitor.publishAttempt(attempt._id);
  res.json({ candidateId, extraMinutes: attempt.extraMinutes, deadline: iso(timer.attemptDeadline(exam, attempt)) });
});

const reopenIfTimeLeft = async (exam, attempt) => {
  if (timer.remainingMs(exam, attempt) <= 0) return;
  const reopened = await ExamAttempt.findOneAndUpdate(
    { _id: attempt._id, status: 'finished', finishReason: 'time_up' },
    { $set: { status: 'in_progress', finishedAt: null, finishReason: null } },
    { new: true }
  ).lean();
  if (reopened) await events.recordServer(reopened, 'reopened', 'Time extended after time ran out', null);
};

// ---------- problem bank ----------

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const listProblems = handle(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const filter = {};
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    filter.title = { $regex: escapeRegex(req.query.search.trim().slice(0, 100)), $options: 'i' };
  }
  if (['easy', 'medium', 'hard'].includes(req.query.difficulty)) filter.difficulty = req.query.difficulty;
  if (PROBLEM_TAGS.includes(req.query.tag)) filter.tags = req.query.tag;

  const [total, docs] = await Promise.all([
    Problem.countDocuments(filter),
    Problem.find(filter).select('_id').sort({ title: 1 }).skip((page - 1) * limit).limit(limit).lean(),
  ]);
  const summaries = await problemSummaries(docs.map((d) => d._id));
  res.json({ page, limit, total, problems: docs.map((d) => summaries.get(String(d._id))).filter(Boolean) });
});

// ---------- candidates ----------

const HEADER_ALIASES = {
  rollNumber: ['rollnumber', 'roll', 'rollno', 'roll_no', 'roll number', 'roll no', 'id'],
  name: ['name', 'student', 'studentname', 'student name', 'full name', 'fullname'],
  group: ['group', 'batch', 'section', 'lab', 'platform'],
};
const ROLL_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/;

// Normalises and validates one roll-list entry (shared by CSV import and single add).
const checkCandidate = (exam, rollRaw, nameRaw, groupRawIn, groups = new Map(exam.groups.map((g) => [g.name.toLowerCase(), g.name]))) => {
  const rollNumber = String(rollRaw || '').trim().toUpperCase();
  const name = String(nameRaw || '').trim();
  const groupRaw = String(groupRawIn || '').trim();
  const problems = [];
  if (!ROLL_RE.test(rollNumber)) problems.push('roll number must be 1-40 letters, digits or . _ / -');
  if (!name || name.length > 100) problems.push('name must be 1-100 characters');
  const group = groups.get(groupRaw.toLowerCase());
  if (!group) problems.push(`group "${groupRaw}" does not exist in this exam (${exam.groups.map((g) => g.name).join(', ') || 'no groups yet'})`);
  return { rollNumber, name, group, problems };
};

const parseRoster = (csv, exam) => {
  const rows = parseCsv(csv);
  if (!rows.length) return { rows: [], errors: [{ line: 1, message: 'The file is empty' }], dataRows: 0 };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) col[key] = header.findIndex((h) => aliases.includes(h));
  const missing = Object.keys(col).filter((k) => col[k] === -1);
  if (missing.length) {
    return {
      rows: [],
      errors: [{ line: 1, message: `Missing column(s): ${missing.join(', ')}. Expected header: rollNumber,name,group` }],
      dataRows: rows.length - 1,
    };
  }
  if (rows.length - 1 > MAX_IMPORT_ROWS) {
    return { rows: [], errors: [{ line: 1, message: `At most ${MAX_IMPORT_ROWS} rows per import` }], dataRows: rows.length - 1 };
  }

  const groups = new Map(exam.groups.map((g) => [g.name.toLowerCase(), g.name]));
  const seen = new Map();
  const out = [];
  const errors = [];
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const { rollNumber, name, group, problems } = checkCandidate(exam, r[col.rollNumber], r[col.name], r[col.group], groups);
    if (seen.has(rollNumber)) problems.push(`duplicate roll number (also on line ${seen.get(rollNumber)})`);
    seen.set(rollNumber, line);
    if (problems.length) errors.push({ line, rollNumber, message: problems.join('; ') });
    else out.push({ line, rollNumber, name, group });
  });
  return { rows: out, errors, dataRows: rows.length - 1 };
};

const importCandidates = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['draft', ...ACTIVE], 'import candidates into');
  const { csv, mode = 'merge', dryRun = false } = req.body || {};
  if (typeof csv !== 'string' || !csv.trim()) throw validationFailed(['csv: CSV text is required']);
  if (!['merge', 'replace'].includes(mode)) throw validationFailed(['mode: "merge" or "replace"']);

  const hasAttempts = await ExamAttempt.exists({ examId: exam._id });
  if (mode === 'replace' && hasAttempts) {
    throw examError(409, 'HAS_ATTEMPTS', 'Students have already signed in; use mode "merge" instead of "replace"');
  }

  const { rows, errors, dataRows } = parseRoster(csv, exam);
  const existing = await ExamCandidate.find({ examId: exam._id }).lean();
  const byRoll = new Map(existing.map((c) => [c.rollNumber, c]));
  const attempted = new Set((await ExamAttempt.find({ examId: exam._id }).select('candidateId').lean()).map((a) => String(a.candidateId)));

  const plan = rows.map((r) => {
    const prev = mode === 'merge' ? byRoll.get(r.rollNumber) : null;
    if (!prev) return { ...r, action: 'create' };
    if (prev.name === r.name && prev.group === r.group) return { ...r, action: 'unchanged' };
    if (prev.group !== r.group && attempted.has(String(prev._id))) {
      errors.push({ line: r.line, rollNumber: r.rollNumber, message: 'already signed in; their group can no longer change' });
      return { ...r, action: 'error' };
    }
    return { ...r, action: 'update', id: prev._id };
  });

  const summary = {
    total: dataRows,
    create: plan.filter((p) => p.action === 'create').length,
    update: plan.filter((p) => p.action === 'update').length,
    unchanged: plan.filter((p) => p.action === 'unchanged').length,
    errors: errors.length,
    removed: mode === 'replace' ? existing.length : 0,
  };
  errors.sort((a, b) => a.line - b.line);
  const preview = plan.filter((p) => p.action !== 'error').map(({ line, rollNumber, name, group, action }) => ({ line, rollNumber, name, group, action }));

  if (dryRun) return res.json({ dryRun: true, mode, summary, rows: preview, errors });
  if (errors.length) throw examError(422, 'IMPORT_INVALID', `${errors.length} row(s) have problems; nothing was imported`, { summary, errors });

  if (mode === 'replace') await ExamCandidate.deleteMany({ examId: exam._id });
  const ops = plan
    .filter((p) => p.action === 'create' || p.action === 'update')
    .map((p) =>
      p.action === 'create'
        ? { insertOne: { document: { examId: exam._id, rollNumber: p.rollNumber, name: p.name, group: p.group } } }
        : { updateOne: { filter: { _id: p.id }, update: { $set: { name: p.name, group: p.group } } } }
    );
  if (ops.length) await ExamCandidate.bulkWrite(ops, { ordered: false });
  monitor.publishRefresh(exam._id, 'candidates');
  res.json({ dryRun: false, mode, summary, rows: preview, errors: [] });
});

const addCandidate = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  requireStatus(exam, ['draft', ...ACTIVE], 'add candidates to');
  const body = req.body || {};
  const { rollNumber, name, group, problems } = checkCandidate(exam, body.rollNumber, body.name, body.group);
  if (problems.length) throw validationFailed(problems);
  if (await ExamCandidate.exists({ examId: exam._id, rollNumber })) {
    throw examError(409, 'DUPLICATE_ROLL', `Roll number ${rollNumber} is already in this exam`);
  }
  let candidate;
  try {
    candidate = await ExamCandidate.create({ examId: exam._id, rollNumber, name, group });
  } catch (err) {
    if (err?.code === 11000) throw examError(409, 'DUPLICATE_ROLL', `Roll number ${rollNumber} is already in this exam`);
    throw err;
  }
  monitor.publishRefresh(exam._id, 'candidates');
  res.status(201).json({ id: String(candidate._id), rollNumber, name, group });
});

const listCandidates = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const filter = { examId: exam._id };
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    const rx = { $regex: escapeRegex(req.query.search.trim().slice(0, 100)), $options: 'i' };
    filter.$or = [{ rollNumber: rx }, { name: rx }, { group: rx }];
  }
  const candidates = await ExamCandidate.find(filter).sort({ rollNumber: 1 }).lean();
  const attempts = await ExamAttempt.find({ examId: exam._id, candidateId: { $in: candidates.map((c) => c._id) } })
    .select('candidateId status boundIp boundAt firstLoginAt lastLoginAt')
    .lean();
  const byCandidate = new Map(attempts.map((a) => [String(a.candidateId), a]));
  res.json({
    candidates: candidates.map((c) => {
      const a = byCandidate.get(String(c._id));
      return {
        id: String(c._id),
        rollNumber: c.rollNumber,
        name: c.name,
        group: c.group,
        attemptId: a ? String(a._id) : null,
        status: a ? a.status : 'not_logged_in',
        boundIp: a?.boundIp || null,
        boundAt: iso(a?.boundAt),
        firstLoginAt: iso(a?.firstLoginAt),
        lastLoginAt: iso(a?.lastLoginAt),
      };
    }),
  });
});

const loadCandidate = async (exam, candidateId) => {
  if (!mongoose.isValidObjectId(candidateId)) throw examError(400, 'VALIDATION_ERROR', 'Invalid candidate id');
  const candidate = await ExamCandidate.findOne({ _id: candidateId, examId: exam._id });
  if (!candidate) throw examError(404, 'CANDIDATE_NOT_FOUND', 'Candidate not found');
  return candidate;
};

const deleteCandidate = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const candidate = await loadCandidate(exam, req.params.candidateId);
  if (await ExamAttempt.exists({ candidateId: candidate._id })) {
    throw examError(409, 'HAS_ATTEMPTS', 'This candidate has already signed in and cannot be removed');
  }
  await candidate.deleteOne();
  monitor.publishRefresh(exam._id, 'candidates');
  res.json({ message: 'Candidate removed' });
});

const resetBinding = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const candidate = await loadCandidate(exam, req.params.candidateId);
  const attempt = await ExamAttempt.findOneAndUpdate(
    { candidateId: candidate._id },
    { $set: { boundIp: null, boundAt: null } },
    { new: false }
  ).lean();
  // Signs the candidate out everywhere; they sign in again from the new computer.
  await ExamCandidate.updateOne({ _id: candidate._id }, { $inc: { sessionVersion: 1 } });
  if (attempt) {
    await events.recordServer(attempt, 'binding_reset', `Previous computer: ${attempt.boundIp || 'none'}`, null);
    monitor.publishAttempt(attempt._id);
  }
  res.json({ candidateId: String(candidate._id), boundIp: null, previousIp: attempt?.boundIp || null });
});

// ---------- monitoring ----------

const getMonitor = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  res.json(await monitor.snapshot(exam.toObject(), judging.queue.stats()));
});

const listEvents = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));
  const filter = { examId: exam._id };
  if (req.query.before && !Number.isNaN(Date.parse(req.query.before))) filter.receivedAt = { $lt: new Date(req.query.before) };
  if (mongoose.isValidObjectId(req.query.candidateId)) filter.candidateId = req.query.candidateId;
  const list = await ProctorEvent.find(filter).sort({ receivedAt: -1 }).limit(limit).lean();
  const candidates = await ExamCandidate.find({ _id: { $in: [...new Set(list.map((e) => String(e.candidateId)))] } })
    .select('rollNumber name')
    .lean();
  const byId = new Map(candidates.map((c) => [String(c._id), c]));
  res.json({ events: list.map((e) => events.serialize(e, byId.get(String(e.candidateId)))) });
});

const submissionDetail = (s) => ({
  id: String(s._id),
  problemId: String(s.problemId),
  language: s.language,
  code: s.code,
  kind: s.kind,
  status: s.status,
  passed: s.passed,
  total: s.total,
  score: s.score,
  errorMessage: s.errorMessage || '',
  runnerError: s.runnerError || '',
  results: (s.results || []).map((r) => ({ statusId: r.statusId, status: r.status, time: r.time, memory: r.memory })),
  createdAt: iso(s.createdAt),
  judgedAt: iso(s.judgedAt),
});

const getAttempt = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  if (!mongoose.isValidObjectId(req.params.attemptId)) throw examError(400, 'VALIDATION_ERROR', 'Invalid attempt id');
  const attempt = await ExamAttempt.findOne({ _id: req.params.attemptId, examId: exam._id }).lean();
  if (!attempt) throw examError(404, 'ATTEMPT_NOT_FOUND', 'Attempt not found');
  const [candidate, submissions, eventList] = await Promise.all([
    ExamCandidate.findById(attempt.candidateId).lean(),
    ExamSubmission.find({ attemptId: attempt._id }).sort({ createdAt: 1 }).lean(),
    ProctorEvent.find({ attemptId: attempt._id }).sort({ receivedAt: 1 }).lean(),
  ]);
  const bestBy = new Map(attempt.best.map((b) => [String(b.problemId), b]));
  res.json({
    row: monitor.buildRow(candidate, attempt, exam),
    questions: [...attempt.questions]
      .sort((a, b) => a.order - b.order)
      .map((q) => {
        const b = bestBy.get(String(q.problemId));
        return {
          problemId: String(q.problemId),
          order: q.order,
          title: q.title,
          difficulty: q.difficulty,
          points: q.points,
          best: b ? { score: b.score, passed: b.passed, total: b.total, submissionId: String(b.submissionId) } : null,
        };
      }),
    drafts: attempt.drafts.map((d) => ({ problemId: String(d.problemId), language: d.language, code: d.code, updatedAt: iso(d.updatedAt) })),
    submissions: submissions.map(submissionDetail),
    events: eventList.map((e) => events.serialize(e, candidate)),
  });
});

// ---------- results ----------

// Final code per question: the best submission, else the latest draft.
const collectResults = async (exam) => {
  const [candidates, attempts, submissions] = await Promise.all([
    ExamCandidate.find({ examId: exam._id }).sort({ rollNumber: 1 }).lean(),
    ExamAttempt.find({ examId: exam._id }).lean(),
    ExamSubmission.find({ examId: exam._id }).select('_id attemptId problemId language code createdAt').lean(),
  ]);
  const subById = new Map(submissions.map((s) => [String(s._id), s]));
  const attemptBy = new Map(attempts.map((a) => [String(a.candidateId), a]));

  const questionIndex = new Map();
  for (const a of attempts) {
    for (const q of a.questions) {
      if (!questionIndex.has(String(q.problemId))) {
        questionIndex.set(String(q.problemId), { problemId: String(q.problemId), title: q.title, difficulty: q.difficulty, points: q.points });
      }
    }
  }
  const questions = [...questionIndex.values()].sort((a, b) => a.title.localeCompare(b.title));

  const rows = candidates.map((c) => {
    const a = attemptBy.get(String(c._id));
    const drafts = a ? judging.latestDrafts(a) : new Map();
    const bestBy = new Map((a?.best || []).map((b) => [String(b.problemId), b]));
    return {
      candidateId: String(c._id),
      attemptId: a ? String(a._id) : null,
      rollNumber: c.rollNumber,
      name: c.name,
      group: c.group,
      ip: a?.boundIp || null,
      status: a ? a.status : 'not_logged_in',
      startedAt: iso(a?.startedAt),
      finishedAt: iso(a?.finishedAt),
      finishReason: a?.finishReason || null,
      extraMinutes: a?.extraMinutes || 0,
      totalScore: a?.totalScore || 0,
      maxScore: a ? maxScore(a.questions) : 0,
      submissionCount: a?.submissionCount || 0,
      judgingPending: a?.judgingPending || 0,
      eventTotal: a?.eventTotal || 0,
      eventCounts: monitor.countsObject(a?.eventCounts),
      questions: (a?.questions || [])
        .sort((x, y) => x.order - y.order)
        .map((q) => {
          const b = bestBy.get(String(q.problemId));
          const sub = b && subById.get(String(b.submissionId));
          const d = drafts.get(String(q.problemId));
          const final = sub ? { source: 'submission', language: sub.language, code: sub.code } : d ? { source: 'draft', language: d.language, code: d.code } : null;
          return {
            problemId: String(q.problemId),
            order: q.order,
            title: q.title,
            points: q.points,
            score: b?.score || 0,
            passed: b?.passed || 0,
            total: b?.total || 0,
            submissionId: b ? String(b.submissionId) : null,
            finalSource: final?.source || null,
            language: final?.language || null,
            finalCode: final?.code || null,
          };
        }),
    };
  });
  return { questions, rows };
};

const resultsJson = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const { questions, rows } = await collectResults(exam);
  res.set('Content-Disposition', `attachment; filename="exam-${exam._id}-results.json"`);
  res.json({
    exam: { id: String(exam._id), title: exam.title, status: exam.status, clock: monitor.examClock(exam), groups: exam.groups.map((g) => g.name) },
    generatedAt: new Date().toISOString(),
    judgingPending: rows.reduce((n, r) => n + r.judgingPending, 0),
    questions,
    candidates: rows,
  });
});

const EVENT_COLUMNS = [...CLIENT_EVENT_TYPES, ...SERVER_EVENT_TYPES];

const resultsCsv = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const { questions, rows } = await collectResults(exam);
  const header = [
    'rollNumber', 'name', 'group', 'ip', 'status', 'finishReason', 'startedAt', 'finishedAt', 'extraMinutes',
    ...questions.map((q) => `${q.title} [${q.points}]`),
    'totalScore', 'maxScore', 'submissions', 'eventTotal',
    ...EVENT_COLUMNS,
  ];
  const lines = rows.map((r) => {
    const byProblem = new Map(r.questions.map((q) => [q.problemId, q]));
    return [
      r.rollNumber, r.name, r.group, r.ip, r.status, r.finishReason, r.startedAt, r.finishedAt, r.extraMinutes,
      ...questions.map((q) => (byProblem.has(q.problemId) ? byProblem.get(q.problemId).score : '')),
      r.totalScore, r.maxScore, r.submissionCount, r.eventTotal,
      ...EVENT_COLUMNS.map((t) => r.eventCounts[t] || 0),
    ];
  });
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="exam-${exam._id}-results.csv"`);
  res.send(`\uFEFF${toCsv([header, ...lines])}`);
});

// ---------- plagiarism ----------

const serializeReport = async (report) => {
  const attemptIds = [...new Set(report.pairs.flatMap((p) => [String(p.attemptA), String(p.attemptB)]))];
  const attempts = await ExamAttempt.find({ _id: { $in: attemptIds } }).select('candidateId').lean();
  const candidates = await ExamCandidate.find({ _id: { $in: attempts.map((a) => a.candidateId) } }).lean();
  const candidateBy = new Map(candidates.map((c) => [String(c._id), c]));
  const who = new Map(
    attempts.map((a) => {
      const c = candidateBy.get(String(a.candidateId));
      return [String(a._id), { attemptId: String(a._id), candidateId: String(a.candidateId), rollNumber: c?.rollNumber, name: c?.name, group: c?.group }];
    })
  );
  const titles = new Map(report.questions.map((q) => [String(q.problemId), q.title]));
  return {
    id: String(report._id),
    createdAt: iso(report.createdAt),
    threshold: report.threshold,
    questions: report.questions.map((q) => ({ problemId: String(q.problemId), title: q.title, compared: q.compared, skipped: q.skipped })),
    pairs: report.pairs.map((p) => ({
      problemId: String(p.problemId),
      title: titles.get(String(p.problemId)),
      similarity: p.similarity,
      a: who.get(String(p.attemptA)),
      b: who.get(String(p.attemptB)),
    })),
  };
};

const runPlagiarism = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  let threshold = env.exam.plagiarismThreshold;
  if (req.body?.threshold !== undefined) {
    if (typeof req.body.threshold !== 'number' || req.body.threshold <= 0 || req.body.threshold > 1) {
      throw validationFailed(['threshold: number greater than 0 and at most 1']);
    }
    threshold = req.body.threshold;
  }

  const { questions, rows } = await collectResults(exam);
  const problems = await Problem.find({ _id: { $in: questions.map((q) => q.problemId) } }).select('startCode').lean();
  const startCodeBy = new Map(
    problems.map((p) => [String(p._id), Object.fromEntries((p.startCode || []).map((s) => [normalizeLanguage(s.language), s.initialCode]))])
  );

  const reportQuestions = [];
  const pairs = [];
  for (const q of questions) {
    const entries = rows
      .map((r) => ({ r, q: r.questions.find((x) => x.problemId === q.problemId) }))
      .filter(({ q: x }) => x?.finalCode)
      .map(({ r, q: x }) => ({ id: r.attemptId, code: x.finalCode, language: x.language }));
    const result = comparePairs(entries, { threshold, baselines: startCodeBy.get(q.problemId) || {} });
    reportQuestions.push({ problemId: q.problemId, title: q.title, compared: result.compared, skipped: result.skipped });
    for (const p of result.pairs) pairs.push({ problemId: q.problemId, attemptA: p.a, attemptB: p.b, similarity: p.similarity });
  }
  pairs.sort((a, b) => b.similarity - a.similarity);

  const report = await ExamPlagiarismReport.create({ examId: exam._id, threshold, createdBy: req.result._id, questions: reportQuestions, pairs });
  res.status(201).json(await serializeReport(report));
});

const getPlagiarism = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const report = await ExamPlagiarismReport.findOne({ examId: exam._id }).sort({ createdAt: -1 }).lean();
  if (!report) throw examError(404, 'REPORT_NOT_FOUND', 'No plagiarism report yet. Run one first.');
  res.json(await serializeReport(report));
});

const comparePlagiarism = handle(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const { problemId, a, b } = req.query;
  if (![problemId, a, b].every((id) => mongoose.isValidObjectId(id))) throw validationFailed(['problemId, a and b must be valid ids']);
  const { rows } = await collectResults(exam);
  const side = (attemptId) => {
    const r = rows.find((x) => x.attemptId === String(attemptId));
    if (!r) throw examError(404, 'ATTEMPT_NOT_FOUND', 'Attempt not found');
    const q = r.questions.find((x) => x.problemId === String(problemId));
    return {
      attemptId: r.attemptId,
      candidateId: r.candidateId,
      rollNumber: r.rollNumber,
      name: r.name,
      group: r.group,
      language: q?.language || null,
      source: q?.finalSource || null,
      code: q?.finalCode || '',
    };
  };
  const left = side(a);
  const right = side(b);
  const problem = await Problem.findById(problemId).select('title startCode').lean();
  const baseline = (problem?.startCode || []).find((s) => normalizeLanguage(s.language) === left.language)?.initialCode;
  res.json({
    problem: { id: String(problemId), title: problem?.title || null },
    similarity: Math.round(similarity(left.code, right.code, { baseline }) * 1000) / 1000,
    a: left,
    b: right,
  });
});

module.exports = {
  listExams,
  createExam,
  getExam,
  updateExam,
  deleteExam,
  updateSettings,
  regenerateAccessCode,
  openExam,
  unpublishExam,
  startExam,
  pauseExam,
  resumeExam,
  endExam,
  extendExam,
  listProblems,
  importCandidates,
  addCandidate,
  listCandidates,
  deleteCandidate,
  resetBinding,
  getMonitor,
  listEvents,
  getAttempt,
  resultsJson,
  resultsCsv,
  runPlagiarism,
  getPlagiarism,
  comparePlagiarism,
  parseRoster,
  parseExamInput,
};
