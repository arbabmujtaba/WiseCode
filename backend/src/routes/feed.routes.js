const express = require('express');
const {
  listFeed,
  getPost,
  createPost,
  deletePost,
  toggleLike,
  addComment,
  deleteComment,
  joinChallenge,
  leaderboard,
} = require('../controllers/feed.controller');
const { requireUser } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');

const router = express.Router();

const postLimit = rateLimit({ name: 'post', limit: 20, windowSec: 3600, message: 'You are posting a lot. Try again in a little while.' });
const commentLimit = rateLimit({ name: 'comment', limit: 60, windowSec: 3600, message: 'Too many comments. Try again in a little while.' });

router.get('/', requireUser, listFeed);
router.get('/leaderboard', requireUser, leaderboard);
router.post('/', requireUser, postLimit, createPost);
router.get('/:id', requireUser, getPost);
router.delete('/:id', requireUser, deletePost);
router.post('/:id/like', requireUser, toggleLike);
router.post('/:id/comments', requireUser, commentLimit, addComment);
router.delete('/:id/comments/:commentId', requireUser, deleteComment);
router.post('/:id/join', requireUser, joinChallenge);

module.exports = router;
