const mongoose = require('mongoose');

const { Schema } = mongoose;

// A judged (or pending) submission against a question's hidden test cases.
const examSubmissionSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: 'exam', required: true },
    attemptId: { type: Schema.Types.ObjectId, ref: 'examAttempt', required: true },
    candidateId: { type: Schema.Types.ObjectId, ref: 'examCandidate', required: true },
    problemId: { type: Schema.Types.ObjectId, ref: 'problem', required: true },
    language: { type: String, enum: ['c++', 'java', 'javascript'], required: true },
    code: { type: String, required: true },
    kind: { type: String, enum: ['manual', 'auto'], default: 'manual' }, // auto = submitted at finish
    status: { type: String, enum: ['pending', 'accepted', 'wrong', 'error'], default: 'pending' },
    passed: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    score: { type: Number, default: 0 },
    // Per hidden test: verdict only. Inputs/outputs of hidden tests are never stored here.
    results: [
      {
        _id: false,
        statusId: Number,
        status: String,
        time: Number,
        memory: Number,
      },
    ],
    errorMessage: { type: String, default: '' }, // compile errors only
    runnerError: { type: String, default: '' }, // Judge0 unavailable etc.; the submission is retried
    tries: { type: Number, default: 0 },
    judgedAt: Date,
  },
  { timestamps: true }
);

examSubmissionSchema.index({ attemptId: 1, problemId: 1, createdAt: -1 });
examSubmissionSchema.index({ examId: 1, status: 1 });

module.exports = mongoose.model('examSubmission', examSubmissionSchema);
