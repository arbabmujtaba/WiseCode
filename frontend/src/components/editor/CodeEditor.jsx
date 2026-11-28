import { lazy, Suspense } from 'react';

// Monaco is large, so it is split into its own chunk and only fetched when a
// page actually renders an editor.
const MonacoEditor = lazy(() => import('./MonacoEditor'));

export default function CodeEditor({ loading, ...props }) {
  const fallback = loading ?? <span className="loading loading-spinner text-primary" />;
  return (
    <Suspense
      fallback={<div className="flex h-full w-full items-center justify-center">{fallback}</div>}
    >
      <MonacoEditor loading={fallback} {...props} />
    </Suspense>
  );
}
