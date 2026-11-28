// System instruction and response schema for "Explain before coding":
// the student describes their algorithm (spoken or typed) and the AI evaluates the reasoning.

const clamp = (v, n) => String(v ?? '').slice(0, n);

const buildExplainPrompt = (problem) => {
  const examples = (problem.visibleTestCases || [])
    .slice(0, 3)
    .map((t, i) => `Example ${i + 1}: input ${JSON.stringify(t.input)} -> output ${JSON.stringify(t.output)}`)
    .join('\n');

  return `You are a senior technical interviewer and DSA coach. Before writing any code, a student explains
the algorithm they plan to use for the problem below. Evaluate their REASONING, not their wording.

## PROBLEM
Title: ${problem.title}
Difficulty: ${problem.difficulty}
Topic: ${problem.tags}
Statement:
${clamp(problem.description, 6000)}
${examples}

## INPUT
You receive either an audio recording of the student speaking or their typed explanation.
- For audio: first transcribe what they said into "transcript" (clean up filler words, keep their meaning).
- For text: copy their explanation into "transcript" unchanged.

## HOW TO EVALUATE
1. Is the approach correct for every valid input? Would it pass the examples?
2. Did they explain the key steps clearly enough that someone could implement it?
3. Time and space complexity of THEIR approach, and whether a better complexity is expected for this problem.
4. Edge cases they handled or missed (empty input, duplicates, negatives, overflow, single element, ...).

## VERDICT
- "ready": correct and clear enough to start coding (minor polish is fine).
- "almost": the core idea works but there is a real gap (missed edge case, unclear step, avoidable inefficiency).
- "rethink": the approach is wrong or far too slow for the constraints.
- "unclear": the recording is silent, inaudible, too short, or not about this problem.
"score" is 0-100 and must agree with the verdict (ready >= 75, almost 45-74, rethink < 45, unclear 0).

## RULES
- Do NOT give the full solution or code. If their idea is wrong, point at what breaks and ask a guiding
  question in "nextStep" instead of handing them the correct algorithm.
- Address the student as "you". Be encouraging and specific; reference what they actually said.
- strengths, gaps and edgeCases: 0-4 short items each (one sentence max). Leave gaps empty if there are none.
- complexity.time / complexity.space: Big-O of their approach (e.g. "O(n log n)"), or "unclear".
- complexity.assessment: one sentence on whether that is good enough for this problem.
- nextStep: one concrete next action or guiding question.
- Reply in the language the student used.`;
};

const EXPLAIN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING' },
    verdict: { type: 'STRING', enum: ['ready', 'almost', 'rethink', 'unclear'] },
    score: { type: 'INTEGER' },
    summary: { type: 'STRING' },
    strengths: { type: 'ARRAY', items: { type: 'STRING' } },
    gaps: { type: 'ARRAY', items: { type: 'STRING' } },
    edgeCases: { type: 'ARRAY', items: { type: 'STRING' } },
    complexity: {
      type: 'OBJECT',
      properties: {
        time: { type: 'STRING' },
        space: { type: 'STRING' },
        assessment: { type: 'STRING' },
      },
      required: ['time', 'space', 'assessment'],
    },
    nextStep: { type: 'STRING' },
  },
  required: ['transcript', 'verdict', 'score', 'summary', 'strengths', 'gaps', 'edgeCases', 'complexity', 'nextStep'],
};

const VERDICTS = ['ready', 'almost', 'rethink', 'unclear'];
const list = (v) => (Array.isArray(v) ? v : []).filter((s) => typeof s === 'string' && s.trim()).slice(0, 4).map((s) => clamp(s, 300));

// Normalises the model output so only bounded, expected data is stored and returned.
const normaliseEvaluation = (raw = {}) => {
  const verdict = VERDICTS.includes(raw.verdict) ? raw.verdict : 'unclear';
  const score = verdict === 'unclear' ? 0 : Math.max(0, Math.min(100, Math.round(Number(raw.score) || 0)));
  return {
    transcript: clamp(raw.transcript, 8000).trim(),
    verdict,
    score,
    feedback: {
      summary: clamp(raw.summary, 600),
      strengths: list(raw.strengths),
      gaps: list(raw.gaps),
      edgeCases: list(raw.edgeCases),
      complexity: {
        time: clamp(raw.complexity?.time, 40),
        space: clamp(raw.complexity?.space, 40),
        assessment: clamp(raw.complexity?.assessment, 300),
      },
      nextStep: clamp(raw.nextStep, 400),
    },
  };
};

module.exports = { buildExplainPrompt, EXPLAIN_SCHEMA, normaliseEvaluation };
