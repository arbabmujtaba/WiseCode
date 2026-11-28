import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { PageSpinner } from '../components/ui';
import { ExamConfigContext } from './useExamConfig';

// Exam mode root. Students use "/", the invigilator uses "/host". The normal WiseCode pages
// (problems, feed, AI tutor, solutions) are not routed at all in this mode.
const StudentApp = lazy(() => import('./student/StudentApp'));
const HostApp = lazy(() => import('./host/HostApp'));

const fallback = (
  <div className="grid min-h-screen place-items-center">
    <PageSpinner />
  </div>
);

export default function ExamApp({ config }) {
  return (
    <ExamConfigContext.Provider value={config}>
      <Suspense fallback={fallback}>
        <Routes>
          <Route path="/" element={<StudentApp />} />
          <Route path="/host/*" element={<HostApp />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </ExamConfigContext.Provider>
  );
}
