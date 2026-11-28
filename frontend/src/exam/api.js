// Every exam-mode HTTP call goes through this file, so the UI matches docs/exam-api.md in one place.
import axiosClient, { getErrorMessage } from '../api/client';
import { API_BASE_URL } from '../api/baseUrl';

const S = '/exam';
const H = '/exam';

const data = (p) => p.then((r) => r.data);

// Error code from an exam API error ({ code, message }), or NETWORK when the server is unreachable.
export const errorCode = (err) => {
  if (!err?.response) return 'NETWORK';
  return err.response.data?.code || `HTTP_${err.response.status}`;
};
export const errorMessage = (err, fallback) => getErrorMessage(err, fallback);

// --- Student ----------------------------------------------------------------------------------

export const student = {
  login: (rollNumber, accessCode) => data(axiosClient.post(`${S}/session/login`, { rollNumber, accessCode })),
  logout: () => data(axiosClient.post(`${S}/session/logout`)),
  me: () => data(axiosClient.get(`${S}/session/me`)),
  state: () => data(axiosClient.get(`${S}/attempt`)),
  begin: () => data(axiosClient.post(`${S}/attempt/begin`)),
  saveDraft: (problemId, language, code) =>
    data(axiosClient.put(`${S}/attempt/draft`, { problemId, language, code }, { timeout: 10000 })),
  run: (problemId, language, code) => data(axiosClient.post(`${S}/attempt/run`, { problemId, language, code }, { timeout: 180000 })),
  submit: (problemId, language, code) =>
    data(axiosClient.post(`${S}/attempt/submit`, { problemId, language, code }, { timeout: 180000 })),
  heartbeat: (body) => data(axiosClient.post(`${S}/attempt/heartbeat`, body, { timeout: 8000 })),
  events: (events) => data(axiosClient.post(`${S}/attempt/events`, { events }, { timeout: 8000 })),
  finish: () => data(axiosClient.post(`${S}/attempt/finish`, {}, { timeout: 180000 })),
};

// --- Host -------------------------------------------------------------------------------------

const E = (id) => `${H}/exams/${id}`;

export const host = {
  problems: (params) => data(axiosClient.get(`${H}/problems`, { params })),
  exams: () => data(axiosClient.get(`${H}/exams`)),
  exam: (id) => data(axiosClient.get(E(id))),
  createExam: (body) => data(axiosClient.post(`${H}/exams`, body)),
  updateExam: (id, body) => data(axiosClient.patch(E(id), body)),
  deleteExam: (id) => data(axiosClient.delete(E(id))),
  setShowResults: (id, showResults) => data(axiosClient.patch(`${E(id)}/settings`, { showResults })),
  regenerateCode: (id) => data(axiosClient.post(`${E(id)}/access-code`)),

  candidates: (id, search) => data(axiosClient.get(`${E(id)}/candidates`, { params: search ? { search } : {} })),
  addCandidate: (id, candidate) => data(axiosClient.post(`${E(id)}/candidates`, candidate)),
  importCandidates: (id, csv, { dryRun, mode = 'merge' }) =>
    data(axiosClient.post(`${E(id)}/candidates/import`, { csv, dryRun, mode })),
  deleteCandidate: (id, candidateId) => data(axiosClient.delete(`${E(id)}/candidates/${candidateId}`)),
  resetBinding: (id, candidateId) => data(axiosClient.post(`${E(id)}/candidates/${candidateId}/reset-binding`)),

  // action: open | unpublish | start | pause | resume | end | extend ({ minutes, candidateId? })
  control: (id, action, body = {}) => data(axiosClient.post(`${E(id)}/${action}`, body)),
  monitor: (id) => data(axiosClient.get(`${E(id)}/monitor`, { timeout: 15000 })),
  events: (id, params) => data(axiosClient.get(`${E(id)}/events`, { params })),
  attempt: (id, attemptId) => data(axiosClient.get(`${E(id)}/attempts/${attemptId}`)),

  results: (id) => data(axiosClient.get(`${E(id)}/results.json`)),
  resultsCsv: (id) => data(axiosClient.get(`${E(id)}/results.csv`, { responseType: 'text' })),

  runPlagiarism: (id, threshold) => data(axiosClient.post(`${E(id)}/plagiarism`, threshold ? { threshold } : {}, { timeout: 120000 })),
  plagiarism: (id) => data(axiosClient.get(`${E(id)}/plagiarism`)),
  comparePair: (id, problemId, a, b) => data(axiosClient.get(`${E(id)}/plagiarism/compare`, { params: { problemId, a, b } })),
};

// WebSocket URL for the live monitor (same origin as the API).
export const monitorSocketUrl = (examId) => {
  const base = new URL(API_BASE_URL, window.location.href);
  base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  base.pathname = `${base.pathname.replace(/\/$/, '')}${S}/live`;
  base.search = `?examId=${encodeURIComponent(examId)}`;
  return base.toString();
};
