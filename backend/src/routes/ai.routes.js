const express = require('express');
const { chat, explain, listExplanations, hint } = require('../controllers/ai.controller');
const { requireUser } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');

const router = express.Router();

// Spoken explanations arrive as raw WAV (up to ~3 minutes of 16 kHz mono PCM16 ≈ 5.8 MB).
const wavBody = express.raw({ type: ['audio/wav', 'audio/x-wav', 'audio/wave'], limit: '7mb' });

router.post('/chat', requireUser, chat);
router.post(
  '/explain',
  requireUser,
  rateLimit({ name: 'explain', limit: 20, windowSec: 3600, message: 'You have used all approach reviews for this hour. Try again later.' }),
  wavBody,
  explain
);
router.get('/explanations/:problemId', requireUser, listExplanations);
router.post(
  '/hint',
  requireUser,
  rateLimit({ name: 'hint', limit: 40, windowSec: 3600, message: 'Hint limit reached for this hour. Try the AI tutor chat or come back later.' }),
  hint
);
// The real-time voice tutor is a WebSocket at /ai/live (see services/ai/voiceProxy.js).

module.exports = router;
