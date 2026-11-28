#!/usr/bin/env node
// Exam-mode load test. No dependencies (Node 18+ fetch).
//
// Simulates N students: sign in, begin, heartbeat, autosave drafts, and a burst of submissions in the
// final part of the test. Reports p50/p95/p99 latency per endpoint, errors by code and the Judge0
// queue (active/waiting) seen in heartbeat responses, then suggests EXAM_JUDGE_CONCURRENCY.
//
// Each simulated student needs its own IP (one candidate per computer), so the script sends a
// distinct X-Forwarded-For per student. Start the server with EXAM_TRUST_PROXY=true for the test
// (or EXAM_ONE_CANDIDATE_PER_IP=false), and turn it back off afterwards.
//
// Usage:
//   node scripts/examLoadTest.js --url http://localhost:3000 --setup \
//        --admin-email admin@wisecode.dev --admin-password 'Admin@12345' --students 100
//   node scripts/examLoadTest.js --url http://localhost:3000 --code ABC123 --roll-prefix LT --students 100
//
// Options:
//   --url               server origin (default http://localhost:3000)
//   --students          number of simulated students (default 100)
//   --duration          test length in seconds (default 120)
//   --burst             final seconds in which every student submits (default 45)
//   --submits           submissions per student during the burst (default 1)
//   --language          c++ | java | javascript (default javascript)
//   --solution          file with the code to submit (default: the question's start code)
//   --roll-prefix       roll numbers are <prefix><0001..N> (default LT)
//   --code              exam access code (required without --setup)
//   --setup             create an exam, import LT0001..N, open and start it (needs admin credentials)
//   --problems          with --setup: number of problems per student (default 2)
//   --heartbeat-ms      heartbeat interval (default 10000, as EXAM_HEARTBEAT_MS)
//   --autosave-ms       draft save interval (default 5000, as the student UI)
//   --ramp              seconds over which students sign in (default 10)
'use strict';

const fs = require('fs');

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const URL_BASE = String(opt('url', 'http://localhost:3000')).replace(/\/$/, '');
const API = `${URL_BASE}/api`;
const N = Number(opt('students', 100));
const DURATION = Number(opt('duration', 120)) * 1000;
const BURST = Number(opt('burst', 45)) * 1000;
const SUBMITS = Number(opt('submits', 1));
const LANGUAGE = String(opt('language', 'javascript'));
const SOLUTION = opt('solution', null) ? fs.readFileSync(opt('solution'), 'utf8') : null;
const PREFIX = String(opt('roll-prefix', 'LT'));
const HEARTBEAT_MS = Number(opt('heartbeat-ms', 10000));
const AUTOSAVE_MS = Number(opt('autosave-ms', 5000));
const RAMP = Number(opt('ramp', 10)) * 1000;
const SETUP = opt('setup', false) === true;
let ACCESS_CODE = opt('code', null);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const roll = (i) => `${PREFIX}${String(i + 1).padStart(4, '0')}`;
const ipFor = (i) => `10.250.${Math.floor(i / 250)}.${(i % 250) + 2}`;

// ---------- metrics ----------
const samples = new Map(); // endpoint -> [ms]
const errors = new Map(); // "endpoint CODE" -> count
const queueSeen = []; // { t, active, waiting, concurrency }
const t0 = Date.now();
const record = (name, ms) => (samples.get(name) || samples.set(name, []).get(name)).push(ms);
const recordError = (name, code) => errors.set(`${name} ${code}`, (errors.get(`${name} ${code}`) || 0) + 1);

const pctl = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0);

// ---------- HTTP ----------
async function call(name, method, path, { body, cookie, ip } = {}) {
  const started = Date.now();
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
        ...(ip ? { 'X-Forwarded-For': ip } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(180000),
    });
  } catch (err) {
    record(name, Date.now() - started);
    recordError(name, err.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK');
    return { ok: false, status: 0, data: null };
  }
  const text = await res.text();
  const ms = Date.now() - started;
  record(name, ms);
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) recordError(name, data?.code || `HTTP_${res.status}`);
  const setCookie = res.headers.getSetCookie?.() || [];
  return { ok: res.ok, status: res.status, data, setCookie, ms };
}

const cookieFrom = (setCookie, name) => {
  const c = setCookie.find((h) => h.startsWith(`${name}=`));
  return c ? c.split(';')[0] : null;
};

// ---------- optional setup ----------
async function setup() {
  const email = opt('admin-email');
  const password = opt('admin-password');
  if (!email || !password) throw new Error('--setup needs --admin-email and --admin-password');
  const login = await call('admin.login', 'POST', '/user/login', { body: { emailId: email, password } });
  if (!login.ok) throw new Error(`Admin login failed: ${JSON.stringify(login.data)}`);
  const cookie = cookieFrom(login.setCookie, 'token');

  const want = Number(opt('problems', 2));
  const list = await call('admin.problems', 'GET', '/exam/problems?limit=100', { cookie });
  const usable = (list.data?.problems || []).filter((p) => p.hiddenCount > 0 && p.visibleCount > 0 && p.languages.includes(LANGUAGE));
  if (usable.length < want) throw new Error(`Need ${want} problems with tests and ${LANGUAGE} start code; found ${usable.length}`);

  const exam = await call('admin.createExam', 'POST', '/exam/exams', {
    cookie,
    body: {
      title: `Load test ${new Date().toISOString().slice(0, 16)}`,
      durationMinutes: Math.ceil(DURATION / 60000) + 10,
      allowedLanguages: ['c++', 'java', 'javascript'],
      showResults: true,
      groups: [{ name: 'LT', mode: 'fixed', problemIds: usable.slice(0, want).map((p) => p.id) }],
    },
  });
  if (!exam.ok) throw new Error(`Create exam failed: ${JSON.stringify(exam.data)}`);
  const id = exam.data.id;
  const csv = ['rollNumber,name,group', ...Array.from({ length: N }, (_, i) => `${roll(i)},Load Tester ${i + 1},LT`)].join('\n');
  const imp = await call('admin.import', 'POST', `/exam/exams/${id}/candidates/import`, { cookie, body: { csv } });
  if (!imp.ok) throw new Error(`Import failed: ${JSON.stringify(imp.data)}`);
  for (const action of ['open', 'start']) {
    const r = await call(`admin.${action}`, 'POST', `/exam/exams/${id}/${action}`, { cookie });
    if (!r.ok) throw new Error(`${action} failed: ${JSON.stringify(r.data)}`);
  }
  console.log(`Set up exam ${id} with ${N} candidates, access code ${exam.data.accessCode}`);
  return { accessCode: exam.data.accessCode, examId: id, cookie };
}

// ---------- one student ----------
async function student(i, endAt, burstStart) {
  const ip = ipFor(i);
  await sleep((RAMP * i) / Math.max(1, N));
  const login = await call('login', 'POST', '/exam/session/login', { ip, body: { rollNumber: roll(i), accessCode: ACCESS_CODE } });
  if (!login.ok) return;
  const cookie = cookieFrom(login.setCookie, 'exam_token');

  let state = (await call('state', 'GET', '/exam/attempt', { ip, cookie })).data;
  if (state?.attempt?.status === 'not_started') state = (await call('begin', 'POST', '/exam/attempt/begin', { ip, cookie })).data;
  const questions = state?.questions || [];
  if (!questions.length) return;

  const codeFor = (q) => SOLUTION ?? (q.startCode.find((s) => s.language === LANGUAGE)?.code || '// empty');
  let typed = 0;
  let nextBeat = Date.now() + Math.random() * HEARTBEAT_MS;
  let nextSave = Date.now() + Math.random() * AUTOSAVE_MS;
  const submitAt = Array.from({ length: SUBMITS }, () => burstStart + Math.random() * Math.max(1, endAt - burstStart - 5000)).sort((a, b) => a - b);

  while (Date.now() < endAt) {
    const now = Date.now();
    const q = questions[typed % questions.length];
    if (now >= nextBeat) {
      nextBeat = now + HEARTBEAT_MS;
      const hb = await call('heartbeat', 'POST', '/exam/attempt/heartbeat', {
        ip,
        cookie,
        body: { currentProblemId: q.problemId, focused: true, fullscreen: true },
      });
      if (hb.data?.judgeQueue) queueSeen.push({ t: Date.now() - t0, ...hb.data.judgeQueue });
    }
    if (now >= nextSave) {
      nextSave = now + AUTOSAVE_MS;
      typed++;
      await call('draft', 'PUT', '/exam/attempt/draft', {
        ip,
        cookie,
        body: { problemId: q.problemId, language: LANGUAGE, code: `${codeFor(q)}\n// edit ${typed}` },
      });
    }
    if (submitAt.length && now >= submitAt[0]) {
      submitAt.shift();
      await call('submit', 'POST', '/exam/attempt/submit', { ip, cookie, body: { problemId: q.problemId, language: LANGUAGE, code: codeFor(q) } });
    }
    await sleep(250);
  }
}

// ---------- main ----------
(async () => {
  let admin = null;
  if (SETUP) {
    admin = await setup();
    ACCESS_CODE = admin.accessCode;
  }
  if (!ACCESS_CODE) {
    console.error('Pass --code <access code> or --setup. See the header of this file.');
    process.exit(2);
  }
  const endAt = Date.now() + DURATION;
  const burstStart = endAt - BURST;
  console.log(`${N} students · ${DURATION / 1000}s · submit burst in the last ${BURST / 1000}s · ${LANGUAGE} · ${URL_BASE}`);

  const progress = setInterval(() => {
    const q = queueSeen[queueSeen.length - 1];
    const subs = samples.get('submit')?.length || 0;
    console.log(`  t=${Math.round((Date.now() - t0) / 1000)}s submits done=${subs} judge active=${q?.active ?? '-'} waiting=${q?.waiting ?? '-'}`);
  }, 10000);
  await Promise.all(Array.from({ length: N }, (_, i) => student(i, endAt, burstStart)));
  clearInterval(progress);

  if (admin && opt('keep', false) !== true) {
    await call('admin.end', 'POST', `/exam/exams/${admin.examId}/end`, { cookie: admin.cookie });
  }

  // ---------- report ----------
  console.log('\nLatency (ms)');
  console.log('endpoint'.padEnd(18), 'count'.padStart(6), 'p50'.padStart(7), 'p95'.padStart(7), 'p99'.padStart(7), 'max'.padStart(7));
  for (const [name, list] of [...samples.entries()].sort()) {
    const s = [...list].sort((a, b) => a - b);
    console.log(name.padEnd(18), String(s.length).padStart(6), ...[50, 95, 99].map((p) => String(pctl(s, p)).padStart(7)), String(s[s.length - 1]).padStart(7));
  }
  console.log('\nErrors');
  if (!errors.size) console.log('  none');
  for (const [k, v] of [...errors.entries()].sort()) console.log(`  ${k}: ${v}`);

  const maxWaiting = queueSeen.reduce((m, q) => Math.max(m, q.waiting), 0);
  const concurrency = queueSeen[0]?.concurrency;
  console.log(`\nJudge queue: concurrency=${concurrency ?? '?'} max waiting seen=${maxWaiting} (sampled from ${queueSeen.length} heartbeats)`);

  const subs = [...(samples.get('submit') || [])].sort((a, b) => a - b);
  if (subs.length && concurrency) {
    // The fastest submissions waited least, so p10 approximates the judge time of one submission.
    const judgeMs = Math.max(200, pctl(subs, 10));
    const rate = subs.length / (BURST / 1000);
    const needed = Math.ceil((rate * judgeMs) / 1000);
    console.log(`Submissions: ${subs.length} in ~${BURST / 1000}s (${rate.toFixed(2)}/s), single judge time ~${judgeMs} ms (p10)`);
    console.log(`Judge workers busy at that rate: ~${needed}. Suggested EXAM_JUDGE_CONCURRENCY: ${Math.max(2, needed + 1)}`);
    console.log('Keep it at or below the number of Judge0 workers (JUDGE0 MAX_QUEUE / workers) and the CPU cores of the Judge0 host.');
  }
  const failures = [...errors.values()].reduce((a, b) => a + b, 0);
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err.message);
  process.exit(2);
});
