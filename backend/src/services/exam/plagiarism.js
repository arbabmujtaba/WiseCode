// Code similarity for exam submissions (C++, Java, JavaScript).
//
// 1. Tokenise and normalise: drop comments, whitespace and preprocessor lines; identifiers -> "V",
//    string/char literals -> "S", numbers -> "N"; keywords and operators are kept.
// 2. Hash every k-gram of tokens and keep a winnowed subset (Schleimer et al., "Winnowing", 2003).
// 3. Similarity of two submissions = Jaccard index of their fingerprint sets.
// Fingerprints from the problem's start code are removed first, so shared boilerplate doesn't count.

// Language keywords and built-in type names only. Library function names (max, size, push...) are
// deliberately treated as identifiers, because students can also use them as variable names.
const KEYWORDS = new Set(
  `abstract as assert async auto await bool boolean break byte case catch char class const constexpr
   continue default delete do double else enum export extends extern false final finally float for friend
   function goto if implements import in inline instanceof int interface let long namespace native new
   null nullptr of package private protected public register return short signed sizeof static struct
   super switch synchronized template this throw throws transient true try typedef typename typeof
   undefined union unsigned using var virtual void volatile while yield`.split(/\s+/)
);

const TOKEN_RE =
  /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|^[ \t]*#[^\n]*|`(?:\\[\s\S]|[^\\`])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?[a-zA-Z]*|0[xX][0-9a-fA-F]+|[A-Za-z_$][\w$]*|>>>=|<<=|>>=|===|!==|\*\*=|->|::|\+\+|--|&&|\|\||[+\-*/%&|^!=<>]=?|[{}()[\];,.?:~]/gm;

const tokenize = (code) => {
  const tokens = [];
  const src = String(code || '');
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(src)) !== null) {
    const t = m[0];
    if (!t) {
      TOKEN_RE.lastIndex++;
      continue;
    }
    const c = t[0];
    if (/\s/.test(c) || t.startsWith('//') || t.startsWith('/*') || t.trimStart().startsWith('#')) continue;
    if (c === '"' || c === "'" || c === '`') tokens.push('S');
    else if (/\d/.test(c)) tokens.push('N');
    else if (/[A-Za-z_$]/.test(c)) tokens.push(KEYWORDS.has(t) ? t : 'V');
    else tokens.push(t);
  }
  return tokens;
};

const fnv1a = (str) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

// Winnowed fingerprint set of a token list.
const fingerprints = (tokens, { k = 8, window = 4 } = {}) => {
  const out = new Set();
  if (tokens.length < k) {
    if (tokens.length) out.add(fnv1a(tokens.join(' ')));
    return out;
  }
  const hashes = [];
  for (let i = 0; i + k <= tokens.length; i++) hashes.push(fnv1a(tokens.slice(i, i + k).join(' ')));
  if (hashes.length <= window) {
    hashes.forEach((h) => out.add(h));
    return out;
  }
  for (let i = 0; i + window <= hashes.length; i++) {
    let min = hashes[i];
    for (let j = i + 1; j < i + window; j++) if (hashes[j] <= min) min = hashes[j];
    out.add(min);
  }
  return out;
};

const jaccard = (a, b) => {
  if (!a.size && !b.size) return 0;
  let inter = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const h of small) if (large.has(h)) inter++;
  return inter / (a.size + b.size - inter);
};

const withoutBaseline = (set, baseline) => {
  if (!baseline?.size) return set;
  const out = new Set();
  for (const h of set) if (!baseline.has(h)) out.add(h);
  return out;
};

// Similarity of two code strings in [0, 1].
const similarity = (codeA, codeB, options = {}) => {
  const baseline = options.baseline ? fingerprints(tokenize(options.baseline), options) : null;
  const a = withoutBaseline(fingerprints(tokenize(codeA), options), baseline);
  const b = withoutBaseline(fingerprints(tokenize(codeB), options), baseline);
  return jaccard(a, b);
};

// Compares every pair within one question.
// entries: [{ id, code, language }]; baselines: { [language]: startCode }
// Returns pairs with similarity >= threshold, highest first. Very short solutions are skipped.
const comparePairs = (entries, { threshold = 0.8, baselines = {}, minFingerprints = 5, k = 8, window = 4 } = {}) => {
  const baselineSets = {};
  for (const [lang, code] of Object.entries(baselines)) {
    if (code) baselineSets[lang] = fingerprints(tokenize(code), { k, window });
  }
  const prepared = entries
    .map((e) => ({
      ...e,
      fp: withoutBaseline(fingerprints(tokenize(e.code), { k, window }), baselineSets[e.language]),
    }))
    .filter((e) => e.fp.size >= minFingerprints);

  const pairs = [];
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const score = jaccard(prepared[i].fp, prepared[j].fp);
      if (score >= threshold) {
        pairs.push({ a: prepared[i].id, b: prepared[j].id, similarity: Math.round(score * 1000) / 1000 });
      }
    }
  }
  return { compared: prepared.length, skipped: entries.length - prepared.length, pairs: pairs.sort((x, y) => y.similarity - x.similarity) };
};

module.exports = { tokenize, fingerprints, jaccard, similarity, comparePairs };
