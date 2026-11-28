// Entry point: connect to MongoDB and Redis, then start HTTP + WebSocket servers.
const { env, assertRequiredEnv } = require('./config/env');
const connectDB = require('./config/db');
const redisClient = require('./config/redis');
const app = require('./app');
const { rejectUpgrade } = require('./utils/ws');

// WebSocket endpoints, routed by path. Voice needs the internet, so exam mode uses the live monitor instead.
const upgradeRoutes = () => {
  const routes = new Map();
  if (env.exam.enabled) routes.set('/api/exam/live', require('./services/exam/live').handleUpgrade);
  if (!env.isExamMode) routes.set('/api/ai/live', require('./services/ai/voiceProxy').createVoiceUpgradeHandler());
  return routes;
};

const start = async () => {
  try {
    assertRequiredEnv();
    await connectDB();
    console.log('DB connected');

    // Redis only holds the logout block list, so don't let it block startup.
    // The client keeps retrying in the background until it connects.
    redisClient
      .connect()
      .then(() => console.log('Redis connected'))
      .catch((err) => console.error('Redis connect failed:', err.message));

    const server = app.listen(env.port, () => console.log(`Server listening on port ${env.port} (${env.appMode} mode)`));
    const routes = upgradeRoutes();
    server.on('upgrade', (req, socket, head) => {
      const { pathname } = new URL(req.url, 'http://localhost');
      const handler = routes.get(pathname);
      if (!handler) return rejectUpgrade(socket, 404, 'Not Found');
      handler(req, socket, head);
    });

    if (env.exam.enabled) {
      const judging = require('./services/exam/judging');
      const sweeper = require('./services/exam/sweeper');
      const recovered = await judging.recoverPending();
      if (recovered) console.log(`Exams: re-judging ${recovered} pending submission(s)`);
      sweeper.start();
      console.log(`Exams enabled: Judge0 at ${env.judge0.url || 'RapidAPI'}, ${env.exam.judgeConcurrency} concurrent judge job(s)`);
    }

    const shutdown = (signal) => {
      console.log(`${signal} received, shutting down`);
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(1), 10000).unref();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error('Startup failed:', err.message);
    process.exit(1);
  }
};

start();
