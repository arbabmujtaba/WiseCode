const express = require('express');
const { getProgress, updateGoal } = require('../controllers/progress.controller');
const { requireUser } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireUser, getProgress);
router.put('/goal', requireUser, updateGoal);

module.exports = router;
