// Per-candidate question assignment. Pure functions: no database access.
//
// A group is either
//   { mode: 'fixed',  problemIds: [...] }                      every listed problem, shuffled order
//   { mode: 'random', problemIds: [...], counts: {easy, medium, hard} }  n per difficulty from the pool
// The same seed always produces the same questions in the same order.

const DIFFICULTIES = ['easy', 'medium', 'hard'];

// FNV-1a 32-bit hash of a string.
const hashString = (str) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

// Small deterministic PRNG (mulberry32) returning floats in [0, 1).
const seededRandom = (seed) => {
  let a = typeof seed === 'number' ? seed >>> 0 : hashString(String(seed));
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const shuffle = (items, rand) => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const countsOf = (group) => {
  const c = group.counts || {};
  return { easy: Number(c.easy) || 0, medium: Number(c.medium) || 0, hard: Number(c.hard) || 0 };
};

// Returns a list of human-readable problems with a group's pool (empty list = valid).
// `problemsById` maps id string -> { difficulty, hiddenCount }.
const validateGroup = (group, problemsById) => {
  const errors = [];
  const ids = [...new Set((group.problemIds || []).map(String))];
  if (!ids.length) errors.push(`Group "${group.name}" has no problems`);

  for (const id of ids) {
    const p = problemsById.get(id);
    if (!p) errors.push(`Group "${group.name}": problem ${id} does not exist`);
    else if (!p.hiddenCount) errors.push(`Group "${group.name}": problem "${p.title || id}" has no hidden test cases`);
  }

  if (group.mode === 'random') {
    const counts = countsOf(group);
    const total = counts.easy + counts.medium + counts.hard;
    if (total < 1) errors.push(`Group "${group.name}": choose at least one question (easy/medium/hard counts)`);
    for (const d of DIFFICULTIES) {
      const available = ids.filter((id) => problemsById.get(id)?.difficulty === d).length;
      if (counts[d] > available) {
        errors.push(`Group "${group.name}": needs ${counts[d]} ${d} problem(s) but the pool has ${available}`);
      }
    }
  } else if (group.mode !== 'fixed') {
    errors.push(`Group "${group.name}": mode must be "fixed" or "random"`);
  }
  return errors;
};

// Picks this candidate's problem ids, in display order. Throws if the pool is too small.
const assignQuestions = (group, problemsById, seed) => {
  const errors = validateGroup(group, problemsById);
  if (errors.length) {
    const err = new Error(errors.join('; '));
    err.code = 'POOL_INVALID';
    throw err;
  }
  const rand = seededRandom(seed);
  // Sort first so the result depends only on the seed, not on the order the host added problems.
  const ids = [...new Set(group.problemIds.map(String))].sort();

  let chosen;
  if (group.mode === 'fixed') {
    chosen = ids;
  } else {
    const counts = countsOf(group);
    chosen = DIFFICULTIES.flatMap((d) =>
      shuffle(
        ids.filter((id) => problemsById.get(id).difficulty === d),
        rand
      ).slice(0, counts[d])
    );
  }
  return shuffle(chosen, rand);
};

// Maximum number of questions a candidate in this group gets.
const questionCount = (group) => {
  if (group.mode === 'fixed') return new Set((group.problemIds || []).map(String)).size;
  const c = countsOf(group);
  return c.easy + c.medium + c.hard;
};

module.exports = { DIFFICULTIES, hashString, seededRandom, shuffle, validateGroup, assignQuestions, questionCount };
