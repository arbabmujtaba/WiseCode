import { useMemo } from 'react';

// Non-link brand mark: exam pages must not link anywhere.
export const Brand = ({ subtitle = 'Exam' }) => (
  <div className="flex items-center gap-2 font-bold tracking-tight">
    <span
      className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-primary to-secondary text-sm text-primary-content shadow"
      aria-hidden="true"
    >
      {'</>'}
    </span>
    <span className="text-lg">
      Wise<span className="text-gradient">Code</span>
    </span>
    {subtitle && <span className="badge badge-ghost badge-sm">{subtitle}</span>}
  </div>
);

// Faint repeated roll number over the workspace, so photos of the screen identify the student.
export function Watermark({ text }) {
  const style = useMemo(() => {
    const safe = String(text).replace(/[<>&"']/g, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="160"><text x="20" y="100" transform="rotate(-24 130 80)" font-family="sans-serif" font-size="18" fill="currentColor" fill-opacity="0.07">${safe}</text></svg>`;
    return { backgroundImage: `url("data:image/svg+xml;utf8,${encodeURIComponent(svg).replace(/currentColor/g, '%23888')}")` };
  }, [text]);
  return <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 select-none" style={style} data-testid="watermark" />;
}

export const FullPage = ({ children }) => (
  <div className="grid min-h-screen place-items-center bg-base-200 p-4">
    <div className="card w-full max-w-2xl border border-base-300 bg-base-100 shadow-xl">
      <div className="card-body gap-4">{children}</div>
    </div>
  </div>
);
