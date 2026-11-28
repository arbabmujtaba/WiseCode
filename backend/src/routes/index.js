const express = require('express');
const { env } = require('../config/env');

const router = express.Router();

// Features that need the internet (or would help students cheat) are switched off in exam mode.
const disabledInExamMode = (req, res) =>
  res.status(404).json({ code: 'DISABLED_IN_EXAM_MODE', message: 'This feature is not available in exam mode.' });

router.use('/user', require('./auth.routes'));
router.use('/problem', require('./problem.routes'));
router.use('/submission', require('./submission.routes'));
if (env.isExamMode) {
  router.use(['/ai', '/video', '/feed', '/discover'], disabledInExamMode);
} else {
  router.use('/ai', require('./ai.routes'));
  router.use('/video', require('./video.routes'));
  router.use('/feed', require('./feed.routes'));
  router.use('/discover', require('./discover.routes'));
}
router.use('/progress', require('./progress.routes'));
router.use('/exam', require('./exam.routes'));

module.exports = router;
