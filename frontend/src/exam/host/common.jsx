import { Suspense, lazy } from 'react';

const STATUS = {
  draft: 'badge-ghost',
  open: 'badge-info',
  running: 'badge-success',
  paused: 'badge-warning',
  ended: 'badge-neutral',
  not_logged_in: 'badge-ghost',
  not_started: 'badge-info',
  in_progress: 'badge-success',
  finished: 'badge-neutral',
};
const LABEL = { not_logged_in: 'Not signed in', not_started: 'In lobby', in_progress: 'Writing', finished: 'Finished' };

export const StatusPill = ({ status }) => (
  <span className={`badge badge-soft badge-sm ${STATUS[status] || 'badge-ghost'}`}>{LABEL[status] || status}</span>
);

const MONACO = { 'c++': 'cpp', java: 'java', javascript: 'javascript' };
const CodeEditor = lazy(() => import('../../components/editor/CodeEditor'));

// Read-only Monaco view for drafts, submissions and plagiarism comparison.
export function CodeView({ code, language, height = 320 }) {
  return (
    <div className="overflow-hidden rounded-lg border border-base-300" style={{ height }}>
      <Suspense fallback={<pre className="p-3 text-xs">{code}</pre>}>
        <CodeEditor
          height="100%"
          language={MONACO[language] || 'plaintext'}
          value={code || ''}
          theme={document.documentElement.getAttribute('data-theme') === 'wisecode-light' ? 'light' : 'vs-dark'}
          options={{ readOnly: true, minimap: { enabled: false }, scrollBeyondLastLine: false, fontSize: 12, automaticLayout: true }}
        />
      </Suspense>
    </div>
  );
}
