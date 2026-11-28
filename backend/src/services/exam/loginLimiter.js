// Counts failed exam logins per IP and per roll number.
// Uses Redis when it is connected, otherwise an in-memory fixed window (single host process).
const redisClient = require('../../config/redis');

const memory = new Map(); // key -> { count, resetAt }
setInterval(() => {
  const now = Date.now();
  for (const [key, v] of memory) if (v.resetAt <= now) memory.delete(key);
}, 60000).unref();

const LIMITS = {
  ip: { limit: 30, windowSec: 300 },
  roll: { limit: 10, windowSec: 300 },
};

const memoryCount = (key, windowSec, increment) => {
  const now = Date.now();
  let entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowSec * 1000 };
    memory.set(key, entry);
  }
  if (increment) entry.count++;
  return { count: entry.count, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
};

const count = async (key, windowSec, increment) => {
  if (redisClient.isReady) {
    try {
      if (!increment) {
        const [value, ttl] = await Promise.all([redisClient.get(key), redisClient.ttl(key)]);
        return { count: Number(value) || 0, retryAfter: Math.max(1, ttl) };
      }
      const value = await redisClient.incr(key);
      if (value === 1) await redisClient.expire(key, windowSec);
      const ttl = await redisClient.ttl(key);
      return { count: value, retryAfter: Math.max(1, ttl) };
    } catch {
      // Fall through to memory.
    }
  }
  return memoryCount(key, windowSec, increment);
};

const keys = (ip, roll) => [
  { key: `exam:login:ip:${ip}`, ...LIMITS.ip },
  { key: `exam:login:roll:${roll}`, ...LIMITS.roll },
];

// Returns seconds to wait if either limit is exceeded, else 0.
const blockedFor = async (ip, roll) => {
  for (const { key, limit, windowSec } of keys(ip, roll)) {
    const { count: n, retryAfter } = await count(key, windowSec, false);
    if (n >= limit) return retryAfter;
  }
  return 0;
};

const recordFailure = async (ip, roll) => {
  for (const { key, windowSec } of keys(ip, roll)) await count(key, windowSec, true);
};

module.exports = { blockedFor, recordFailure, LIMITS };
