import { useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { useSelector } from 'react-redux';
import { Code2, GraduationCap, ShieldCheck } from 'lucide-react';

// Practice / Exam / Admin switcher shown at the top of WiseCode.
// Exam mode asks for a roll number and the exam access code before anything else.
const MODES = [
  { id: 'practice', to: '/', label: 'Practice', icon: Code2 },
  { id: 'exam', to: '/exam', label: 'Exam', icon: GraduationCap },
  { id: 'admin', to: '/admin', label: 'Admin', icon: ShieldCheck, adminOnly: true },
];

const currentMode = (pathname, from = '') => {
  // Signed-out visitors who picked Admin land on /login (with state.from) until they sign in.
  if ((pathname === '/login' || pathname === '/signup') && /^\/(admin|host)/.test(from)) return 'admin';
  if (pathname.startsWith('/exam')) return 'exam';
  if (pathname.startsWith('/admin') || pathname.startsWith('/host')) return 'admin';
  return 'practice';
};

export default function ModeSwitcher({ showAdmin, compact = false }) {
  const { pathname, state } = useLocation();
  const { user } = useSelector((s) => s.auth);
  const active = currentMode(pathname, state?.from);
  const modes = MODES.filter((m) => !m.adminOnly || showAdmin || user?.role === 'admin');
  const wrap = useRef(null);
  const [pill, setPill] = useState(null);

  useLayoutEffect(() => {
    const place = () => {
      const el = wrap.current?.querySelector(`[data-mode="${active}"]`);
      setPill(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [active, modes.length]);

  return (
    <nav ref={wrap} aria-label="Mode" className="mode-switch">
      <span className="mode-switch-pill" style={{ left: pill?.left ?? 0, width: pill?.width ?? 0, opacity: pill ? 1 : 0 }} aria-hidden="true" />
      {modes.map(({ id, to, label, icon: Icon }) => (
        <NavLink
          key={id}
          to={id === 'admin' && !user ? '/login' : to}
          // Admin needs an admin account: when signed out, go straight to sign-in and come back after.
          state={id === 'admin' && !user ? { from: '/admin' } : undefined}
          data-mode={id}
          aria-current={active === id ? 'page' : undefined}
          className={`mode-switch-item ${active === id ? 'is-active' : ''}`}
          title={`${label} mode`}
        >
          <Icon size={14} aria-hidden="true" />
          <span className={compact ? 'sr-only sm:not-sr-only' : ''}>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
