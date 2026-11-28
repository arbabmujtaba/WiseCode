// FIFO concurrency limiter in front of Judge0, so an end-of-exam burst can't overload it.
// Requests wait their turn; when the waiting line is full they are rejected with 503 (never dropped silently).
const { examError } = require('./errors');

const createQueue = ({ concurrency = 4, maxWaiting = 1000 } = {}) => {
  let active = 0;
  const waiting = [];

  const next = () => {
    while (active < concurrency && waiting.length) {
      const job = waiting.shift();
      active++;
      const startedAt = Date.now();
      Promise.resolve()
        .then(job.fn)
        .then(
          (value) => job.resolve({ value, queuedMs: startedAt - job.enqueuedAt }),
          (err) => job.reject(err)
        )
        .finally(() => {
          active--;
          next();
        });
    }
  };

  // Resolves with { value, queuedMs }.
  const run = (fn) => {
    if (waiting.length >= maxWaiting) {
      return Promise.reject(
        examError(503, 'JUDGE_QUEUE_FULL', 'The code runner is very busy. Please wait a few seconds and try again.')
      );
    }
    return new Promise((resolve, reject) => {
      waiting.push({ fn, resolve, reject, enqueuedAt: Date.now() });
      next();
    });
  };

  const stats = () => ({ active, waiting: waiting.length, concurrency });

  return { run, stats };
};

module.exports = { createQueue };
