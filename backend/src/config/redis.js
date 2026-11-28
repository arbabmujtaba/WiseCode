const { createClient } = require('redis');
const { env } = require('./env');

// Stores revoked session tokens (logout block list).
const connection = env.redis.url
  ? { url: env.redis.url }
  : {
      username: env.redis.username,
      password: env.redis.password,
      socket: { host: env.redis.host, port: env.redis.port },
    };

const redisClient = createClient({
  ...connection,
  // Fail fast while disconnected instead of queueing commands (which would hang requests).
  disableOfflineQueue: true,
});

redisClient.on('error', (err) => console.error('Redis error:', err.message));

module.exports = redisClient;
