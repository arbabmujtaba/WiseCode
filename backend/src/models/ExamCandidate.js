const mongoose = require('mongoose');

const { Schema } = mongoose;

// A student registered for one exam (imported from the roll list). Not a User account.
const examCandidateSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: 'exam', required: true },
    rollNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    group: { type: String, required: true, trim: true, maxlength: 40 },
    // Incremented on every login, logout and binding reset; older session tokens stop working.
    sessionVersion: { type: Number, default: 0 },
  },
  { timestamps: true }
);

examCandidateSchema.index({ examId: 1, rollNumber: 1 }, { unique: true });

module.exports = mongoose.model('examCandidate', examCandidateSchema);
