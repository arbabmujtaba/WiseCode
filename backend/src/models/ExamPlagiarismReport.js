const mongoose = require('mongoose');

const { Schema } = mongoose;

const examPlagiarismReportSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: 'exam', required: true, index: true },
    threshold: { type: Number, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'user' },
    questions: [
      {
        _id: false,
        problemId: { type: Schema.Types.ObjectId, ref: 'problem' },
        title: String,
        compared: Number,
        skipped: Number,
      },
    ],
    pairs: [
      {
        _id: false,
        problemId: { type: Schema.Types.ObjectId, ref: 'problem' },
        attemptA: { type: Schema.Types.ObjectId, ref: 'examAttempt' },
        attemptB: { type: Schema.Types.ObjectId, ref: 'examAttempt' },
        similarity: Number,
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model('examPlagiarismReport', examPlagiarismReportSchema);
