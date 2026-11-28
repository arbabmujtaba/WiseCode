// Central place for configuration read from the environment.
require('dotenv').config();

const list = (value, fallback) =>
  (value || fallback)
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

const REQUIRED = ['DB_CONNECT_STRING', 'JWT_KEY'];

const bool = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
};
const num = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// APP_MODE=exam turns the server into a LAN-only exam host (see docs/exam-setup.md).
const appMode = process.env.APP_MODE === 'exam' ? 'exam' : 'online';
const isExamMode = appMode === 'exam';
const isProduction = process.env.NODE_ENV === 'production';

// Private (RFC 1918), loopback and link-local ranges: the default exam allow-list.
const PRIVATE_CIDRS = '10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.0/8,169.254.0.0/16,::1/128,fc00::/7,fe80::/10';

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction,
  appMode,
  isExamMode,
  port: Number(process.env.PORT) || 3000,
  // Render sets RENDER_EXTERNAL_URL; allow it so the single-service deploy works without extra config.
  frontendOrigins: [
    ...list(process.env.FRONTEND_URLS, 'http://localhost:5173,http://127.0.0.1:5173'),
    ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL.replace(/\/$/, '')] : []),
  ],

  mongoUri: process.env.DB_CONNECT_STRING,
  jwtKey: process.env.JWT_KEY,
  cookieSameSite: process.env.COOKIE_SAMESITE || 'lax',
  // Exam mode runs over plain HTTP on the LAN, where Secure cookies would never be sent.
  cookieSecure: bool(process.env.COOKIE_SECURE, isExamMode ? false : isProduction),

  redis: {
    // REDIS_URL (e.g. Render Key Value: redis://red-xxxx:6379) takes precedence over host/port/password.
    url: process.env.REDIS_URL,
    username: process.env.REDIS_USERNAME || 'default',
    password: process.env.REDIS_PASS,
    host: process.env.REDIS_HOST || 'localhost',
    port: Number(process.env.REDIS_PORT) || 6379,
  },

  judge0Key: process.env.JUDGE0_KEY,
  judge0: {
    // Set JUDGE0_URL for a self-hosted Judge0 (e.g. http://judge0-server:2358). Unset = RapidAPI.
    url: (process.env.JUDGE0_URL || '').replace(/\/$/, ''),
    authToken: process.env.JUDGE0_AUTH_TOKEN,
    maxWaitMs: num(process.env.JUDGE0_MAX_WAIT_MS, 30000),
    batchSize: num(process.env.JUDGE0_BATCH_SIZE, 20),
  },

  // Exams also run inside the normal online app (verified by roll number + access code).
  // APP_MODE=exam is the stricter LAN-only deployment.
  exam: {
    enabled: isExamMode || bool(process.env.EXAM_ENABLED, true),
    allowedCidrs: list(process.env.EXAM_ALLOWED_CIDRS, isExamMode ? PRIVATE_CIDRS : '0.0.0.0/0,::/0'),
    hostCidrs: list(process.env.EXAM_HOST_CIDRS, ''),
    // Render (and similar hosts) put the real client address in X-Forwarded-For.
    trustProxy: bool(process.env.EXAM_TRUST_PROXY, Boolean(process.env.RENDER)),
    // Off online: students behind one campus NAT would otherwise share an address.
    oneCandidatePerIp: bool(process.env.EXAM_ONE_CANDIDATE_PER_IP, isExamMode),
    judgeConcurrency: num(process.env.EXAM_JUDGE_CONCURRENCY, 4),
    judgeMaxQueue: num(process.env.EXAM_JUDGE_MAX_QUEUE, 1000),
    maxSubmissionsPerQuestion: num(process.env.EXAM_MAX_SUBMISSIONS_PER_QUESTION, 25),
    heartbeatIntervalMs: num(process.env.EXAM_HEARTBEAT_MS, 10000),
    disconnectAfterMs: num(process.env.EXAM_DISCONNECT_MS, 30000),
    sweepIntervalMs: num(process.env.EXAM_SWEEP_MS, 5000),
    flagEventThreshold: num(process.env.EXAM_FLAG_EVENTS, 3),
    plagiarismThreshold: Math.min(1, num(process.env.EXAM_PLAGIARISM_THRESHOLD, 0.8)),
    sessionHours: num(process.env.EXAM_SESSION_HOURS, 12),
  },

  gemini: {
    key: process.env.GEMINI_KEY,
    textModels: [process.env.GEMINI_MODEL || 'gemini-3.5-flash', ...list(process.env.GEMINI_FALLBACK_MODEL, 'gemini-flash-latest')],
    textTimeoutMs: Number(process.env.GEMINI_TIMEOUT_MS) || 45000,
    liveModels: [
      process.env.GEMINI_LIVE_MODEL || 'gemini-3.1-flash-live-preview',
      ...list(process.env.GEMINI_LIVE_FALLBACK_MODEL, 'gemini-2.5-flash-native-audio-latest'),
    ],
    voiceMaxMs: (Number(process.env.VOICE_MAX_MINUTES) || 15) * 60 * 1000,
  },

  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  },
};

// De-duplicate model fallbacks while keeping order.
env.gemini.textModels = [...new Set(env.gemini.textModels)];
env.gemini.liveModels = [...new Set(env.gemini.liveModels)];

const assertRequiredEnv = () => {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (!process.env.REDIS_URL && !process.env.REDIS_PASS) missing.push('REDIS_URL or REDIS_PASS');
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
};

const isAllowedOrigin = (origin) => !origin || env.frontendOrigins.includes(origin);

module.exports = { env, assertRequiredEnv, isAllowedOrigin };
