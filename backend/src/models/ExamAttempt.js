const mongoose = require('mongoose');

const { Schema } = mongoose;

const ATTEMPT_STATUSES = ['not_started', 'in_progress', 'finished'];
const FINISH_REASONS = ['student', 'time_up', 'host_ended'];

// One candidate's sitting of an exam. Created at first login, when questions are assigned.
const examAttemptSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: 'exam', required: true },
    candidateId: { type: Schema.Types.ObjectId, ref: 'examCandidate', required: true },
    status: { type: String, enum: ATTEMPT_STATUSES, default: 'not_started' },

    // Assigned at creation, never changed afterwards.
    questions: [
      {
        _id: false,
        problemId: { type: Schema.Types.ObjectId, ref: 'problem', required: true },
        order: { type: Number, required: true }, // 1-based display order
        points: { type: Number, required: true },
        difficulty: String,
        title: String,
      },
    ],

    boundIp: { type: String, default: null },
    boundAt: Date,
    lastIp: String,

    firstLoginAt: Date,
    lastLoginAt: Date,
    startedAt: Date,
    finishedAt: Date,
    finishReason: { type: String, enum: [...FINISH_REASONS, null], default: null },
    extraMinutes: { type: Number, default: 0 },

    drafts: [
      {
        _id: false,
        problemId: { type: Schema.Types.ObjectId, required: true },
        language: { type: String, required: true },
        code: { type: String, default: '' },
        updatedAt: { type: Date, default: Date.now },
      },
    ],

    // Best judged submission per question.
    best: [
      {
        _id: false,
        problemId: { type: Schema.Types.ObjectId, required: true },
        submissionId: { type: Schema.Types.ObjectId, ref: 'examSubmission' },
        score: { type: Number, default: 0 },
        passed: { type: Number, default: 0 },
        total: { type: Number, default: 0 },
      },
    ],
    totalScore: { type: Number, default: 0 },
    submissionCount: { type: Number, default: 0 },
    judgingPending: { type: Number, default: 0 },

    // Live state from heartbeats.
    lastHeartbeatAt: Date,
    currentProblemId: { type: Schema.Types.ObjectId, default: null },
    focused: { type: Boolean, default: true },
    fullscreen: { type: Boolean, default: false },
    eventCounts: { type: Map, of: Number, default: {} },
    eventTotal: { type: Number, default: 0 },
  },
  { timestamps: true }
);

examAttemptSchema.index({ examId: 1, candidateId: 1 }, { unique: true });
examAttemptSchema.index({ examId: 1, status: 1 });
examAttemptSchema.index({ examId: 1, boundIp: 1 });

module.exports = mongoose.model('examAttempt', examAttemptSchema);
module.exports.ATTEMPT_STATUSES = ATTEMPT_STATUSES;
module.exports.FINISH_REASONS = FINISH_REASONS;
