import { useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { Check, Home as HomeIcon, LayoutDashboard, ListChecks, LogOut, Menu, Palette, Rss, Shield, Trophy, User } from 'lucide-react';
import { logoutUser } from '../../store/authSlice';
import { useTheme } from '../../hooks/useTheme';
import { clearProblemCache } from '../../hooks/useProblems';
import { clearProgressCache, useProgress } from '../../hooks/useProgress';
import { StreakChip } from '../achievements';
import { useToast } from '../ui/Toast';
import { Logo } from '../ui';
import Dropdown from '../ui/Dropdown';
import ModeSwitcher from './ModeSwitcher';

const Swatch = ({ colors }) => (
  <span className="swatch" aria-hidden="true">
    {colors.map((c) => (
      <span key={c} style={{ background: c }} />
    ))}
  </span>
);

// Theme picker. The switch animates as a circle growing from the clicked item.
export function ThemeToggle() {
  const { theme, themes, setTheme } = useTheme();
  const current = themes.find((t) => t.id === theme) || themes[0];
  return (
    <Dropdown
      label={`Theme: ${current.label}`}
      className="max-h-[70vh] w-48 flex-nowrap overflow-y-auto"
      trigger={<Palette size={18} className="text-base-content/80" />}
    >
      {[
        ['Dark', themes.filter((t) => t.dark)],
        ['Light', themes.filter((t) => !t.dark)],
      ].map(([title, list]) => [
        <li key={title} className="menu-title">
          {title}
        </li>,
        ...list.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              role="menuitemradio"
              aria-checked={t.id === theme}
              onClick={(e) => setTheme(t.id, { x: e.clientX, y: e.clientY })}
              className={t.id === theme ? 'text-primary' : ''}
            >
              <Swatch colors={t.swatch} />
              <span className="flex-1">{t.label}</span>
              {t.id === theme && <Check size={14} />}
            </button>
          </li>
        )),
      ])}
    </Dropdown>
  );
}

export function UserMenu() {
  const { user } = useSelector((s) => s.auth);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const logout = async () => {
    setBusy(true);
    await dispatch(logoutUser());
    clearProblemCache();
    clearProgressCache();
    toast.info('Signed out');
    navigate('/login');
  };

  const initials = `${user?.firstName?.[0] || ''}${user?.lastName?.[0] || ''}`.toUpperCase() || 'U';

  return (
    <Dropdown
      label="Account menu"
      trigger={
        <>
          <div className="avatar avatar-placeholder">
            <div className="w-8 rounded-full bg-gradient-to-br from-primary to-secondary text-primary-content">
              <span className="text-xs font-semibold">{initials}</span>
            </div>
          </div>
          <span className="hidden max-w-28 truncate sm:inline">{user?.firstName}</span>
        </>
      }
    >
      <li className="menu-title">
        <span className="truncate normal-case">{user?.emailId}</span>
        {user?.role === 'admin' && <span className="badge badge-primary badge-xs mt-1">admin</span>}
      </li>
      <li>
        <NavLink to="/dashboard">
          <User size={16} /> Profile & stats
        </NavLink>
      </li>
      <li>
        <NavLink to="/achievements">
          <Trophy size={16} /> Achievements
        </NavLink>
      </li>
      {user?.role === 'admin' && (
        <li>
          <NavLink to="/admin">
            <Shield size={16} /> Admin console
          </NavLink>
        </li>
      )}
      <li>
        <button onClick={logout} disabled={busy}>
          <LogOut size={16} /> Sign out
        </button>
      </li>
    </Dropdown>
  );
}

const navCls = ({ isActive }) =>
  `btn btn-sm btn-ghost relative z-10 gap-2 font-medium hover:bg-transparent ${isActive ? 'text-primary' : 'text-base-content/70 hover:text-base-content'}`;

// Desktop nav links with a pill that slides to the active link.
function NavLinks({ links }) {
  const wrap = useRef(null);
  const { pathname } = useLocation();
  const [pill, setPill] = useState(null);

  useLayoutEffect(() => {
    const place = () => {
      const active = wrap.current?.querySelector('a[aria-current="page"]');
      if (!active) return setPill(null);
      setPill({ left: active.offsetLeft, width: active.offsetWidth });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [pathname, links.length]);

  return (
    <div ref={wrap} className="relative hidden items-center gap-1 md:flex">
      <span className="nav-pill" style={{ left: pill?.left ?? 0, width: pill?.width ?? 0, opacity: pill ? 1 : 0 }} aria-hidden="true" />
      {links.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={navCls} title={label}>
          <Icon size={16} /> <span className="sr-only lg:not-sr-only">{label}</span>
        </NavLink>
      ))}
    </div>
  );
}

// Streak + daily goal indicator shared by the navbar and the workspace top bar.
export function ProgressChip() {
  const { progress } = useProgress();
  return <StreakChip progress={progress} />;
}

export default function Navbar() {
  const links = [
    { to: '/', label: 'Home', icon: HomeIcon, end: true },
    { to: '/problems', label: 'Problems', icon: ListChecks },
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/feed', label: 'Feed', icon: Rss },
    { to: '/achievements', label: 'Achievements', icon: Trophy },
  ];

  return (
    <header className="glass-header sticky top-0 z-40">
      <nav className="navbar mx-auto max-w-7xl gap-2 px-4" aria-label="Main">
        <div className="flex flex-1 items-center gap-4 lg:gap-6">
          <div className="md:hidden">
            <Dropdown label="Open navigation" align="start" className="w-52" trigger={<Menu size={18} />}>
              {links.map(({ to, label, icon: Icon, end }) => (
                <li key={to}>
                  <NavLink to={to} end={end}>
                    <Icon size={16} /> {label}
                  </NavLink>
                </li>
              ))}
            </Dropdown>
          </div>
          <Logo />
          <NavLinks links={links} />
        </div>
        <div className="flex items-center gap-1">
          <ModeSwitcher compact />
          <ProgressChip />
          <ThemeToggle />
          <UserMenu />
        </div>
      </nav>
    </header>
  );
}
