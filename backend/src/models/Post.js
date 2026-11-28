const mongoose = require('mongoose');
const { Schema } = mongoose;

// Keep in sync with frontend/src/lib/feed.js (POST_TYPES)
const POST_TYPES = ['general', 'solution', 'challenge', 'achievement', 'streak', 'contest'];
const MAX_COMMENTS = 200;

const commentSchema = new Schema(
  {
    author: { type: Schema.Types.ObjectId, ref: 'user', required: true },
    text: { type: String, required: true, maxLength: 500 },
  },
  { timestamps: true }
);

// A social feed entry. Type-specific fields are verified by the server when the post is
// created (a solution must be solved, a badge must be earned, a streak is computed).
const postSchema = new Schema(
  {
    author: { type: Schema.Types.ObjectId, ref: 'user', required: true },
    type: { type: String, enum: POST_TYPES, required: true },
    text: { type: String, default: '', maxLength: 1000 },

    problem: { type: Schema.Types.ObjectId, ref: 'problem' }, // solution, challenge
    code: { type: String, maxLength: 20000 }, // solution
    language: { type: String }, // solution
    badge: { type: String }, // achievement
    streak: { type: Number }, // streak (days)
    contest: {
      // contest (self-reported result from any platform)
      name: String,
      platform: String,
      rank: Number,
      solved: Number,
      total: Number,
    },

    likes: [{ type: Schema.Types.ObjectId, ref: 'user' }],
    comments: [commentSchema],
    participants: [{ type: Schema.Types.ObjectId, ref: 'user' }], // challenge takers
  },
  { timestamps: true }
);

postSchema.index({ type: 1, _id: -1 });
postSchema.index({ author: 1, _id: -1 });

const Post = mongoose.model('post', postSchema);

module.exports = Post;
module.exports.POST_TYPES = POST_TYPES;
module.exports.MAX_COMMENTS = MAX_COMMENTS;
