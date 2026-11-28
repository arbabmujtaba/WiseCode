// Proctoring events: stored, counted on the attempt and pushed to the live monitor.
const ProctorEvent = require('../../models/ProctorEvent');
const ExamAttempt = require('../../models/ExamAttempt');
const ExamCandidate = require('../../models/ExamCandidate');
const live = require('./live');
const { publishAttempt } = require('./monitor');

const serialize = (event, candidate) => ({
  id: String(event._id),
  attemptId: String(event.attemptId),
  candidateId: String(event.candidateId),
  rollNumber: candidate?.rollNumber,
  name: candidate?.name,
  type: event.type,
  source: event.source,
  at: new Date(event.at).toISOString(),
  receivedAt: new Date(event.receivedAt).toISOString(),
  detail: event.detail || '',
  ip: event.ip || null,
});

// events: [{ type, at, detail }]; all for the same attempt.
const record = async (attempt, events, { source, ip }) => {
  if (!events.length) return [];
  const docs = await ProctorEvent.insertMany(
    events.map((e) => ({
      examId: attempt.examId,
      attemptId: attempt._id,
      candidateId: attempt.candidateId,
      type: e.type,
      source,
      at: e.at || new Date(),
      detail: String(e.detail || '').slice(0, 300),
      ip,
    }))
  );

  const inc = { eventTotal: docs.length };
  for (const d of docs) inc[`eventCounts.${d.type}`] = (inc[`eventCounts.${d.type}`] || 0) + 1;
  await ExamAttempt.updateOne({ _id: attempt._id }, { $inc: inc });

  if (live.hasSubscribers(attempt.examId)) {
    const candidate = await ExamCandidate.findById(attempt.candidateId).select('rollNumber name').lean();
    for (const d of docs) live.publish(attempt.examId, { type: 'event', event: serialize(d, candidate) });
    publishAttempt(attempt._id);
  }
  return docs;
};

const recordServer = (attempt, type, detail, ip) => record(attempt, [{ type, detail }], { source: 'server', ip });

module.exports = { record, recordServer, serialize };
