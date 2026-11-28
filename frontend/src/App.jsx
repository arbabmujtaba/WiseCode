import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { checkAuth } from './store/authSlice';
import AppLayout from './components/layout/AppLayout';
import { GuestOnly, RequireAdmin, RequireAuth } from './components/layout/RouteGuards';
import { PageSpinner } from './components/ui';
import Login from './pages/Login';
import Signup from './pages/Signup';
import Problems from './pages/Problems';
import Home from './pages/Home';
import Dashboard from './pages/Dashboard';
import Workspace from './pages/Workspace';
import Feed from './pages/Feed';
import Achievements from './pages/Achievements';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminProblems from './pages/admin/AdminProblems';
import ProblemForm from './pages/admin/ProblemForm';
import VideoUpload from './pages/admin/VideoUpload';
import NotFound from './pages/NotFound';
import { fetchExamConfig } from './exam/config';

// Exam mode (LAN exam host) is a separate lazily loaded app, so it adds nothing to the online bundle.
const ExamApp = lazy(() => import('./exam/ExamApp'));
// Exam mode inside normal WiseCode: /exam (students verify with roll number + access code), /host (invigilators).
const IntegratedExam = lazy(() => import('./exam/IntegratedExam'));
const examFallback = (
  <div className="grid min-h-screen place-items-center">
    <PageSpinner label="Opening exam mode…" />
  </div>
);

function App() {
  const dispatch = useDispatch();
  const { initialized } = useSelector((state) => state.auth);
  // undefined = still asking the server; null = online mode; object = exam mode config.
  const [examConfig, setExamConfig] = useState(undefined);

  // Restore the session from the cookie once on load, and ask the server which mode it runs in.
  useEffect(() => {
    dispatch(checkAuth());
    fetchExamConfig().then(setExamConfig);
  }, [dispatch]);

  if (examConfig) {
    return (
      <Suspense fallback={<div className="grid min-h-screen place-items-center"><PageSpinner label="Starting exam…" /></div>}>
        <ExamApp config={examConfig} />
      </Suspense>
    );
  }

  if (!initialized || examConfig === undefined) {
    return (
      <div className="grid min-h-screen place-items-center">
        <PageSpinner label="Starting WiseCode…" />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/signup" element={<GuestOnly><Signup /></GuestOnly>} />

      {/* Exam mode: standalone screens, verified separately from the normal login */}
      <Route path="/exam/*" element={<Suspense fallback={examFallback}><IntegratedExam area="student" /></Suspense>} />
      <Route path="/host/*" element={<Suspense fallback={examFallback}><IntegratedExam area="host" /></Suspense>} />

      {/* Full-screen coding workspace */}
      <Route path="/problem/:problemId" element={<RequireAuth><Workspace /></RequireAuth>} />

      <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
        <Route index element={<Home />} />
        <Route path="problems" element={<Problems />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="feed" element={<Feed />} />
        <Route path="achievements" element={<Achievements />} />

        <Route path="admin" element={<RequireAdmin />}>
          <Route index element={<AdminDashboard />} />
          <Route path="problems" element={<AdminProblems />} />
          <Route path="create" element={<ProblemForm key="create" />} />
          <Route path="edit/:problemId" element={<ProblemForm key="edit" />} />
          <Route path="upload/:problemId" element={<VideoUpload />} />
          {/* Legacy admin URLs */}
          <Route path="update" element={<Navigate to="/admin/problems" replace />} />
          <Route path="delete" element={<Navigate to="/admin/problems" replace />} />
          <Route path="video" element={<Navigate to="/admin/problems?view=video" replace />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

export default App;
