// Exam API errors carry a stable machine-readable `code` (documented in docs/exam-api.md).
const { httpError } = require('../../utils/httpError');

const examError = (status, code, message, extra) => {
  const err = httpError(status, message, { expose: true });
  err.code = code;
  if (extra) err.extra = extra;
  return err;
};

const sendExamError = (res, err) => {
  if (err?.name === 'ValidationError' || err?.name === 'CastError') {
    return res.status(400).json({ code: 'VALIDATION_ERROR', message: err.message });
  }
  const status = err?.statusCode || 500;
  if (status >= 500 && !err.expose) {
    console.error(err);
    return res.status(500).json({ code: 'INTERNAL', message: 'Internal Server Error' });
  }
  res.status(status).json({ code: err.code || (status >= 500 ? 'INTERNAL' : 'ERROR'), message: err.message, ...(err.extra || {}) });
};

// Wraps an async controller so thrown errors become JSON responses.
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    sendExamError(res, err);
  }
};

module.exports = { examError, sendExamError, handle };
