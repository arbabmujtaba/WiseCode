// Live monitor WebSocket for exam hosts: ws(s)://<host>/api/exam/live?examId=<id>
// Server -> client only. Message shapes are documented in docs/exam-api.md.
const mongoose = require('mongoose');
const WebSocket = require('ws');
const Exam = require('../../models/Exam');
const { authenticateToken } = require('../../middleware/auth');
const { env, isAllowedOrigin } = require('../../config/env');
const { parseCookies, rejectUpgrade } = require('../../utils/ws');
const { parseCidrs, ipAllowed, clientIp } = require('./network');

const wss = new WebSocket.WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
const subscribers = new Map(); // examId -> Set<WebSocket>
const hostList = env.exam.hostCidrs.length ? parseCidrs(env.exam.hostCidrs) : null;

// The exam UI is served by this same server, so same-origin requests must be accepted.
const originOk = (req) => {
  const origin = req.headers.origin;
  if (!origin || isAllowedOrigin(origin)) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
};

const handleUpgrade = async (req, socket, head) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (!originOk(req)) return rejectUpgrade(socket, 403, 'Forbidden origin');
    if (hostList && !ipAllowed(hostList, clientIp(req, env.exam.trustProxy))) {
      return rejectUpgrade(socket, 403, 'Host network not allowed');
    }

    let user;
    try {
      user = await authenticateToken(parseCookies(req.headers.cookie).token);
    } catch {
      return rejectUpgrade(socket, 401, 'Unauthorized');
    }
    if (user.role !== 'admin') return rejectUpgrade(socket, 403, 'Admin access required');

    const examId = url.searchParams.get('examId');
    if (!mongoose.isValidObjectId(examId)) return rejectUpgrade(socket, 400, 'Invalid exam id');
    if (!(await Exam.exists({ _id: examId }))) return rejectUpgrade(socket, 404, 'Exam not found');

    wss.handleUpgrade(req, socket, head, (client) => {
      if (!subscribers.has(examId)) subscribers.set(examId, new Set());
      subscribers.get(examId).add(client);
      client.isAlive = true;
      client.on('pong', () => (client.isAlive = true));
      client.on('message', () => {}); // clients don't send anything
      client.on('close', () => {
        const set = subscribers.get(examId);
        set?.delete(client);
        if (set && !set.size) subscribers.delete(examId);
      });
      client.send(JSON.stringify({ type: 'hello', examId, serverTime: new Date().toISOString() }));
    });
  } catch (err) {
    console.error('Exam live upgrade failed:', err.message);
    rejectUpgrade(socket, 500, 'Internal Server Error');
  }
};

const publish = (examId, message) => {
  const set = subscribers.get(String(examId));
  if (!set?.size) return;
  const data = JSON.stringify(message);
  for (const client of set) if (client.readyState === WebSocket.OPEN) client.send(data);
};

const hasSubscribers = (examId) => Boolean(subscribers.get(String(examId))?.size);

setInterval(() => {
  for (const client of wss.clients) {
    if (!client.isAlive) {
      client.terminate();
      continue;
    }
    client.isAlive = false;
    client.ping();
  }
}, 30000).unref();

module.exports = { handleUpgrade, publish, hasSubscribers };
