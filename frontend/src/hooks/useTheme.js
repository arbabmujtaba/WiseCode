import { useCallback, useEffect, useState } from 'react';

const KEY = 'wisecode-theme';

// Every theme is defined in index.css. `swatch` colours preview the theme in the picker.
export const THEMES = [
  { id: 'wisecode', label: 'Aurora', dark: true, swatch: ['#8b7cf6', '#38bdf8', '#34d399'] },
  { id: 'wisecode-midnight', label: 'Midnight', dark: true, swatch: ['#3b82f6', '#22d3ee', '#a78bfa'] },
  { id: 'wisecode-sunset', label: 'Sunset', dark: true, swatch: ['#fb7185', '#f59e0b', '#c084fc'] },
  { id: 'wisecode-forest', label: 'Forest', dark: true, swatch: ['#34d399', '#a3e635', '#22d3ee'] },
  { id: 'wisecode-ocean', label: 'Ocean', dark: true, swatch: ['#00bdbe', '#62d0a4', '#4ba3f7'] },
  { id: 'wisecode-grape', label: 'Grape', dark: true, swatch: ['#e068d8', '#bb91ff', '#28d6df'] },
  { id: 'wisecode-ember', label: 'Ember', dark: true, swatch: ['#fb7b28', '#f0c543', '#f4514f'] },
  { id: 'wisecode-nord', label: 'Nord', dark: true, swatch: ['#83bed6', '#7dcece', '#e5cc89'] },
  { id: 'wisecode-neon', label: 'Neon', dark: true, swatch: ['#56ee66', '#fb48ce', '#00dfe8'] },
  { id: 'wisecode-graphite', label: 'Graphite', dark: true, swatch: ['#30c0f8', '#d7d7d7', '#9e9e9e'] },
  { id: 'wisecode-light', label: 'Daylight', dark: false, swatch: ['#6d4aff', '#0891b2', '#059669'] },
  { id: 'wisecode-paper', label: 'Paper', dark: false, swatch: ['#ab4400', '#1f744f', '#3566b8'] },
  { id: 'wisecode-sakura', label: 'Sakura', dark: false, swatch: ['#bf2374', '#794db6', '#00767d'] },
  { id: 'wisecode-mint', label: 'Mint', dark: false, swatch: ['#007760', '#00769c', '#3c812b'] },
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
  const mode = byId(id)?.dark === false ? 'light' : 'dark';
  root.setAttribute('data-theme', id);
  root.dataset.mode = mode; // lets CSS and canvas code tell light themes from dark ones
  root.style.colorScheme = mode;
};

export const isLightTheme = () => document.documentElement.dataset.mode === 'light';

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
