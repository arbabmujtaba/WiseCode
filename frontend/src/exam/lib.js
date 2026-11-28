// Shared helpers for exam mode.

// Exam languages as the API names them, with the Monaco language id and the label used by
// problem.startCode[].language.
export const EXAM_LANGUAGES = [
  { id: 'c++', label: 'C++', monaco: 'cpp' },
  { id: 'java', label: 'Java', monaco: 'java' },
  { id: 'javascript', label: 'JavaScript', monaco: 'javascript' },
];
export const examLanguage = (id) => EXAM_LANGUAGES.find((l) => l.id === id) || EXAM_LANGUAGES[0];

// Start code for a question as returned by GET /exam/state: startCode[] = { language: 'c++', code }.
export const starterCode = (question, lang) => question?.startCode?.find((s) => s.language === lang)?.code ?? '';

// "01:05:09" / "05:09" for a millisecond duration.
export const formatClock = (ms) => {
  if (ms == null) return '--:--';
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};

export const formatTime = (d) => (d ? new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');

export const EVENT_LABELS = {
  window_blur: 'Left the window',
  tab_hidden: 'Tab hidden',
  fullscreen_exit: 'Exited fullscreen',
  paste_blocked: 'Paste blocked',
  copy: 'Copied text',
  context_menu: 'Right-click blocked',
  devtools_suspected: 'Developer tools suspected',
  reconnect: 'Reconnected',
  ip_change_rejected: 'Used from another IP',
  ip_conflict_rejected: 'IP already in use',
  relogin: 'Signed in again',
  binding_reset: 'IP binding reset',
  reopened: 'Attempt reopened',
};
export const eventLabel = (t) => EVENT_LABELS[t] || t;

export const downloadText = (filename, text, type = 'text/plain') => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
