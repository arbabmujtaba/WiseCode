import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useDispatch, useSelector } from 'react-redux';
import { NavLink, Route, Routes } from 'react-router';
import { AlertCircle, LogIn, LogOut, Moon, Sun } from 'lucide-react';
import FormField from '../../components/ui/FormField';
import { PageSpinner } from '../../components/ui';
import { clearAuthError, loginUser, logoutUser } from '../../store/authSlice';
import { useTheme } from '../../hooks/useTheme';
import { Brand } from '../student/parts';
import ExamsList from './ExamsList';
import ExamForm from './ExamForm';
import ExamDetail from './ExamDetail';
import ProjectorView from './ProjectorView';
import { useExamConfig } from '../useExamConfig';

const schema = z.object({
  emailId: z.string().trim().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

function HostLogin() {
  const dispatch = useDispatch();
  const { loading, error, isAuthenticated, user } = useSelector((s) => s.auth);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema) });
  useEffect(() => {
    dispatch(clearAuthError());
  }, [dispatch]);

  return (
    <div className="grid min-h-screen place-items-center bg-base-200 p-4">
      <div className="card w-full max-w-md border border-base-300 bg-base-100 shadow-xl">
        <form className="card-body gap-4" onSubmit={handleSubmit((d) => dispatch(loginUser(d)))} noValidate>
          <Brand subtitle="Exam host" />
          <h1 className="text-2xl font-bold">Invigilator sign-in</h1>
          {isAuthenticated && user?.role !== 'admin' && (
            <div className="alert alert-warning alert-soft text-sm">This account is not an admin account.</div>
          )}
          {error && (
            <div role="alert" className="alert alert-error alert-soft text-sm">
              <AlertCircle size={18} /> <span>{error}</span>
            </div>
          )}
          <FormField label="Email" type="email" autoComplete="username" registration={register('emailId')} error={errors.emailId?.message} />
          <FormField
            label="Password"
            type="password"
            autoComplete="current-password"
            registration={register('password')}
            error={errors.password?.message}
          />
          <button className="btn btn-primary" disabled={loading}>
            {loading ? <span className="loading loading-spinner loading-sm" /> : <LogIn size={16} />} Sign in
          </button>
        </form>
      </div>
    </div>
  );
}

// Invigilator dashboard at /host. Uses the normal admin login (cookie session).
export default function HostApp() {
  const dispatch = useDispatch();
  const { initialized, isAuthenticated, user } = useSelector((s) => s.auth);
  const { isDark, toggle } = useTheme();
  const config = useExamConfig();

  useEffect(() => {
    document.title = 'Exam host · WiseCode';
  }, []);

  if (!initialized) {
    return (
      <div className="grid min-h-screen place-items-center">
        <PageSpinner />
      </div>
    );
  }
  if (!isAuthenticated || user?.role !== 'admin') return <HostLogin />;

  return (
    <Routes>
      <Route path=":examId/projector" element={<ProjectorView />} />
      <Route
        path="*"
        element={
          <div className="min-h-screen bg-base-200">
            <header className="sticky top-0 z-40 border-b border-base-300 bg-base-100/90 backdrop-blur">
              <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2">
                <NavLink to="/host">
                  <Brand subtitle="Exam host" />
                </NavLink>
                <span className="flex-1" />
                {config.integrated && (
                  <a href="/admin" className="btn btn-ghost btn-sm">
                    ← WiseCode
                  </a>
                )}
                <span className="text-sm text-base-content/60">{user.firstName}</span>
                <button className="btn btn-ghost btn-sm btn-circle" onClick={toggle} aria-label="Toggle theme">
                  {isDark ? <Sun size={16} /> : <Moon size={16} />}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => dispatch(logoutUser())}>
                  <LogOut size={14} /> Sign out
                </button>
              </div>
            </header>
            <main className="mx-auto max-w-7xl p-4">
              <Routes>
                <Route index element={<ExamsList />} />
                <Route path="new" element={<ExamForm key="new" />} />
                <Route path=":examId/edit" element={<ExamForm key="edit" />} />
                <Route path=":examId/:tab?" element={<ExamDetail />} />
              </Routes>
            </main>
          </div>
        }
      />
    </Routes>
  );
}
