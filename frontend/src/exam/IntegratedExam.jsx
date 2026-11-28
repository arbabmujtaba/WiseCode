import { lazy, Suspense, useEffect, useState } from 'react';
import { PageSpinner } from '../components/ui';
import axiosClient from '../api/client';
import { ExamConfigContext } from './useExamConfig';

// Exam mode inside the normal WiseCode app: /exam (students) and /host (invigilators).
// The standalone LAN deployment (APP_MODE=exam) uses ExamApp instead.
const StudentApp = lazy(() => import('./student/StudentApp'));
const HostApp = lazy(() => import('./host/HostApp'));

const spinner = (
  <div className="grid min-h-screen place-items-center">
    <PageSpinner label="Opening exam mode…" />
  </div>
);

let configPromise = null;
const loadConfig = () => {
  configPromise ||= axiosClient
    .get('/exam/config', { timeout: 60000 })
    .then(({ data }) => data)
    .catch(() => ({ mode: 'online', exams: true }));
  return configPromise;
};

export default function IntegratedExam({ area }) {
  const [config, setConfig] = useState(null);

  useEffect(() => {
    loadConfig().then((c) =>
      // Students join at /exam on this site unless the server names other addresses.
      setConfig({ ...c, integrated: true, lanUrls: c.lanUrls?.length ? c.lanUrls : [`${window.location.origin}/exam`] })
    );
  }, []);

  if (!config) return spinner;
  if (config.exams === false) {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        <div>
          <h1 className="text-2xl font-bold">Exam mode is turned off</h1>
          <p className="mt-2 text-base-content/60">Ask the administrator to enable exams on this server.</p>
          <a href="/" className="btn btn-primary btn-sm mt-4">
            Back to WiseCode
          </a>
        </div>
      </div>
    );
  }

  return (
    <ExamConfigContext.Provider value={config}>
      <Suspense fallback={spinner}>{area === 'host' ? <HostApp /> : <StudentApp />}</Suspense>
    </ExamConfigContext.Provider>
  );
}
