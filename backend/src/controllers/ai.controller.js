const mongoose = require('mongoose');
const Problem = require('../models/Problem');
const Submission = require('../models/Submission');
const Explanation = require('../models/Explanation');
const { env } = require('../config/env');
const { generate, generateJson, sanitizeMessages, describeGeminiError } = require('../services/ai/gemini');
const { buildChatPrompt } = require('../services/ai/chatPrompt');
const { buildExplainPrompt, EXPLAIN_SCHEMA, normaliseEvaluation } = require('../services/ai/explainPrompt');
const { MAX_LEVEL, buildHintPrompt, HINT_SCHEMA, normaliseHint } = require('../services/ai/hintPrompt');
const { sanitizeContext } = require('../services/ai/voicePrompt');
const { normalizeLanguage } = require('../services/judge0');
const { safeEvaluate } = require('../services/achievements');

const MIN_AUDIO_SEC = 2;
const MAX_AUDIO_SEC = 180;
const MIN_TEXT_CHARS = 20;
const MAX_TEXT_CHARS = 4000;

const clamp = (v, n) => String(v ?? '').slice(0, n);

const notConfigured = (res) =>
  res.status(503).json({ message: 'AI tutor is not configured on the server (GEMINI_KEY missing).' });

const sendAiError = (res, label, err) => {
  console.error(`${label} error:`, String(err?.message || '').slice(0, 300));
  const [status, message] = describeGeminiError(err);
  res.status(status).json({ message });
};

// POST /ai/chat — problem-aware text tutor.
const chat = async (req, res) => {
  try {
    if (!env.gemini.key) return notConfigured(res);

    const { problemId, code, language } = req.body || {};
    if (!mongoose.isValidObjectId(problemId)) return res.status(400).json({ message: 'Invalid problem id' });

    // Problem context always comes from the database, never from the client.
    const problem = await Problem.findById(problemId).select('title description visibleTestCases startCode').lean();
    if (!problem) return res.status(404).json({ message: 'Problem not found' });

    const messages = sanitizeMessages(req.body?.messages);
    if (!messages.length || messages[messages.length - 1].role !== 'user') {
      return res.status(400).json({ message: 'Send a question to the tutor' });
    }

    const systemInstruction = buildChatPrompt({
      title: problem.title,
      description: problem.description,
      testCases: problem.visibleTestCases.map(({ input, output, explanation }) => ({ input, output, explanation })),
      startCode: problem.startCode.map(({ language: l, initialCode }) => ({ language: l, initialCode })),
      userCode: typeof code === 'string' ? code.slice(0, 20000) : '',
      language,
    });

    const text = await generate(messages, systemInstruction);
    res.status(200).json({ message: text || 'No response from the tutor. Try rephrasing.' });
  } catch (err) {
    sendAiError(res, 'AI chat', err);
  }
};

// ---------- Explain before coding ----------

// Reads the RIFF/WAVE header of a PCM recording. Returns null if it is not a usable WAV file.
const parseWav = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let offset = 12;
  let byteRate = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'fmt ' && offset + 20 <= buf.length) byteRate = buf.readUInt32LE(offset + 16);
    if (id === 'data') {
      const dataBytes = Math.min(size, buf.length - offset - 8);
      return byteRate ? { durationSec: dataBytes / byteRate } : null;
    }
    offset += 8 + size + (size % 2);
  }
  return null;
};

const publicExplanation = (e) => ({
  _id: e._id,
  problemId: e.problemId,
  mode: e.mode,
  durationSec: e.durationSec,
  transcript: e.transcript,
  verdict: e.verdict,
  score: e.score,
  feedback: e.feedback,
  createdAt: e.createdAt,
});

// POST /ai/explain
//   JSON { problemId, text }                       typed explanation
//   audio/wav body, ?problemId=<id>                spoken explanation (16 kHz mono PCM recorded in the browser)
const explain = async (req, res) => {
  try {
    if (!env.gemini.key) return notConfigured(res);

    const isAudio = Buffer.isBuffer(req.body);
    const problemId = isAudio ? req.query.problemId : req.body?.problemId;
    if (!mongoose.isValidObjectId(problemId)) return res.status(400).json({ message: 'Invalid problem id' });

    const problem = await Problem.findById(problemId).select('title description difficulty tags visibleTestCases').lean();
    if (!problem) return res.status(404).json({ message: 'Problem not found' });

    let parts;
    let text = '';
    let durationSec = 0;
    if (isAudio) {
      const wav = parseWav(req.body);
      if (!wav) return res.status(400).json({ message: 'The recording could not be read. Please try again.' });
      durationSec = Math.round(wav.durationSec);
      if (wav.durationSec < MIN_AUDIO_SEC) return res.status(400).json({ message: 'That recording is too short. Talk through your approach for a bit longer.' });
      if (wav.durationSec > MAX_AUDIO_SEC + 5) return res.status(413).json({ message: `Recordings can be at most ${MAX_AUDIO_SEC / 60} minutes.` });
      parts = [
        { inlineData: { mimeType: 'audio/wav', data: req.body.toString('base64') } },
        { text: 'This recording is my explanation of how I plan to solve the problem. Transcribe and evaluate it.' },
      ];
    } else {
      text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (text.length < MIN_TEXT_CHARS) return res.status(400).json({ message: 'Describe your approach in at least a sentence or two.' });
      if (text.length > MAX_TEXT_CHARS) return res.status(400).json({ message: `Keep your explanation under ${MAX_TEXT_CHARS} characters.` });
      parts = [{ text: `My planned approach:\n${text}` }];
    }

    const raw = await generateJson([{ role: 'user', parts }], buildExplainPrompt(problem), EXPLAIN_SCHEMA);
    const evaluation = normaliseEvaluation(raw);
    if (!isAudio) evaluation.transcript = text; // keep the student's own words

    // Inaudible or off-topic attempts are returned but not stored (and earn nothing).
    if (evaluation.verdict === 'unclear') {
      return res.status(200).json({
        explanation: { ...evaluation, mode: isAudio ? 'voice' : 'text', durationSec, problemId, createdAt: new Date() },
        saved: false,
        progress: null,
      });
    }

    const doc = await Explanation.create({
      userId: req.result._id,
      problemId,
      mode: isAudio ? 'voice' : 'text',
      durationSec,
      ...evaluation,
    });
    const progress = await safeEvaluate(req.result, { timezone: req.get('x-timezone') });
    res.status(201).json({ explanation: publicExplanation(doc), saved: true, progress });
  } catch (err) {
    sendAiError(res, 'AI explain', err);
  }
};

// GET /ai/explanations/:problemId — the user's recent explanations for a problem.
const listExplanations = async (req, res) => {
  try {
    const { problemId } = req.params;
    if (!mongoose.isValidObjectId(problemId)) return res.status(400).json({ message: 'Invalid problem id' });
    const items = await Explanation.find({ userId: req.result._id, problemId }).sort({ createdAt: -1 }).limit(10).lean();
    res.status(200).json(items.map(publicExplanation));
  } catch (err) {
    console.error('List explanations error:', err.message);
    res.status(500).json({ message: 'Internal Server Error' });
  }
};

// ---------- Smart hints ----------

const SUBMIT_LABELS = { wrong: 'Wrong Answer', error: 'Error (compile error, runtime error or time limit)' };

const describeRunFailure = (r) => {
  const failing = r.cases.filter((c) => !c.passed).slice(0, 2);
  return [
    `Ran against the visible examples: ${r.verdict}. Passed ${r.passed}/${r.total}.`,
    r.error && `Error output:\n${r.error}`,
    ...failing.map(
      (c, i) => `Failing example ${i + 1}: input ${JSON.stringify(c.input)}; expected ${JSON.stringify(c.expected)}; got ${JSON.stringify(c.output)}`
    ),
  ]
    .filter(Boolean)
    .join('\n');
};

// POST /ai/hint
//   { problemId, level, previousHints[], submissionId }               after a failed Submit
//   { problemId, level, previousHints[], code, language, run }        after a failed Run (run = result summary)
const hint = async (req, res) => {
  try {
    if (!env.gemini.key) return notConfigured(res);

    const { problemId, submissionId } = req.body || {};
    if (!mongoose.isValidObjectId(problemId)) return res.status(400).json({ message: 'Invalid problem id' });
    const level = Math.min(MAX_LEVEL, Math.max(1, parseInt(req.body?.level, 10) || 1));
    const previousHints = (Array.isArray(req.body?.previousHints) ? req.body.previousHints : [])
      .filter((h) => typeof h === 'string')
      .slice(0, MAX_LEVEL - 1)
      .map((h) => clamp(h, 1200));

    const problem = await Problem.findById(problemId)
      .select(`title description difficulty${submissionId ? ' hiddenTestCases' : ''}`)
      .lean();
    if (!problem) return res.status(404).json({ message: 'Problem not found' });

    let code;
    let language;
    let failure;
    if (submissionId) {
      if (!mongoose.isValidObjectId(submissionId)) return res.status(400).json({ message: 'Invalid submission id' });
      const sub = await Submission.findOne({ _id: submissionId, userId: req.result._id, problemId }).lean();
      if (!sub) return res.status(404).json({ message: 'Submission not found' });
      if (sub.status === 'accepted') return res.status(400).json({ message: 'This submission was accepted. No hint needed!' });
      if (sub.status === 'pending') return res.status(409).json({ message: 'This submission is still being judged.' });
      code = sub.code;
      language = sub.language;
      const hidden = problem.hiddenTestCases?.[sub.failedTestIndex];
      failure = [
        `Submitted against hidden tests: ${SUBMIT_LABELS[sub.status] || sub.status}. Passed ${sub.testCasesPassed}/${sub.testCasesTotal}.`,
        sub.errorMessage && `Judge message:\n${clamp(sub.errorMessage, 1500)}`,
        hidden &&
          `First failing HIDDEN test (never reveal these values):\ninput: ${clamp(hidden.input, 1500)}\nexpected output: ${clamp(hidden.output, 500)}`,
      ]
        .filter(Boolean)
        .join('\n');
    } else {
      code = typeof req.body?.code === 'string' ? req.body.code : '';
      language = normalizeLanguage(req.body?.language);
      if (!code.trim()) return res.status(400).json({ message: 'Code is required' });
      if (!language) return res.status(400).json({ message: 'Unsupported language' });
      const run = sanitizeContext({ lastRun: req.body?.run }).lastRun;
      if (!run) return res.status(400).json({ message: 'Run your code first so the hint can look at the result.' });
      if (!run.error && run.total > 0 && run.passed === run.total) {
        return res.status(400).json({ message: 'All examples passed. Try submitting!' });
      }
      failure = describeRunFailure(run);
    }

    const latestPlan = await Explanation.findOne({ userId: req.result._id, problemId }).sort({ createdAt: -1 }).select('transcript').lean();
    const lines = String(code).slice(0, 15000).split('\n');
    const numbered = lines.map((l, i) => `${String(i + 1).padStart(3)}| ${l}`).join('\n');

    const raw = await generateJson(
      [{ role: 'user', parts: [{ text: `Give me hint level ${level}.` }] }],
      buildHintPrompt({ problem, level, language, code: numbered, failure, plan: latestPlan?.transcript, previousHints }),
      HINT_SCHEMA
    );
    res.status(200).json({ hint: normaliseHint(raw, level, lines.length) });
  } catch (err) {
    sendAiError(res, 'AI hint', err);
  }
};

module.exports = { chat, explain, listExplanations, hint, parseWav };
