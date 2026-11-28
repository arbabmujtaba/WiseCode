const mongoose = require('mongoose');

const { Schema } = mongoose;

const EXAM_STATUSES = ['draft', 'open', 'running', 'paused', 'ended'];
const EXAM_LANGUAGES = ['c++', 'java', 'javascript'];

const groupSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    mode: { type: String, enum: ['fixed', 'random'], required: true },
    problemIds: [{ type: Schema.Types.ObjectId, ref: 'problem' }],
    counts: {
      easy: { type: Number, min: 0, max: 50, default: 0 },
      medium: { type: Number, min: 0, max: 50, default: 0 },
      hard: { type: Number, min: 0, max: 50, default: 0 },
    },
  },
  { _id: false }
);

const examSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    instructions: { type: String, default: '', maxlength: 5000 },
    durationMinutes: { type: Number, required: true, min: 1, max: 1440 },
    allowedLanguages: { type: [{ type: String, enum: EXAM_LANGUAGES }], default: EXAM_LANGUAGES },
    showResults: { type: Boolean, default: false },
    pointsByDifficulty: {
      easy: { type: Number, min: 0, max: 1000, default: 10 },
      medium: { type: Number, min: 0, max: 1000, default: 20 },
      hard: { type: Number, min: 0, max: 1000, default: 30 },
    },
    problemPoints: [
      {
        _id: false,
        problemId: { type: Schema.Types.ObjectId, ref: 'problem', required: true },
        points: { type: Number, min: 0, max: 1000, required: true },
      },
    ],
    groups: { type: [groupSchema], default: [] },

    accessCode: { type: String, required: true },
    status: { type: String, enum: EXAM_STATUSES, default: 'draft', index: true },
    openedAt: Date,
    startedAt: Date,
    endsAt: Date, // global deadline; includes pauses and global extensions
    pausedAt: Date,
    totalPausedMs: { type: Number, default: 0 },
    extraMinutes: { type: Number, default: 0 }, // global extensions, for the record
    endedAt: Date,
    endReason: { type: String, enum: ['host', 'time_up', null], default: null },

    createdBy: { type: Schema.Types.ObjectId, ref: 'user', required: true },
  },
  { timestamps: true }
);

examSchema.index({ accessCode: 1, status: 1 });

const Exam = mongoose.model('exam', examSchema);

module.exports = Exam;
module.exports.EXAM_STATUSES = EXAM_STATUSES;
module.exports.EXAM_LANGUAGES = EXAM_LANGUAGES;
