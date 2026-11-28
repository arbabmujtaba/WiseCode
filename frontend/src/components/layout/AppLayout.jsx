import { Outlet, useLocation } from 'react-router';
import Navbar from './Navbar';

// Standard page chrome: sticky navbar + centred content. Pages fade and rise in on navigation.
export default function AppLayout() {
  const { pathname } = useLocation();
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">
        <div key={pathname} className="page-enter">
          <Outlet />
        </div>
      </main>
      <footer className="footer-glow py-6 text-center text-xs text-base-content/50">
        <span className="text-gradient font-semibold">WiseCode</span> · Practice DSA with real code execution
      </footer>
    </div>
  );
}
