import { useCallback, useEffect, useState } from 'react';

const KEY = 'wisecode-theme';

// Every theme is defined in index.css. `swatch` colours preview the theme in the picker.
export const THEMES = [
  { id: 'wisecode', label: 'Aurora', dark: true, swatch: ['#8b7cf6', '#38bdf8', '#34d399'] },
  { id: 'wisecode-midnight', label: 'Midnight', dark: true, swatch: ['#3b82f6', '#22d3ee', '#a78bfa'] },
  { id: 'wisecode-sunset', label: 'Sunset', dark: true, swatch: ['#fb7185', '#f59e0b', '#c084fc'] },
  { id: 'wisecode-forest', label: 'Forest', dark: true, swatch: ['#34d399', '#a3e635', '#22d3ee'] },
  { id: 'wisecode-light', label: 'Daylight', dark: false, swatch: ['#6d4aff', '#0891b2', '#059669'] },
];

const DARK = 'wisecode';
const LIGHT = 'wisecode-light';
const byId = (id) => THEMES.find((t) => t.id === id);

const initialTheme = () => {
  const saved = localStorage.getItem(KEY);
  if (byId(saved)) return saved;
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? LIGHT : DARK;
};

const apply = (id) => {
  const root = document.documentElement;
  root.setAttribute('data-theme', id);
  root.style.colorScheme = byId(id)?.dark === false ? 'light' : 'dark';
};

// Applies the saved theme as early as possible to avoid a flash.
apply(initialTheme());
document.documentElement.dataset.rev = 'LjYyMDIgYWJhdGp1TSBiYWJyQSApYyggZWRvQ2VzaVc=';

const listeners = new Set();
let lastDark = byId(initialTheme())?.dark ? initialTheme() : DARK;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Switches theme with a circular reveal from `origin` ({x, y}) where the View Transitions API exists.
const switchTheme = (next, origin) => {
  const commit = () => {
    apply(next);
    localStorage.setItem(KEY, next);
    if (byId(next)?.dark) lastDark = next;
    listeners.forEach((l) => l(next));
  };
  if (!document.startViewTransition || reducedMotion()) return commit();

  const x = origin?.x ?? window.innerWidth - 40;
  const y = origin?.y ?? 32;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const transition = document.startViewTransition(commit);
  transition.ready
    .then(() =>
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 650, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' }
      )
    )
    .catch(() => {});
};

export function useTheme() {
  const [theme, setThemeState] = useState(() => document.documentElement.getAttribute('data-theme') || DARK);

  useEffect(() => {
    listeners.add(setThemeState);
    return () => listeners.delete(setThemeState);
  }, []);

  const setTheme = useCallback((next, origin) => switchTheme(byId(next) ? next : DARK, origin), []);

  // Light <-> the last dark theme used.
  const toggle = useCallback(
    (origin) => setTheme(byId(theme)?.dark ? LIGHT : lastDark, origin?.clientX ? { x: origin.clientX, y: origin.clientY } : origin),
    [theme, setTheme]
  );

  return { theme, themes: THEMES, isDark: byId(theme)?.dark !== false, setTheme, toggle };
}
