const redisClient = require('../config/redis');

// Fixed-window, per-user request limit stored in Redis. Use after requireUser.
// Like the auth block-list check, it is skipped while Redis is unavailable.
const rateLimit =
  ({ name, limit, windowSec, message = 'Too many requests. Please slow down and try again shortly.' }) =>
  async (req, res, next) => {
    if (!redisClient.isReady) return next();
    const key = `rl:${name}:${req.result?._id || req.ip}`;
    try {
      const count = await redisClient.incr(key);
      if (count === 1) await redisClient.expire(key, windowSec);
      if (count > limit) {
        const ttl = await redisClient.ttl(key);
        res.set('Retry-After', String(Math.max(1, ttl)));
        return res.status(429).json({ message });
      }
    } catch (err) {
      console.warn(`Rate limiter (${name}) unavailable:`, err.message);
    }
    next();
  };

module.exports = { rateLimit };
