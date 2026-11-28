const mongoose = require('mongoose');

const { Schema } = mongoose;

// Sent by the student's browser (detection only).
const CLIENT_EVENT_TYPES = [
  'window_blur',
  'tab_hidden',
  'fullscreen_exit',
  'paste_blocked',
  'copy',
  'context_menu',
  'devtools_suspected',
  'reconnect',
];

// Recorded by the server.
const SERVER_EVENT_TYPES = ['ip_change_rejected', 'ip_conflict_rejected', 'relogin', 'binding_reset', 'reopened'];

const proctorEventSchema = new Schema({
  examId: { type: Schema.Types.ObjectId, ref: 'exam', required: true },
  attemptId: { type: Schema.Types.ObjectId, ref: 'examAttempt', required: true },
  candidateId: { type: Schema.Types.ObjectId, ref: 'examCandidate', required: true },
  type: { type: String, enum: [...CLIENT_EVENT_TYPES, ...SERVER_EVENT_TYPES], required: true },
  source: { type: String, enum: ['client', 'server'], required: true },
  at: { type: Date, required: true }, // client clock for client events
  receivedAt: { type: Date, default: Date.now },
  detail: { type: String, default: '', maxlength: 300 },
  ip: String,
});

proctorEventSchema.index({ attemptId: 1, receivedAt: 1 });
proctorEventSchema.index({ examId: 1, receivedAt: -1 });

module.exports = mongoose.model('proctorEvent', proctorEventSchema);
module.exports.CLIENT_EVENT_TYPES = CLIENT_EVENT_TYPES;
module.exports.SERVER_EVENT_TYPES = SERVER_EVENT_TYPES;
