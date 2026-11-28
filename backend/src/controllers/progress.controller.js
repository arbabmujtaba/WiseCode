const { evaluateProgress, setDailyGoal } = require('../services/achievements');
const { sendError } = require('../utils/httpError');

// GET /progress — streak, daily goal, badges, milestone and a motivational message.
// Also awards badges the user has qualified for since the last check.
const getProgress = async (req, res) => {
  try {
    res.status(200).json(await evaluateProgress(req.result, { timezone: req.get('x-timezone') }));
  } catch (err) {
    sendError(res, err);
  }
};

// PUT /progress/goal { target } — problems to solve per day (1-10).
const updateGoal = async (req, res) => {
  try {
    await setDailyGoal(req.result._id, req.body?.target);
    res.status(200).json(await evaluateProgress(req.result, { timezone: req.get('x-timezone') }));
  } catch (err) {
    sendError(res, err);
  }
};

module.exports = { getProgress, updateGoal };
