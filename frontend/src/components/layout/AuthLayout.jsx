import { useRef } from 'react';
import { Bot, CheckCircle2, Code2, PlayCircle, Trophy } from 'lucide-react';
import { Logo } from '../ui';
import { ThemeToggle } from './Navbar';
import ModeSwitcher from './ModeSwitcher';
import { CursorFollower, FloatingShapes, ParticleGlobe, usePointerMotion } from './AuthScene';

const FEATURES = [
  { icon: Code2, title: '369+ curated problems', text: 'Arrays to DP, filtered by topic and difficulty.' },
  { icon: PlayCircle, title: 'Real code execution', text: 'Run JavaScript, Java and C++ against test cases.' },
  { icon: Bot, title: 'AI tutor', text: 'Problem-aware hints, reviews and complexity analysis.' },
  { icon: Trophy, title: 'Track progress', text: 'Solved stats, activity heatmap and full history.' },
];

export default function AuthLayout({ title, subtitle, children }) {
  const rootRef = useRef(null);
  const cardRef = useRef(null);
  usePointerMotion(rootRef, cardRef);

  return (
    <div ref={rootRef} className="auth-root grid min-h-screen lg:grid-cols-2">
      <CursorFollower />
      <div className="auth-spotlight" aria-hidden="true" />
      <div className="auth-aurora a1" aria-hidden="true" />
      <div className="auth-aurora a2" aria-hidden="true" />
      <div className="auth-aurora a3" aria-hidden="true" />
      <div className="auth-floor" aria-hidden="true" />
      <FloatingShapes />

      <aside className="relative z-10 hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12">
        <ParticleGlobe className="auth-parallax pointer-events-none absolute inset-0 h-full w-full opacity-90" />
        <div className="relative">
          <Logo size="lg" />
        </div>
        <div className="auth-parallax relative max-w-lg" style={{ '--depth': 12 }}>
          <h2 className="text-4xl leading-tight font-extrabold drop-shadow-lg">
            Sharpen your <span className="text-gradient">problem-solving</span>, one submission at a time.
          </h2>
          <ul className="mt-10 space-y-5">
            {FEATURES.map(({ icon: Icon, title: t, text }, i) => (
              <li key={t} className="auth-feature flex gap-4" style={{ animationDelay: `${0.15 + i * 0.06}s` }}>
                <span className="auth-feature-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/20 text-primary shadow-lg shadow-primary/20">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold">{t}</p>
                  <p className="text-sm text-base-content/60">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="auth-parallax relative" style={{ '--depth': 22 }}>
          <div className="auth-bob rounded-box border border-base-content/10 bg-base-100/85 p-4 font-mono text-xs shadow-2xl shadow-primary/20">
            <div className="mb-2 flex items-center gap-2 text-success">
              <CheckCircle2 size={14} /> Accepted · 3/3 test cases · 68 ms
            </div>
            <pre className="text-base-content/70">{`function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    if (seen.has(target - nums[i])) return [seen.get(target - nums[i]), i];
    seen.set(nums[i], i);
  }
}`}<span className="auth-caret" aria-hidden="true" /></pre>
          </div>
        </div>
      </aside>

      <main className="relative z-10 flex flex-col">
        <div className="flex items-center justify-between p-4 lg:justify-end">
          <span className="lg:hidden">
            <Logo />
          </span>
          <div className="flex items-center gap-2">
            <ModeSwitcher showAdmin compact />
            <ThemeToggle />
          </div>
        </div>
        <div className="auth-stage flex flex-1 items-center justify-center px-4 pb-16">
          <div ref={cardRef} className="auth-card w-full max-w-md p-8 sm:p-10">
            <div className="auth-border" aria-hidden="true">
              <span />
            </div>
            <div className="auth-glare" aria-hidden="true">
              <span />
            </div>
            <div className="auth-card-body">
              <h1 className="text-3xl font-bold">{title}</h1>
              <p className="mt-1 mb-8 text-base-content/60">{subtitle}</p>
              {children}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
