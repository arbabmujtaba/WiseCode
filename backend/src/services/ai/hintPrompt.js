// System instruction and response schema for Smart AI Hints: progressive hints for a failing
// Run or Submit that never reveal the complete solution.

const MAX_LEVEL = 3;
const MAX_SNIPPET_LINES = 4;

const clamp = (v, n) => String(v ?? '').slice(0, n);

const LEVELS = {
  1: `LEVEL 1 - NUDGE. Point the student to WHERE to look (a part of the code, a step of the algorithm, or a
kind of input) and ask one guiding question. Do not name the bug. No code.`,
  2: `LEVEL 2 - DIAGNOSIS. Name the specific mistake or wrong assumption and explain WHY it produces the wrong
result for the failing case. You may reference line numbers and variable names. No code.`,
  3: `LEVEL 3 - FIX DIRECTION. Describe concretely what to change to fix this one problem. You may include at most
one tiny pseudocode or code fragment of ${MAX_SNIPPET_LINES} lines or fewer for the faulty part only.`,
};

const buildHintPrompt = ({ problem, level, language, code, failure, plan, previousHints }) => `
You are a patient DSA tutor. A student's code is failing. Give exactly ONE hint at the requested level.

## PROBLEM
Title: ${problem.title}
Difficulty: ${problem.difficulty}
Statement:
${clamp(problem.description, 5000)}

## STUDENT CODE (${language})
${clamp(code, 15000)}

## FAILURE
${failure}
${plan ? `\n## THE STUDENT'S PLANNED APPROACH (explained before coding)\n${clamp(plan, 1500)}\n` : ''}
${previousHints.length ? `## HINTS ALREADY GIVEN (do not repeat them; build on them)\n${previousHints.map((h, i) => `${i + 1}. ${h}`).join('\n')}\n` : ''}
## REQUESTED HINT
${LEVELS[level]}

## RULES
- NEVER write the complete solution or rewrite the whole function, even at level 3.
- Hidden test data must stay hidden: describe the kind of input ("an array containing negatives"), never its exact values.
- If the code does not compile or crashes, focus on that first.
- If the failure is a time limit, focus on complexity.
- "hint": Markdown, 2-5 sentences. "title": 3-7 words. "focusLines": line numbers in the student's code the hint is about (may be empty).
- "encouragement": one short, genuine sentence. Address the student as "you".
`;

const HINT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    hint: { type: 'STRING' },
    category: {
      type: 'STRING',
      enum: ['logic', 'edge-case', 'off-by-one', 'complexity', 'syntax', 'runtime', 'output-format', 'approach'],
    },
    focusLines: { type: 'ARRAY', items: { type: 'INTEGER' } },
    encouragement: { type: 'STRING' },
  },
  required: ['title', 'hint', 'category', 'focusLines', 'encouragement'],
};

const CATEGORIES = HINT_SCHEMA.properties.category.enum;

// Safety net on top of the prompt: drop any code block that is long enough to be a solution.
const limitCode = (markdown) =>
  markdown.replace(/```[^\n]*\n([\s\S]*?)```/g, (block, body) =>
    body.trim().split('\n').length > MAX_SNIPPET_LINES ? '_(code omitted: hints never include full solutions)_' : block
  );

const normaliseHint = (raw = {}, level, codeLines) => ({
  level,
  maxLevel: MAX_LEVEL,
  title: clamp(raw.title, 80) || `Hint ${level}`,
  hint: limitCode(clamp(raw.hint, 2500)),
  category: CATEGORIES.includes(raw.category) ? raw.category : 'logic',
  focusLines: (Array.isArray(raw.focusLines) ? raw.focusLines : [])
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= codeLines)
    .slice(0, 5),
  encouragement: clamp(raw.encouragement, 200),
});

module.exports = { MAX_LEVEL, buildHintPrompt, HINT_SCHEMA, normaliseHint, limitCode };
