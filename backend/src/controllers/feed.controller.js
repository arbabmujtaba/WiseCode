const mongoose = require('mongoose');
const Post = require('../models/Post');
const { POST_TYPES, MAX_COMMENTS } = require('../models/Post');
const Problem = require('../models/Problem');
const Submission = require('../models/Submission');
const User = require('../models/User');
const { BADGE_BY_KEY, hasBadge, currentStreak, safeEvaluate } = require('../services/achievements');
const { httpError, sendError } = require('../utils/httpError');

const PAGE_SIZE = 15;
const PREVIEW_COMMENTS = 3;
const MAX_TEXT = 1000;
const MAX_COMMENT = 500;

const { ObjectId } = mongoose.Types;
const oid = (v) => new ObjectId(String(v));
const sameId = (a, b) => !!a && !!b && String(a) === String(b);

// Only a display name is ever exposed; never email or role.
const publicAuthor = (u) =>
  u && u._id
    ? {
        _id: u._id,
        name: [u.firstName, u.lastName ? `${u.lastName[0]}.` : ''].filter(Boolean).join(' '),
        initials: `${u.firstName?.[0] || ''}${u.lastName?.[0] || ''}`.toUpperCase() || '?',
      }
    : null;

const publicBadge = (key) => {
  const b = BADGE_BY_KEY.get(key);
  return b ? { key: b.key, name: b.name, description: b.description, icon: b.icon, tier: b.tier } : null;
};

const canModerate = (viewer, authorId) => sameId(viewer._id, authorId) || viewer.role === 'admin';

const serializeComment = (c, viewer, postAuthorId) => ({
  _id: c._id,
  text: c.text,
  createdAt: c.createdAt,
  author: publicAuthor(c.author),
  canDelete: canModerate(viewer, c.author?._id || c.author) || canModerate(viewer, postAuthorId),
});

// Loads posts with counts computed in the database, so likes and comments are never shipped in full.
const loadPosts = async (match, viewer, { limit = PAGE_SIZE, commentLimit = PREVIEW_COMMENTS } = {}) => {
  const viewerId = oid(viewer._id);
  const docs = await Post.aggregate([
    { $match: match },
    { $sort: { _id: -1 } },
    { $limit: limit },
    {
      $addFields: {
        likeCount: { $size: '$likes' },
        liked: { $in: [viewerId, '$likes'] },
        commentCount: { $size: '$comments' },
        comments: { $slice: ['$comments', -commentLimit] },
        participantCount: { $size: '$participants' },
        joined: { $in: [viewerId, '$participants'] },
        problemRef: '$problem',
      },
    },
    { $project: { likes: 0 } },
  ]);

  await Post.populate(docs, [
    { path: 'author', select: 'firstName lastName' },
    { path: 'problem', select: 'title difficulty tags' },
    { path: 'comments.author', select: 'firstName lastName' },
  ]);

  // How many challenge takers have solved the problem (one query per challenge on the page).
  const solvedCounts = await Promise.all(
    docs.map((p) =>
      p.type === 'challenge' && p.problem && p.participants.length
        ? User.countDocuments({ _id: { $in: p.participants }, problemSolved: p.problem._id })
        : 0
    )
  );

  const solvedSet = new Set((viewer.problemSolved || []).map(String));
  return docs.map((p, i) => ({
    _id: p._id,
    type: p.type,
    text: p.text,
    createdAt: p.createdAt,
    author: publicAuthor(p.author),
    mine: sameId(p.author?._id, viewer._id),
    canDelete: canModerate(viewer, p.author?._id),
    problem: p.problem ? { _id: p.problem._id, title: p.problem.title, difficulty: p.problem.difficulty, tags: p.problem.tags } : null,
    problemDeleted: !!p.problemRef && !p.problem,
    viewerSolved: !!p.problem && solvedSet.has(String(p.problem._id)),
    ...(p.type === 'solution' ? { code: p.code || '', language: p.language || '' } : {}),
    ...(p.type === 'achievement' ? { badge: publicBadge(p.badge) } : {}),
    ...(p.type === 'streak' ? { streak: p.streak } : {}),
    ...(p.type === 'contest' ? { contest: p.contest } : {}),
    ...(p.type === 'challenge' ? { participantCount: p.participantCount, joined: p.joined, solvedCount: solvedCounts[i] } : {}),
    likeCount: p.likeCount,
    liked: p.liked,
    commentCount: p.commentCount,
    comments: p.comments.map((c) => serializeComment(c, viewer, p.author?._id)),
  }));
};

const loadOne = async (id, viewer, opts) => (await loadPosts({ _id: oid(id) }, viewer, { limit: 1, ...opts }))[0];

// GET /feed?type=&scope=all|mine&cursor=<postId>
const listFeed = async (req, res) => {
  try {
    const { type, scope, cursor } = req.query;
    const match = {};
    if (type && type !== 'all') {
      if (!POST_TYPES.includes(type)) return res.status(400).json({ message: 'Unknown post type' });
      match.type = type;
    }
    if (scope === 'mine') match.author = oid(req.result._id);
    if (cursor) {
      if (!mongoose.isValidObjectId(cursor)) return res.status(400).json({ message: 'Invalid cursor' });
      match._id = { $lt: oid(cursor) };
    }
    const posts = await loadPosts(match, req.result, { limit: PAGE_SIZE + 1 });
    const hasMore = posts.length > PAGE_SIZE;
    const page = posts.slice(0, PAGE_SIZE);
    res.status(200).json({ posts: page, nextCursor: hasMore ? page[page.length - 1]._id : null });
  } catch (err) {
    sendError(res, err);
  }
};

// GET /feed/:id — one post with all comments.
const getPost = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid post id' });
    const post = await loadOne(req.params.id, req.result, { commentLimit: MAX_COMMENTS });
    if (!post) return res.status(404).json({ message: 'Post not found' });
    res.status(200).json(post);
  } catch (err) {
    sendError(res, err);
  }
};

const cleanText = (v, max, { required = false, label = 'Text' } = {}) => {
  const text = typeof v === 'string' ? v.trim() : '';
  if (required && !text) throw httpError(400, `${label} is required`);
  if (text.length > max) throw httpError(400, `${label} must be at most ${max} characters`);
  return text;
};

const optionalInt = (v, { min, max, label }) => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw httpError(400, `${label} must be a whole number from ${min} to ${max}`);
  return n;
};

const requireProblem = async (problemId) => {
  if (!mongoose.isValidObjectId(problemId)) throw httpError(400, 'Choose a problem');
  if (!(await Problem.exists({ _id: problemId }))) throw httpError(404, 'Problem not found');
  return problemId;
};

// Builds a validated post document for each type. Anything the server can verify, it does.
const BUILDERS = {
  general: async (body) => ({ text: cleanText(body.text, MAX_TEXT, { required: true, label: 'Post' }) }),

  solution: async (body, user) => {
    const problem = await requireProblem(body.problemId);
    if (!user.problemSolved.some((id) => sameId(id, problem))) {
      throw httpError(403, 'You can only share solutions to problems you have solved');
    }
    const post = { text: cleanText(body.text, MAX_TEXT), problem };
    if (body.includeCode !== false) {
      const sub = await Submission.findOne({ userId: user._id, problemId: problem, status: 'accepted' })
        .sort({ createdAt: -1 })
        .select('code language')
        .lean();
      if (sub) Object.assign(post, { code: sub.code.slice(0, 20000), language: sub.language });
    }
    return post;
  },

  challenge: async (body) => ({
    text: cleanText(body.text, MAX_TEXT),
    problem: await requireProblem(body.problemId),
  }),

  achievement: async (body, user) => {
    const key = String(body.badge || '');
    if (!BADGE_BY_KEY.has(key)) throw httpError(400, 'Unknown badge');
    if (!(await hasBadge(user._id, key))) throw httpError(403, 'You have not earned this badge yet');
    return { text: cleanText(body.text, MAX_TEXT), badge: key };
  },

  streak: async (body, user, req) => {
    const days = await currentStreak(user, req.get('x-timezone'));
    if (days < 1) throw httpError(400, 'Make a submission today to start a streak first');
    return { text: cleanText(body.text, MAX_TEXT), streak: days };
  },

  contest: async (body) => {
    const c = body.contest || {};
    const contest = {
      name: cleanText(c.name, 80, { required: true, label: 'Contest name' }),
      platform: cleanText(c.platform, 40) || undefined,
      rank: optionalInt(c.rank, { min: 1, max: 10000000, label: 'Rank' }),
      solved: optionalInt(c.solved, { min: 0, max: 50, label: 'Solved' }),
      total: optionalInt(c.total, { min: 1, max: 50, label: 'Total problems' }),
    };
    if (contest.solved != null && contest.total != null && contest.solved > contest.total) {
      throw httpError(400, 'Solved cannot be more than the total');
    }
    return { text: cleanText(body.text, MAX_TEXT), contest };
  },
};

// POST /feed { type, text, problemId?, includeCode?, badge?, contest? }
const createPost = async (req, res) => {
  try {
    const body = req.body || {};
    const build = BUILDERS[body.type];
    if (!build) return res.status(400).json({ message: 'Unknown post type' });
    const data = await build(body, req.result, req);
    const created = await Post.create({ ...data, type: body.type, author: req.result._id });
    const [post, progress] = await Promise.all([
      loadOne(created._id, req.result),
      safeEvaluate(req.result, { timezone: req.get('x-timezone') }),
    ]);
    res.status(201).json({ post, progress });
  } catch (err) {
    sendError(res, err, 400);
  }
};

const findPostOr404 = async (id, select) => {
  if (!mongoose.isValidObjectId(id)) throw httpError(400, 'Invalid post id');
  const post = await Post.findById(id).select(select);
  if (!post) throw httpError(404, 'Post not found');
  return post;
};

// DELETE /feed/:id — author or admin.
const deletePost = async (req, res) => {
  try {
    const post = await findPostOr404(req.params.id, 'author');
    if (!canModerate(req.result, post.author)) return res.status(403).json({ message: 'You can only delete your own posts' });
    await post.deleteOne();
    res.status(200).json({ message: 'Post deleted' });
  } catch (err) {
    sendError(res, err);
  }
};

// POST /feed/:id/like — toggles the viewer's like.
const toggleLike = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid post id' });
    const uid = req.result._id;
    let liked = true;
    let post = await Post.findOneAndUpdate({ _id: req.params.id, likes: { $ne: uid } }, { $addToSet: { likes: uid } }, { new: true }).select('likes');
    if (!post) {
      liked = false;
      post = await Post.findOneAndUpdate({ _id: req.params.id }, { $pull: { likes: uid } }, { new: true }).select('likes');
      if (!post) return res.status(404).json({ message: 'Post not found' });
    }
    res.status(200).json({ liked, likeCount: post.likes.length });
  } catch (err) {
    sendError(res, err);
  }
};

// POST /feed/:id/comments { text }
const addComment = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid post id' });
    const text = cleanText(req.body?.text, MAX_COMMENT, { required: true, label: 'Comment' });
    const comment = { _id: new ObjectId(), author: req.result._id, text, createdAt: new Date(), updatedAt: new Date() };
    // The array-index condition caps comments per post without a read-modify-write race.
    const result = await Post.updateOne(
      { _id: req.params.id, [`comments.${MAX_COMMENTS - 1}`]: { $exists: false } },
      { $push: { comments: comment } }
    );
    if (!result.modifiedCount) {
      if (!(await Post.exists({ _id: req.params.id }))) return res.status(404).json({ message: 'Post not found' });
      return res.status(409).json({ message: 'This post has reached the comment limit' });
    }
    const post = await Post.findById(req.params.id).select('author').lean();
    res.status(201).json({
      comment: serializeComment({ ...comment, author: req.result }, req.result, post?.author),
    });
  } catch (err) {
    sendError(res, err, 400);
  }
};

// DELETE /feed/:id/comments/:commentId — comment author, post author or admin.
const deleteComment = async (req, res) => {
  try {
    const { commentId } = req.params;
    if (!mongoose.isValidObjectId(commentId)) return res.status(400).json({ message: 'Invalid comment id' });
    const post = await findPostOr404(req.params.id, 'author comments._id comments.author');
    const comment = post.comments.id(commentId);
    if (!comment) return res.status(404).json({ message: 'Comment not found' });
    if (!canModerate(req.result, comment.author) && !canModerate(req.result, post.author)) {
      return res.status(403).json({ message: 'You cannot delete this comment' });
    }
    await Post.updateOne({ _id: post._id }, { $pull: { comments: { _id: comment._id } } });
    res.status(200).json({ message: 'Comment deleted' });
  } catch (err) {
    sendError(res, err);
  }
};

// POST /feed/:id/join — accept a challenge.
const joinChallenge = async (req, res) => {
  try {
    const post = await findPostOr404(req.params.id, 'type author problem');
    if (post.type !== 'challenge') return res.status(400).json({ message: 'Only challenges can be joined' });
    if (sameId(post.author, req.result._id)) return res.status(400).json({ message: 'You created this challenge' });
    const updated = await Post.findByIdAndUpdate(post._id, { $addToSet: { participants: req.result._id } }, { new: true }).select('participants');
    res.status(200).json({ joined: true, participantCount: updated.participants.length, problemId: post.problem });
  } catch (err) {
    sendError(res, err);
  }
};

const PERIODS = { week: 7, month: 30 };

// GET /feed/leaderboard?period=week|month|all — top solvers and the viewer's rank.
const leaderboard = async (req, res) => {
  try {
    const period = PERIODS[req.query.period] ? req.query.period : req.query.period === 'all' ? 'all' : 'week';
    let rows;
    if (period === 'all') {
      rows = await User.aggregate([
        { $project: { solved: { $size: { $ifNull: ['$problemSolved', []] } } } },
        { $match: { solved: { $gt: 0 } } },
        { $sort: { solved: -1, _id: 1 } },
      ]);
    } else {
      const since = new Date(Date.now() - PERIODS[period] * 24 * 60 * 60 * 1000);
      rows = await Submission.aggregate([
        { $match: { status: 'accepted', createdAt: { $gte: since } } },
        { $group: { _id: '$userId', problems: { $addToSet: '$problemId' } } },
        { $project: { solved: { $size: '$problems' } } },
        { $sort: { solved: -1, _id: 1 } },
      ]);
    }

    const top = rows.slice(0, 10);
    const users = await User.find({ _id: { $in: top.map((r) => r._id) } }).select('firstName lastName').lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));
    const viewerIndex = rows.findIndex((r) => sameId(r._id, req.result._id));

    res.status(200).json({
      period,
      leaders: top
        .filter((r) => byId.has(String(r._id)))
        .map((r, i) => ({ rank: i + 1, solved: r.solved, user: publicAuthor(byId.get(String(r._id))), me: sameId(r._id, req.result._id) })),
      me: viewerIndex === -1 ? { rank: null, solved: 0 } : { rank: viewerIndex + 1, solved: rows[viewerIndex].solved },
    });
  } catch (err) {
    sendError(res, err);
  }
};

module.exports = { listFeed, getPost, createPost, deletePost, toggleLike, addComment, deleteComment, joinChallenge, leaderboard };
