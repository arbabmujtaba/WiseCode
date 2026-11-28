// /api/discover: live coding contests, tech news and developer jobs for the home page.
// Public (no sign-in needed) and served from an in-memory cache, so it is cheap to call.
const express = require('express');
const { getContests, getNews, getJobs } = require('../services/discover');

const router = express.Router();

const serve = (load) => async (req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=300');
    res.json(await load());
  } catch (err) {
    console.error('Discover failed:', err.message);
    res.status(502).json({ message: 'Could not load this right now. Please try again in a minute.' });
  }
};

router.get('/contests', serve(getContests));
router.get('/news', serve(getNews));
router.get('/jobs', serve(getJobs));

module.exports = router;
