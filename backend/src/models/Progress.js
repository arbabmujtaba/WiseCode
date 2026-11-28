const mongoose = require('mongoose');
const { Schema } = mongoose;

// Per-user motivation settings and earned badges. Streaks and daily counts are
// derived from submissions (see services/achievements.js), so only state that
// cannot be recomputed lives here.
const progressSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'user',
      required: true,
      unique: true,
    },
    // Problems to solve per day.
    dailyGoal: {
      type: Number,
      min: 1,
      max: 10,
      default: 1,
    },
    // Last IANA time zone reported by the browser; used for day boundaries.
    timezone: {
      type: String,
      default: 'UTC',
    },
    badges: [
      {
        _id: false,
        key: { type: String, required: true },
        earnedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

const Progress = mongoose.model('progress', progressSchema);

module.exports = Progress;
