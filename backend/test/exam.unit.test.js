// Unit tests for the exam module's pure logic. Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');

const { assignQuestions, validateGroup, questionCount } = require('../src/services/exam/assignment');
const { pointsFor, scoreFor, isBetter, totalScore, maxScore } = require('../src/services/exam/scoring');
const timer = require('../src/services/exam/timer');
const { normalizeIp, parseCidrs, ipAllowed, clientIp } = require('../src/services/exam/network');
const { escapeCell, toCsv, parseCsv } = require('../src/services/exam/csv');
const { similarity, comparePairs, tokenize } = require('../src/services/exam/plagiarism');
const { createQueue } = require('../src/services/exam/judgeQueue');

// ---------- question assignment ----------

const bank = new Map();
const add = (id, difficulty, hiddenCount = 3) => bank.set(id, { title: `P${id}`, difficulty, hiddenCount });
['e1', 'e2', 'e3', 'e4'].forEach((id) => add(id, 'easy'));
['m1', 'm2', 'm3'].forEach((id) => add(id, 'medium'));
['h1', 'h2'].forEach((id) => add(id, 'hard'));
add('nohidden', 'easy', 0);

const randomGroup = {
  name: 'A',
  mode: 'random',
  problemIds: ['e1', 'e2', 'e3', 'e4', 'm1', 'm2', 'm3', 'h1', 'h2'],
  counts: { easy: 2, medium: 1, hard: 1 },
};

test('assignment: same seed gives the same questions in the same order', () => {
  const a = assignQuestions(randomGroup, bank, 'exam1:cand1');
  const b = assignQuestions(randomGroup, bank, 'exam1:cand1');
  assert.deepEqual(a, b);
});

test('assignment: result does not depend on pool order', () => {
  const reversed = { ...randomGroup, problemIds: [...randomGroup.problemIds].reverse() };
  assert.deepEqual(assignQuestions(randomGroup, bank, 's'), assignQuestions(reversed, bank, 's'));
});

test('assignment: random mode picks the right count per difficulty, no duplicates', () => {
  for (let i = 0; i < 50; i++) {
    const q = assignQuestions(randomGroup, bank, `seed-${i}`);
    assert.equal(q.length, 4);
    assert.equal(new Set(q).size, 4);
    const by = (d) => q.filter((id) => bank.get(id).difficulty === d).length;
    assert.equal(by('easy'), 2);
    assert.equal(by('medium'), 1);
    assert.equal(by('hard'), 1);
  }
});

test('assignment: different seeds produce different sets or orders', () => {
  const seen = new Set();
  for (let i = 0; i < 30; i++) seen.add(assignQuestions(randomGroup, bank, `c${i}`).join(','));
  assert.ok(seen.size > 10, `expected variety, got ${seen.size} distinct assignments`);
});

test('assignment: fixed mode returns every problem, shuffled per seed', () => {
  const group = { name: 'F', mode: 'fixed', problemIds: ['e1', 'm1', 'h1', 'e2'] };
  const orders = new Set();
  for (let i = 0; i < 20; i++) {
    const q = assignQuestions(group, bank, `x${i}`);
    assert.deepEqual([...q].sort(), ['e1', 'e2', 'h1', 'm1']);
    orders.add(q.join(','));
  }
  assert.ok(orders.size > 1);
  assert.equal(questionCount(group), 4);
});

test('assignment: not enough problems in the pool is rejected with a clear message', () => {
  const group = { ...randomGroup, counts: { easy: 1, medium: 1, hard: 3 } };
  assert.throws(() => assignQuestions(group, bank, 's'), (err) => {
    assert.equal(err.code, 'POOL_INVALID');
    assert.match(err.message, /needs 3 hard problem\(s\) but the pool has 2/);
    return true;
  });
});

test('assignment: validation catches empty pools, unknown ids, zero counts and missing hidden tests', () => {
  assert.match(validateGroup({ name: 'X', mode: 'fixed', problemIds: [] }, bank).join(), /no problems/);
  assert.match(validateGroup({ name: 'X', mode: 'fixed', problemIds: ['zzz'] }, bank).join(), /does not exist/);
  assert.match(validateGroup({ name: 'X', mode: 'fixed', problemIds: ['nohidden'] }, bank).join(), /no hidden test cases/);
  assert.match(
    validateGroup({ name: 'X', mode: 'random', problemIds: ['e1'], counts: {} }, bank).join(),
    /at least one question/
  );
  assert.deepEqual(validateGroup(randomGroup, bank), []);
});

// ---------- scoring ----------

test('scoring: proportional to hidden tests passed, rounded to 2 decimals', () => {
  assert.equal(scoreFor(30, 3, 3), 30);
  assert.equal(scoreFor(30, 0, 3), 0);
  assert.equal(scoreFor(10, 1, 3), 3.33);
  assert.equal(scoreFor(20, 5, 0), 0);
});

test('scoring: points by difficulty with per-problem overrides', () => {
  const exam = { pointsByDifficulty: { easy: 5, medium: 15, hard: 40 }, problemPoints: [{ problemId: 'm1', points: 50 }] };
  assert.equal(pointsFor(exam, 'e1', 'easy'), 5);
  assert.equal(pointsFor(exam, 'h1', 'hard'), 40);
  assert.equal(pointsFor(exam, 'm1', 'medium'), 50);
  assert.equal(pointsFor({}, 'x', 'medium'), 20);
});

test('scoring: best submission wins, earlier one kept on a tie', () => {
  assert.equal(isBetter(null, { score: 0 }), true);
  assert.equal(isBetter({ score: 5 }, { score: 6 }), true);
  assert.equal(isBetter({ score: 6 }, { score: 6 }), false);
  assert.equal(isBetter({ score: 6 }, { score: 2 }), false);
  assert.equal(totalScore([{ score: 3.33 }, { score: 10 }, { score: 0.01 }]), 13.34);
  assert.equal(maxScore([{ points: 10 }, { points: 20 }]), 30);
});

// ---------- timer ----------

const T0 = Date.parse('2026-01-01T10:00:00Z');
const MIN = 60000;

test('timer: start sets the deadline from the duration', () => {
  const exam = { durationMinutes: 60, ...timer.startExam({ durationMinutes: 60 }, T0) };
  assert.equal(exam.endsAt.getTime(), T0 + 60 * MIN);
  assert.equal(timer.remainingMs(exam, {}, T0 + 10 * MIN), 50 * MIN);
});

test('timer: pause freezes time and resume shifts the deadline by the pause length', () => {
  let exam = { durationMinutes: 60, ...timer.startExam({ durationMinutes: 60 }, T0) };
  exam = { ...exam, ...timer.pauseExam(exam, T0 + 10 * MIN) };
  assert.equal(timer.remainingMs(exam, {}, T0 + 25 * MIN), 50 * MIN, 'frozen while paused');
  assert.equal(timer.workBlockedReason(exam, { status: 'in_progress' }, T0 + 25 * MIN), 'EXAM_PAUSED');
  exam = { ...exam, ...timer.resumeExam(exam, T0 + 25 * MIN) };
  assert.equal(exam.endsAt.getTime(), T0 + 75 * MIN);
  assert.equal(exam.totalPausedMs, 15 * MIN);
  assert.equal(timer.remainingMs(exam, {}, T0 + 25 * MIN), 50 * MIN);
});

test('timer: global and per-candidate extensions add up', () => {
  let exam = { durationMinutes: 30, ...timer.startExam({ durationMinutes: 30 }, T0) };
  exam = { ...exam, ...timer.extendExam(exam, 10) };
  assert.equal(exam.endsAt.getTime(), T0 + 40 * MIN);
  const attempt = { status: 'in_progress', extraMinutes: 5 };
  assert.equal(timer.attemptDeadline(exam, attempt).getTime(), T0 + 45 * MIN);
  assert.equal(timer.workBlockedReason(exam, attempt, T0 + 42 * MIN), null);
  assert.equal(timer.workBlockedReason(exam, { status: 'in_progress' }, T0 + 42 * MIN), 'TIME_UP');
});

test('timer: work is blocked before start, after finish and after the exam ends', () => {
  assert.equal(timer.workBlockedReason({ status: 'open' }, { status: 'not_started' }), 'EXAM_NOT_STARTED');
  const running = { durationMinutes: 30, ...timer.startExam({ durationMinutes: 30 }, T0) };
  assert.equal(timer.workBlockedReason(running, { status: 'not_started' }, T0), 'ATTEMPT_NOT_STARTED');
  assert.equal(timer.workBlockedReason(running, { status: 'finished' }, T0), 'ATTEMPT_FINISHED');
  assert.equal(timer.workBlockedReason({ ...running, status: 'ended' }, { status: 'in_progress' }, T0), 'EXAM_ENDED');
  assert.equal(timer.remainingMs({ ...running, status: 'ended' }, {}, T0), 0);
  assert.equal(timer.remainingMs({ status: 'open' }, {}, T0), null);
});

// ---------- network ----------

test('network: IPv4-mapped IPv6 and zone ids are normalised', () => {
  assert.equal(normalizeIp('::ffff:192.168.1.20'), '192.168.1.20');
  assert.equal(normalizeIp('::FFFF:10.0.0.1'), '10.0.0.1');
  assert.equal(normalizeIp('fe80::1%eth0'), 'fe80::1');
  assert.equal(normalizeIp(''), '');
});

test('network: CIDR allow-list matches IPv4, mapped IPv6 and IPv6', () => {
  const list = parseCidrs(['192.168.1.0/24', '10.0.0.5', 'fd00::/8']);
  assert.equal(ipAllowed(list, '192.168.1.77'), true);
  assert.equal(ipAllowed(list, '::ffff:192.168.1.77'), true);
  assert.equal(ipAllowed(list, '192.168.2.1'), false);
  assert.equal(ipAllowed(list, '10.0.0.5'), true);
  assert.equal(ipAllowed(list, '10.0.0.6'), false);
  assert.equal(ipAllowed(list, 'fd12::1'), true);
  assert.equal(ipAllowed(list, '2001:db8::1'), false);
  assert.equal(ipAllowed(list, 'not-an-ip'), false);
});

test('network: invalid CIDR entries are rejected', () => {
  assert.throws(() => parseCidrs(['192.168.1.0/33']), /Invalid CIDR prefix/);
  assert.throws(() => parseCidrs(['banana/24']), /Invalid CIDR entry/);
});

test('network: X-Forwarded-For is ignored unless trusted', () => {
  const req = { headers: { 'x-forwarded-for': '192.168.1.9, 10.0.0.1' }, socket: { remoteAddress: '::ffff:172.17.0.1' } };
  assert.equal(clientIp(req, false), '172.17.0.1');
  assert.equal(clientIp(req, true), '192.168.1.9');
  assert.equal(clientIp({ headers: { 'x-forwarded-for': 'junk' }, socket: { remoteAddress: '10.1.1.1' } }, true), '10.1.1.1');
});

// ---------- CSV ----------

test('csv: quotes, commas, newlines and formula prefixes are escaped', () => {
  assert.equal(escapeCell('plain'), 'plain');
  assert.equal(escapeCell('a,b'), '"a,b"');
  assert.equal(escapeCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCell('line1\nline2'), '"line1\nline2"');
  assert.equal(escapeCell('=SUM(A1:A9)'), "'=SUM(A1:A9)");
  assert.equal(escapeCell('+1'), "'+1");
  assert.equal(escapeCell('-cmd'), "'-cmd");
  assert.equal(escapeCell('@x'), "'@x");
  assert.equal(escapeCell('=a,"b"'), `"'=a,""b"""`);
  assert.equal(escapeCell(-5), '-5');
  assert.equal(escapeCell(null), '');
  assert.equal(toCsv([['a', 1], ['b', 'x,y']]), 'a,1\r\nb,"x,y"\r\n');
});

test('csv: parser handles BOM, CRLF, quoted fields and blank lines', () => {
  const rows = parseCsv('\uFEFFrollNumber,name,group\r\n21CS001,"Doe, Jane",A\r\n\r\n21CS002,"Say ""hi""",B\n');
  assert.deepEqual(rows, [
    ['rollNumber', 'name', 'group'],
    ['21CS001', 'Doe, Jane', 'A'],
    ['21CS002', 'Say "hi"', 'B'],
  ]);
  assert.deepEqual(parseCsv('a,"multi\nline",c'), [['a', 'multi\nline', 'c']]);
});

test('csv: round trip of escaped values', () => {
  const data = [['x,y', 'q"q', 'n\nl']];
  assert.deepEqual(parseCsv(toCsv(data)), data);
});

// ---------- plagiarism ----------

const original = `
#include <bits/stdc++.h>
using namespace std;
int main() {
  int n; cin >> n;
  vector<int> nums(n);
  for (int i = 0; i < n; i++) cin >> nums[i];
  long long best = nums[0], current = nums[0];
  for (int i = 1; i < n; i++) {
    current = max((long long)nums[i], current + nums[i]);
    best = max(best, current);
  }
  cout << best << endl;
  return 0;
}`;

// Same program: identifiers renamed, comments and formatting changed.
const renamed = `
#include <bits/stdc++.h>
using namespace std;
// my own solution, honest
int main(){
    int size;  cin>>size;
    vector<int> arr(size);
    for(int k=0;k<size;k++) cin>>arr[k];   /* read input */
    long long answer=arr[0], running=arr[0];
    for(int k=1;k<size;k++){
        running=max((long long)arr[k], running+arr[k]);
        answer=max(answer,running);
    }
    cout<<answer<<endl;
    return 0;
}`;

const unrelated = `
#include <bits/stdc++.h>
using namespace std;
int main() {
  string s; getline(cin, s);
  unordered_map<char, int> freq;
  for (char c : s) if (isalpha(c)) freq[tolower(c)]++;
  char top = 'a'; int count = -1;
  for (auto &p : freq) if (p.second > count || (p.second == count && p.first < top)) { top = p.first; count = p.second; }
  if (count < 0) { cout << "none" << endl; return 0; }
  cout << top << " " << count << endl;
}`;

test('plagiarism: tokenizer drops comments and normalises identifiers and literals', () => {
  assert.deepEqual(tokenize('int x = 42; // note\n/* c */ y = "s";'), ['int', 'V', '=', 'N', ';', 'V', '=', 'S', ';']);
});

test('plagiarism: identical code with renamed variables scores high', () => {
  const score = similarity(original, renamed);
  assert.ok(score >= 0.9, `expected >= 0.9, got ${score}`);
});

test('plagiarism: unrelated code scores low', () => {
  const score = similarity(original, unrelated);
  assert.ok(score < 0.3, `expected < 0.3, got ${score}`);
});

test('plagiarism: shared start code is not counted as copying', () => {
  const start = '#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n  int n; cin >> n;\n  return 0;\n}';
  const { pairs } = comparePairs(
    [
      { id: 'a', code: original, language: 'c++' },
      { id: 'b', code: renamed, language: 'c++' },
      { id: 'c', code: unrelated, language: 'c++' },
    ],
    { threshold: 0.8, baselines: { 'c++': start } }
  );
  assert.equal(pairs.length, 1);
  assert.deepEqual([pairs[0].a, pairs[0].b], ['a', 'b']);
});

test('plagiarism: trivially short code is skipped', () => {
  const { compared, skipped, pairs } = comparePairs([
    { id: 'a', code: 'int main(){}', language: 'c++' },
    { id: 'b', code: 'int main(){}', language: 'c++' },
  ]);
  assert.equal(compared, 0);
  assert.equal(skipped, 2);
  assert.equal(pairs.length, 0);
});

// ---------- judge queue ----------

test('judge queue: limits concurrency, keeps FIFO order and rejects when full', async () => {
  const queue = createQueue({ concurrency: 2, maxWaiting: 3 });
  let running = 0;
  let peak = 0;
  const order = [];
  const job = (id) => async () => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 20));
    order.push(id);
    running--;
    return id;
  };
  const jobs = [1, 2, 3, 4, 5].map((id) => queue.run(job(id)));
  await assert.rejects(queue.run(job(6)), (err) => err.code === 'JUDGE_QUEUE_FULL' && err.statusCode === 503);
  const results = await Promise.all(jobs);
  assert.deepEqual(results.map((r) => r.value), [1, 2, 3, 4, 5]);
  assert.equal(peak, 2);
  assert.deepEqual(order.slice(0, 2).sort(), [1, 2]);
  assert.ok(results[4].queuedMs >= 20, 'last job waited in the queue');
  assert.deepEqual(queue.stats(), { active: 0, waiting: 0, concurrency: 2 });
});

test('judge queue: a failing job does not block the queue', async () => {
  const queue = createQueue({ concurrency: 1 });
  await assert.rejects(queue.run(async () => { throw new Error('boom'); }), /boom/);
  const { value } = await queue.run(async () => 'ok');
  assert.equal(value, 'ok');
});
