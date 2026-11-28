// TEST ONLY: a fake Judge0 that never executes code. It implements the two batch endpoints the app uses
// and decides each verdict from markers in the source code:
//   source contains "COMPILE_ERROR"   -> Compilation Error (status 6) on every test
//   source contains "FAIL_ALL"        -> Wrong Answer on every test
//   source contains "PASS_FIRST"      -> Accepted on the first test, Wrong Answer on the rest
//   otherwise                         -> Accepted on every test
// Usage: node test/fixtures/mockJudge0.js [port]   (default 2358). Requires header X-Auth-Token if MOCK_JUDGE0_TOKEN is set.
const http = require('http');
const crypto = require('crypto');

const port = Number(process.argv[2]) || 2358;
const token = process.env.MOCK_JUDGE0_TOKEN;
const store = new Map();

const b64 = (s) => (s == null ? null : Buffer.from(String(s)).toString('base64'));
const STATUS = {
  3: { id: 3, description: 'Accepted' },
  4: { id: 4, description: 'Wrong Answer' },
  6: { id: 6, description: 'Compilation Error' },
};

const verdict = (code, index) => {
  if (code.includes('COMPILE_ERROR')) return 6;
  if (code.includes('FAIL_ALL')) return 4;
  if (code.includes('PASS_FIRST')) return index === 0 ? 3 : 4;
  return 3;
};

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

http
  .createServer((req, res) => {
    if (token && req.headers['x-auth-token'] !== token) return send(res, 401, { error: 'Authentication failed' });
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/submissions/batch') return send(res, 404, { error: 'not found' });

    if (req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const { submissions = [] } = JSON.parse(raw || '{}');
        if (submissions.length > 20) return send(res, 422, { error: 'batch too large' });
        const out = submissions.map((s, i) => {
          const id = crypto.randomUUID();
          const statusId = verdict(String(s.source_code || ''), i);
          store.set(id, {
            token: id,
            status_id: statusId,
            status: STATUS[statusId],
            stdin: s.stdin,
            expected_output: s.expected_output,
            stdout: statusId === 3 ? s.expected_output : statusId === 4 ? 'wrong' : null,
            stderr: null,
            compile_output: statusId === 6 ? 'main.cpp:1: error: mock compile error' : null,
            message: null,
            source_code: s.source_code,
            time: '0.01',
            memory: 1024,
            ready: Date.now() + 300, // results become available after a short delay, like the real thing
          });
          return { token: id };
        });
        send(res, 201, out);
      });
      return;
    }

    if (req.method === 'GET') {
      const tokens = (url.searchParams.get('tokens') || '').split(',').filter(Boolean);
      const submissions = tokens.map((t) => {
        const s = store.get(t);
        if (!s) return null;
        if (Date.now() < s.ready) return { token: t, status_id: 2, status: { id: 2, description: 'Processing' } };
        const { ready: _ready, ...rest } = s;
        const out = { ...rest };
        for (const f of ['stdin', 'expected_output', 'stdout', 'stderr', 'compile_output', 'message', 'source_code']) out[f] = b64(out[f]);
        return out;
      });
      return send(res, 200, { submissions });
    }
    send(res, 405, { error: 'method not allowed' });
  })
  .listen(port, () => console.log(`Mock Judge0 listening on ${port}`));
