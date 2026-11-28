// End-to-end check of exam mode against a real (or mock) Judge0.
//
// It starts its own exam-mode server in this process on a random port, using a separate throwaway
// database (<your DB name>_smoketest, dropped at the end), seeds three sample problems with reference
// solutions in C++, Java and JavaScript, and walks through the whole exam flow over HTTP + WebSocket.
// Student IPs are simulated with X-Forwarded-For (EXAM_TRUST_PROXY is enabled for this test server only).
//
// Usage (inside the exam stack):  docker compose -f docker-compose.exam.yml exec app npm run exam:smoke
// Locally:                        DB_CONNECT_STRING=... JUDGE0_URL=http://localhost:2358 JWT_KEY=... npm run exam:smoke
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const baseUri = process.env.DB_CONNECT_STRING;
if (!baseUri) {
  console.error('DB_CONNECT_STRING is required');
  process.exit(2);
}
// Separate database so real exam data is never touched.
const testUri = (() => {
  const u = new URL(baseUri);
  const name = (u.pathname.replace(/^\//, '') || 'wisecode') + '_smoketest';
  u.pathname = `/${name}`;
  return u.toString();
})();

Object.assign(process.env, {
  APP_MODE: 'exam',
  DB_CONNECT_STRING: testUri,
  JWT_KEY: process.env.JWT_KEY || 'smoke-test-key-not-for-production',
  REDIS_URL: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  EXAM_TRUST_PROXY: 'true',
  EXAM_ALLOWED_CIDRS: '192.168.50.0/24',
  EXAM_SWEEP_MS: '600000', // the test triggers sweeps itself
  EXAM_ONE_CANDIDATE_PER_IP: 'true',
});

const mongoose = require('mongoose');
const WebSocket = require('ws');
const bcrypt = require('bcrypt');

const results = [];
const check = (name, condition, detail = '') => {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail && !condition ? `  -> ${detail}` : ''}`);
  return Boolean(condition);
};

// ---------- sample problems ----------
const SUM = {
  js: "const [a,b]=require('fs').readFileSync(0,'utf8').trim().split(/\\s+/).map(Number);console.log(a+b);",
  cpp: '#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<std::endl;return 0;}',
  java: 'import java.util.*;\npublic class Main{public static void main(String[] x){Scanner s=new Scanner(System.in);long a=s.nextLong(),b=s.nextLong();System.out.println(a+b);}}',
};
const MAX = {
  js: "const n=require('fs').readFileSync(0,'utf8').trim().split(/\\s+/).slice(1).map(Number);console.log(Math.max(...n));",
  cpp: '#include <iostream>\n#include <algorithm>\nint main(){int n;std::cin>>n;long long m=-1e18,v;for(int i=0;i<n;i++){std::cin>>v;m=std::max(m,v);}std::cout<<m<<std::endl;}',
  java: 'import java.util.*;\npublic class Main{public static void main(String[] x){Scanner s=new Scanner(System.in);int n=s.nextInt();long m=Long.MIN_VALUE;for(int i=0;i<n;i++)m=Math.max(m,s.nextLong());System.out.println(m);}}',
};
const REV = {
  js: "console.log(require('fs').readFileSync(0,'utf8').trim().split('').reverse().join(''));",
  cpp: '#include <iostream>\n#include <string>\n#include <algorithm>\nint main(){std::string s;std::getline(std::cin,s);std::reverse(s.begin(),s.end());std::cout<<s<<std::endl;}',
  java: 'import java.util.*;\npublic class Main{public static void main(String[] x){Scanner s=new Scanner(System.in);System.out.println(new StringBuilder(s.nextLine()).reverse());}}',
};
const sample = (title, difficulty, tags, ref, visible, hidden) => ({
  title,
  description: `${title}: smoke-test problem.`,
  difficulty,
  tags,
  visibleTestCases: visible.map(([input, output]) => ({ input, output, explanation: 'sample' })),
  hiddenTestCases: hidden.map(([input, output]) => ({ input, output })),
  startCode: [
    { language: 'javascript', initialCode: '// read stdin and print the answer\n' },
    { language: 'c++', initialCode: '#include <iostream>\nint main() {\n  return 0;\n}\n' },
    { language: 'java', initialCode: 'public class Main {\n  public static void main(String[] args) {\n  }\n}\n' },
  ],
  referenceSolution: [
    { language: 'javascript', completeCode: ref.js },
    { language: 'c++', completeCode: ref.cpp },
    { language: 'java', completeCode: ref.java },
  ],
});

// Hidden outputs use distinctive values so we can prove they never reach a student.
const PROBLEMS = [
  sample('Smoke Sum', 'easy', 'math', SUM, [['2 3', '5']], [['40000 7777', '47777'], ['123456 654321', '777777'], ['-5 5', '0']]),
  sample('Smoke Max', 'medium', 'array', MAX, [['3\n1 9 4', '9']], [['4\n-3 -9 -1 -4', '-1'], ['5\n31337 2 3 4 5', '31337']]),
  sample('Smoke Reverse', 'easy', 'string', REV, [['abc', 'cba']], [['racecarX', 'Xracecar'], ['smoketest', 'tsetekoms']]),
];
const HIDDEN_MARKERS = ['47777', '777777', '31337', 'Xracecar', 'tsetekoms'];

// ---------- HTTP helpers ----------
let BASE;
class Client {
  constructor(ip) {
    this.ip = ip;
    this.cookies = new Map();
  }
  async req(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.ip) headers['X-Forwarded-For'] = this.ip;
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie?.() || []) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i);
      const v = pair.slice(i + 1);
      if (!v || /Expires=Thu, 01 Jan 1970/i.test(c)) this.cookies.delete(k);
      else this.cookies.set(k, v);
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* CSV etc. */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}) { return this.req('POST', p, b); }
  put(p, b) { return this.req('PUT', p, b); }
  patch(p, b) { return this.req('PATCH', p, b); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { env } = require('../src/config/env');
  const redisClient = require('../src/config/redis');
  const app = require('../src/app');
  const live = require('../src/services/exam/live');
  const sweeper = require('../src/services/exam/sweeper');
  const { runAgainstTestCases, getLanguageId } = require('../src/services/judge0');
  const Problem = require('../src/models/Problem');
  const User = require('../src/models/User');
  const Exam = require('../src/models/Exam');

  let server;
  let ws;
  try {
    await mongoose.connect(testUri, { serverSelectionTimeoutMS: 15000 });
    await mongoose.connection.dropDatabase();
    redisClient.connect().catch(() => {});

    const admin = await User.create({
      firstName: 'Smoke',
      emailId: 'smoke-admin@exam.test',
      password: await bcrypt.hash('Smoke@12345', 10),
      role: 'admin',
    });
    const [pSum, pMax, pRev] = await Problem.insertMany(PROBLEMS.map((p) => ({ ...p, problemCreator: admin._id })));

    server = app.listen(0);
    server.on('upgrade', (req, socket, head) => live.handleUpgrade(req, socket, head));
    await new Promise((r) => server.once('listening', r));
    BASE = `http://127.0.0.1:${server.address().port}`;
    console.log(`Smoke test server on ${BASE}, database ${mongoose.connection.name}, Judge0 ${env.judge0.url || 'RapidAPI'}\n`);

    // ----- 0. Judge0 runs reference solutions in all three languages -----
    for (const p of PROBLEMS) {
      for (const ref of p.referenceSolution) {
        try {
          const r = await runAgainstTestCases(ref.completeCode, getLanguageId(ref.language), p.hiddenTestCases);
          const passed = r.filter((x) => x.status_id === 3).length;
          check(`Judge0: ${p.title} reference (${ref.language}) passes ${passed}/${r.length}`, passed === r.length,
            r.map((x) => x.status?.description + (x.compile_output || x.stderr ? `: ${(x.compile_output || x.stderr).slice(0, 200)}` : '')).join(' | '));
        } catch (err) {
          check(`Judge0: ${p.title} reference (${ref.language})`, false, err.message);
        }
      }
    }

    // ----- 1. host setup -----
    const host = new Client('192.168.50.2');
    let r = await host.post('/api/user/login', { emailId: 'smoke-admin@exam.test', password: 'Smoke@12345' });
    check('host: admin login', r.status === 200, r.text);

    r = await host.get('/api/exam/config');
    check('config: exam mode, X-Forwarded-For honoured for this test server', r.json?.mode === 'exam' && r.json?.clientIp === '192.168.50.2', r.text);

    r = await host.get('/api/exam/problems?difficulty=easy');
    check('problem bank: lists problems without hidden tests', r.status === 200 && r.json.total === 2 && !r.text.includes('hiddenTestCases') && !HIDDEN_MARKERS.some((m) => r.text.includes(m)), r.text.slice(0, 300));

    r = await host.post('/api/exam/exams', {
      title: 'Smoke Exam',
      instructions: 'No phones.',
      durationMinutes: 30,
      allowedLanguages: ['javascript', 'c++', 'java'],
      groups: [
        { name: 'A', mode: 'fixed', problemIds: [String(pSum._id), String(pMax._id)] },
        { name: 'B', mode: 'random', problemIds: [String(pSum._id), String(pMax._id), String(pRev._id)], counts: { easy: 1, medium: 1 } },
      ],
    });
    const exam = r.json;
    check('host: create exam (draft)', r.status === 201 && exam.status === 'draft' && /^[A-Z2-9]{6}$/.test(exam.accessCode) && exam.warnings.length === 0, r.text);
    const E = `/api/exam/exams/${exam.id}`;

    r = await host.post(`${E}/open`);
    check('host: cannot open without candidates', r.status === 422 && r.json.code === 'EXAM_NOT_READY', r.text);

    const csv = 'rollNumber,name,group\n21CS001,Asha Rao,A\n21CS002,"=HYPERLINK(""http://evil"")",a\n21CS003,Chen Li,B\nbad roll!,X,A\n21CS004,Dup,Z\n';
    r = await host.post(`${E}/candidates/import`, { csv, dryRun: true });
    check('import: dry run reports bad rows without saving', r.status === 200 && r.json.summary.create === 3 && r.json.errors.length === 2, r.text);
    r = await host.post(`${E}/candidates/import`, { csv });
    check('import: rejected as a whole while rows have errors', r.status === 422 && r.json.code === 'IMPORT_INVALID', r.text);
    r = await host.post(`${E}/candidates/import`, { csv: csv.split('\n').slice(0, 4).join('\n') });
    check('import: 3 candidates created, group names matched case-insensitively', r.status === 200 && r.json.summary.create === 3, r.text);

    r = await host.post(`${E}/open`);
    check('host: open exam', r.status === 200 && r.json.status === 'open', r.text);
    r = await host.patch(E, { title: 'changed' });
    check('host: editing is blocked once open', r.status === 409 && r.json.code === 'INVALID_STATUS', r.text);

    // ----- 2. live monitor -----
    const wsMessages = [];
    ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/exam/live?examId=${exam.id}`, {
      headers: { Cookie: `token=${host.cookies.get('token')}`, 'X-Forwarded-For': '192.168.50.2' },
    });
    ws.on('message', (m) => wsMessages.push(JSON.parse(m)));
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    await sleep(100);
    check('live: admin WebSocket connected', wsMessages[0]?.type === 'hello', JSON.stringify(wsMessages[0]));
    const anon = new WebSocket(`${BASE.replace('http', 'ws')}/api/exam/live?examId=${exam.id}`);
    const anonStatus = await new Promise((resolve) => {
      anon.on('unexpected-response', (_req, res) => resolve(res.statusCode));
      anon.on('open', () => resolve(101));
      anon.on('error', () => resolve('error'));
    });
    check('live: WebSocket without admin cookie is rejected', anonStatus === 401, String(anonStatus));

    // ----- 3. students -----
    const s1 = new Client('192.168.50.11');
    const s2 = new Client('192.168.50.12');
    const s3 = new Client('192.168.50.13');

    r = await new Client('8.8.8.8').post('/api/exam/session/login', { rollNumber: '21cs001', accessCode: exam.accessCode });
    check('network: login from outside the exam network is refused', r.status === 403 && r.json.code === 'NETWORK_NOT_ALLOWED', r.text);
    r = await s1.post('/api/exam/session/login', { rollNumber: '21cs001', accessCode: 'WRONG1' });
    check('login: wrong access code', r.status === 401 && r.json.code === 'INVALID_CREDENTIALS', r.text);

    r = await s1.post('/api/exam/session/login', { rollNumber: '21cs001', accessCode: exam.accessCode.toLowerCase() });
    check('login: candidate 1 (roll and code case-insensitive)', r.status === 200 && r.json.attempt.status === 'not_started', r.text);
    r = await s1.get('/api/exam/attempt');
    check('lobby: questions hidden before the candidate begins', r.status === 200 && r.json.questions.length === 0 && r.json.attempt.questionCount === 2, r.text);
    r = await s1.post('/api/exam/attempt/begin');
    check('lobby: cannot begin before the host starts', r.status === 409 && r.json.code === 'EXAM_NOT_STARTED', r.text);

    r = await host.post(`${E}/start`);
    check('host: start exam', r.status === 200 && r.json.status === 'running' && r.json.clock.remainingMs > 29 * 60000, r.text);

    r = await s1.post('/api/exam/attempt/begin');
    const state1 = r.json;
    check('candidate 1: begin shows assigned questions', r.status === 200 && state1.attempt.status === 'in_progress' && state1.questions.length === 2, r.text);
    check('security: no hidden tests or reference solutions in the student state',
      !/hiddenTestCases|referenceSolution|completeCode/.test(r.text) && !HIDDEN_MARKERS.some((m) => r.text.includes(m)));
    check('candidate 1: start code is provided per allowed language', state1.questions[0].startCode.length === 3, JSON.stringify(state1.questions[0].startCode));
    const sumQ = state1.questions.find((q) => q.title === 'Smoke Sum');

    r = await s1.put('/api/exam/attempt/draft', { problemId: sumQ.problemId, language: 'javascript', code: '// work in progress' });
    check('draft: autosave', r.status === 200 && r.json.savedAt, r.text);
    r = await s1.put('/api/exam/attempt/draft', { problemId: String(pRev._id), language: 'javascript', code: 'x' });
    check('draft: question not assigned to this candidate is rejected', r.status === 404 && r.json.code === 'QUESTION_NOT_FOUND', r.text);

    r = await s1.post('/api/exam/attempt/run', { problemId: sumQ.problemId, language: 'javascript', code: SUM.js });
    check('run: sample tests pass', r.status === 200 && r.json.passed === 1 && r.json.total === 1 && r.json.testCases[0].stdin === '2 3', r.text);
    check('run: response does not include hidden tests', !HIDDEN_MARKERS.some((m) => r.text.includes(m)));

    r = await s1.post('/api/exam/attempt/submit', { problemId: sumQ.problemId, language: 'javascript', code: 'console.log(47777) // PASS_FIRST' });
    check('submit: partial solution accepted for judging, results hidden from student', r.status === 201 && r.json.judged && r.json.score === undefined, r.text);
    r = await s1.post('/api/exam/attempt/submit', { problemId: sumQ.problemId, language: 'c++', code: 'COMPILE_ERROR' });
    check('submit: compile error is judged', r.status === 201, r.text);
    r = await s1.post('/api/exam/attempt/submit', { problemId: sumQ.problemId, language: 'javascript', code: SUM.js });
    check('submit: correct solution', r.status === 201, r.text);
    r = await s1.post('/api/exam/attempt/submit', { problemId: sumQ.problemId, language: 'javascript', code: 'console.log("nope") // FAIL_ALL' });
    check('submit: a later wrong submission', r.status === 201, r.text);

    r = await host.get(`${E}/monitor`);
    let row1 = r.json.rows.find((x) => x.rollNumber === '21CS001');
    check('scoring: best submission counts (10/10 for the easy question)', row1.score === 10 && row1.solved === 1 && row1.submissions === 4, JSON.stringify(row1));
    r = await host.get(`${E}/attempts/${row1.attemptId}`);
    const subs = r.json.submissions;
    check('scoring: partial = points x passed/total (3.33), compile error = 0',
      subs[0].score === 3.33 && subs[0].passed === 1 && subs[0].total === 3 && subs[1].status === 'error' && subs[1].errorMessage, JSON.stringify(subs.map((s) => [s.status, s.passed, s.total, s.score])));

    await host.patch(`${E}/settings`, { showResults: true });
    r = await s1.post('/api/exam/attempt/submit', { problemId: sumQ.problemId, language: 'javascript', code: SUM.js + '\n// again' });
    check('showResults: student sees score when enabled', r.status === 201 && r.json.score === 10 && r.json.passed === 3, r.text);
    await host.patch(`${E}/settings`, { showResults: false });

    // ----- 4. IP binding and sessions -----
    const s1Thief = new Client('192.168.50.99');
    s1Thief.cookies = new Map(s1.cookies);
    r = await s1Thief.get('/api/exam/attempt');
    check('ip binding: copied session cookie from another computer is refused', r.status === 403 && r.json.code === 'IP_MISMATCH', r.text);
    r = await new Client('192.168.50.99').post('/api/exam/session/login', { rollNumber: '21CS001', accessCode: exam.accessCode });
    check('ip binding: login from a second computer is refused', r.status === 403 && r.json.code === 'IP_MISMATCH', r.text);
    r = await new Client('192.168.50.11').post('/api/exam/session/login', { rollNumber: '21CS002', accessCode: exam.accessCode });
    check('ip binding: a second student on the same computer is refused', r.status === 403 && r.json.code === 'IP_IN_USE', r.text);

    const s1Again = new Client('192.168.50.11');
    r = await s1Again.post('/api/exam/session/login', { rollNumber: '21CS001', accessCode: exam.accessCode });
    check('session: re-login on the same computer works', r.status === 200, r.text);
    r = await s1.get('/api/exam/attempt');
    check('session: the older session is replaced', r.status === 401 && r.json.code === 'SESSION_REPLACED', r.text);
    r = await s1Again.get('/api/exam/attempt');
    check('session: refresh restores questions and drafts', r.status === 200 && r.json.questions.length === 2 && r.json.drafts.length >= 1, r.text.slice(0, 200));

    const c1 = (await host.get(`${E}/candidates?search=21CS001`)).json.candidates[0];
    r = await host.post(`${E}/candidates/${c1.id}/reset-binding`);
    check('host: reset seat binding', r.status === 200 && r.json.previousIp === '192.168.50.11', r.text);
    r = await s1Again.get('/api/exam/attempt');
    check('host reset: old session signed out', r.status === 401, r.text);
    const s1Moved = new Client('192.168.50.21');
    r = await s1Moved.post('/api/exam/session/login', { rollNumber: '21CS001', accessCode: exam.accessCode });
    check('host reset: candidate signs in from a new computer', r.status === 200, r.text);

    // ----- 5. proctoring -----
    r = await s1Moved.post('/api/exam/attempt/events', {
      events: [
        { type: 'fullscreen_exit', at: new Date().toISOString() },
        { type: 'paste_blocked', detail: 'ctrl+v' },
        { type: 'tab_hidden' },
        { type: 'not_a_real_type' },
      ],
    });
    check('events: valid events stored, unknown types ignored', r.status === 200 && r.json.accepted === 3 && r.json.ignored === 1, r.text);
    r = await s1Moved.post('/api/exam/attempt/heartbeat', { currentProblemId: sumQ.problemId, focused: false, fullscreen: true });
    check('heartbeat: returns clock and queue state', r.status === 200 && r.json.remainingMs > 0 && r.json.judgeQueue, r.text);
    await sleep(300);
    r = await host.get(`${E}/monitor`);
    row1 = r.json.rows.find((x) => x.rollNumber === '21CS001');
    check('monitor: event counts, flag, connection and current question',
      row1.eventCounts.fullscreen_exit === 1 && row1.flagged && row1.connected && row1.currentQuestion === sumQ.order && row1.ip === '192.168.50.21',
      JSON.stringify(row1));
    check('live: event, submission and attempt messages pushed',
      ['event', 'submission', 'attempt'].every((t) => wsMessages.some((m) => m.type === t)),
      [...new Set(wsMessages.map((m) => m.type))].join(','));
    r = await host.get(`${E}/events?limit=50`);
    check('events: host timeline includes server events (ip_change_rejected, binding_reset)',
      ['ip_change_rejected', 'ip_conflict_rejected', 'binding_reset', 'fullscreen_exit'].every((t) => r.json.events.some((e) => e.type === t)),
      [...new Set(r.json.events.map((e) => e.type))].join(','));

    // ----- 6. pause / resume / extend -----
    const before = (await host.get(E)).json.clock;
    r = await host.post(`${E}/pause`);
    check('host: pause', r.status === 200 && r.json.status === 'paused', r.text);
    r = await s1Moved.put('/api/exam/attempt/draft', { problemId: sumQ.problemId, language: 'javascript', code: 'paused?' });
    check('pause: work is refused while paused', r.status === 423 && r.json.code === 'EXAM_PAUSED', r.text);
    const frozen1 = (await s1Moved.post('/api/exam/attempt/heartbeat', {})).json.remainingMs;
    await sleep(1200);
    const frozen2 = (await s1Moved.post('/api/exam/attempt/heartbeat', {})).json.remainingMs;
    check('pause: clock is frozen', frozen1 === frozen2, `${frozen1} vs ${frozen2}`);
    r = await host.post(`${E}/resume`);
    const shifted = Date.parse(r.json.clock.endsAt) - Date.parse(before.endsAt);
    check('resume: deadline moved by the pause length', r.status === 200 && shifted >= 1200 && shifted < 10000, `${shifted} ms`);
    r = await host.post(`${E}/extend`, { minutes: 5 });
    check('extend: everyone +5 minutes', r.status === 200 && Date.parse(r.json.clock.endsAt) - Date.parse(before.endsAt) >= 5 * 60000, r.text);

    // ----- 7. candidate 2 copies candidate 1 (renamed variables), finishes without submitting -----
    r = await s2.post('/api/exam/session/login', { rollNumber: '21CS002', accessCode: exam.accessCode });
    check('login: candidate 2', r.status === 200, r.text);
    r = await s2.post('/api/exam/attempt/begin');
    const state2 = r.json;
    const order1 = state1.questions.map((q) => q.title).join(',');
    const order2 = state2.questions.map((q) => q.title).join(',');
    check('assignment: group A candidates get the same fixed set', [...order1.split(',')].sort().join() === [...order2.split(',')].sort().join(), `${order1} / ${order2}`);
    const c2 = (await host.get(`${E}/candidates?search=21CS002`)).json.candidates[0];
    r = await host.post(`${E}/extend`, { minutes: 3, candidateId: c2.id });
    check('extend: one candidate +3 minutes', r.status === 200 && r.json.extraMinutes === 3, r.text);

    const copied = SUM.js.replace(/\[a,b\]/, '[first,second]').replace('a+b', 'first+second');
    const sum2 = state2.questions.find((q) => q.title === 'Smoke Sum');
    await s2.put('/api/exam/attempt/draft', { problemId: sum2.problemId, language: 'javascript', code: copied });
    r = await s2.post('/api/exam/attempt/finish');
    check('finish: candidate 2 finishes', r.status === 200 && r.json.attempt.status === 'finished' && r.json.attempt.finishReason === 'student', r.text);
    r = await s2.put('/api/exam/attempt/draft', { problemId: sum2.problemId, language: 'javascript', code: 'late' });
    check('finish: no more work accepted', r.status === 409 && r.json.code === 'ATTEMPT_FINISHED', r.text);

    // ----- 8. candidate 3 (random group B) -----
    r = await s3.post('/api/exam/session/login', { rollNumber: '21CS003', accessCode: exam.accessCode });
    r = await s3.post('/api/exam/attempt/begin');
    const state3 = r.json;
    const diffs = state3.questions.map((q) => q.difficulty).sort().join(',');
    check('assignment: random group gets 1 easy + 1 medium', state3.questions.length === 2 && diffs === 'easy,medium', diffs);
    const q3 = state3.questions[0];
    await s3.put('/api/exam/attempt/draft', { problemId: q3.problemId, language: 'java', code: q3.title === 'Smoke Reverse' ? REV.java : q3.title === 'Smoke Sum' ? SUM.java : MAX.java });

    // ----- 9. time up -----
    await Exam.updateOne({ _id: exam.id }, { $set: { endsAt: new Date(Date.now() - 1000) } }); // simulate the clock running out
    await sweeper.sweep();
    await sleep(2500); // auto-submissions are judged in the background
    for (let i = 0; i < 30; i++) {
      const m = (await host.get(`${E}/monitor`)).json;
      if (!m.summary.judgingPending) break;
      await sleep(1000);
    }
    r = await host.get(`${E}/monitor`);
    const rows = Object.fromEntries(r.json.rows.map((x) => [x.rollNumber, x]));
    check('time up: candidate 3 auto-finished and the draft auto-submitted and judged',
      rows['21CS003'].status === 'finished' && rows['21CS003'].finishReason === 'time_up' && rows['21CS003'].submissions === 1 && rows['21CS003'].score > 0,
      JSON.stringify(rows['21CS003']));
    check('finish: candidate 2 draft was auto-submitted on finish and scored', rows['21CS002'].submissions === 1 && rows['21CS002'].score === 10, JSON.stringify(rows['21CS002']));
    check('time up: candidate 2 (finished early) is unaffected by their extension', rows['21CS002'].finishReason === 'student');
    r = await host.get(E);
    check('time up: exam ends automatically once every deadline has passed', r.json.status === 'ended' && r.json.clock.endReason === 'time_up', r.text.slice(0, 300));
    r = await s1Moved.put('/api/exam/attempt/draft', { problemId: sumQ.problemId, language: 'javascript', code: 'after end' });
    check('ended: work refused after the exam ends', r.status === 409, r.text);

    // ----- 10. results -----
    r = await host.get(`${E}/results.csv`);
    const lines = r.text.replace(/^\uFEFF/, '').trim().split('\r\n');
    check('results CSV: header + one row per candidate', r.status === 200 && lines.length === 4 && lines[0].startsWith('rollNumber,name,group,ip'), lines[0]);
    check('results CSV: formula injection neutralised', r.text.includes(`"'=HYPERLINK(""http://evil"")"`), lines.find((l) => l.includes('HYPERLINK')));
    r = await host.get(`${E}/results.json`);
    const c1Result = r.json.candidates.find((c) => c.rollNumber === '21CS001');
    check('results JSON: final code per question', c1Result.questions.find((q) => q.title === 'Smoke Sum').finalSource === 'submission' && c1Result.totalScore === 10, JSON.stringify(c1Result.questions));

    // ----- 11. plagiarism -----
    r = await host.post(`${E}/plagiarism`, {});
    const pair = r.json.pairs?.find((p) => p.title === 'Smoke Sum');
    check('plagiarism: copied solution with renamed variables is flagged',
      r.status === 201 && pair && [pair.a.rollNumber, pair.b.rollNumber].sort().join() === '21CS001,21CS002', r.text.slice(0, 400));
    if (pair) {
      r = await host.get(`${E}/plagiarism/compare?problemId=${pair.problemId}&a=${pair.a.attemptId}&b=${pair.b.attemptId}`);
      check('plagiarism: side-by-side compare returns both codes', r.status === 200 && r.json.a.code && r.json.b.code, r.text.slice(0, 200));
    }

    // ----- 12. host-ended exam -----
    r = await host.post('/api/exam/exams', { title: 'Short', durationMinutes: 10, groups: [{ name: 'A', mode: 'fixed', problemIds: [String(pRev._id)] }] });
    const E2 = `/api/exam/exams/${r.json.id}`;
    const code2 = r.json.accessCode;
    await host.post(`${E2}/candidates/import`, { csv: 'roll,name,section\nX1,Solo Student,A' });
    await host.post(`${E2}/open`);
    await host.post(`${E2}/start`);
    const solo = new Client('192.168.50.40');
    await solo.post('/api/exam/session/login', { rollNumber: 'X1', accessCode: code2 });
    const soloState = (await solo.post('/api/exam/attempt/begin')).json;
    await solo.put('/api/exam/attempt/draft', { problemId: soloState.questions[0].problemId, language: 'c++', code: REV.cpp });
    r = await host.post(`${E2}/end`);
    await sleep(1500);
    const soloRow = (await host.get(`${E2}/monitor`)).json.rows[0];
    check('host end: exam ended, attempt finished as host_ended, draft auto-submitted',
      r.json.status === 'ended' && soloRow.finishReason === 'host_ended' && soloRow.submissions === 1, JSON.stringify(soloRow));
  } catch (err) {
    check('smoke test crashed', false, err.stack);
  } finally {
    ws?.close();
    server?.close();
    try {
      await mongoose.connection.dropDatabase();
    } catch {
      /* ignore */
    }
    await mongoose.disconnect().catch(() => {});
    try {
      redisClient.destroy();
    } catch {
      /* not connected */
    }
    const failed = results.filter((x) => !x.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
    process.exit(failed.length ? 1 : 0);
  }
})();
