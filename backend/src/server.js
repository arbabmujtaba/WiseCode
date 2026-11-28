// Entry point: connect to MongoDB and Redis, then start HTTP + voice WebSocket server.
const { env, assertRequiredEnv } = require('./config/env');
const connectDB = require('./config/db');
const redisClient = require('./config/redis');
const app = require('./app');
const { attachVoiceServer } = require('./services/ai/voiceProxy');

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

    const server = app.listen(env.port, () => console.log(`Server listening on port ${env.port}`));
    attachVoiceServer(server); // ws://<host>/api/ai/live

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
