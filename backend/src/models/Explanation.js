const mongoose = require('mongoose');
const { Schema } = mongoose;

const VERDICTS = ['ready', 'almost', 'rethink', 'unclear'];

// A student's explanation of their approach (spoken or typed) and the AI's evaluation.
// Audio is never stored, only the transcript.
const explanationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'user', required: true },
    problemId: { type: Schema.Types.ObjectId, ref: 'problem', required: true },
    mode: { type: String, enum: ['voice', 'text'], required: true },
    durationSec: { type: Number, default: 0 },
    transcript: { type: String, default: '' },
    verdict: { type: String, enum: VERDICTS, required: true },
    score: { type: Number, min: 0, max: 100, default: 0 },
    feedback: {
      summary: { type: String, default: '' },
      strengths: [String],
      gaps: [String],
      edgeCases: [String],
      complexity: {
        time: { type: String, default: '' },
        space: { type: String, default: '' },
        assessment: { type: String, default: '' },
      },
      nextStep: { type: String, default: '' },
    },
  },
  { timestamps: true }
);

explanationSchema.index({ userId: 1, problemId: 1, createdAt: -1 });

const Explanation = mongoose.model('explanation', explanationSchema);

module.exports = Explanation;
module.exports.VERDICTS = VERDICTS;
