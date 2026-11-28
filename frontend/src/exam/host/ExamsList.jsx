import { useCallback, useEffect, useState } from 'react';
import { NavLink } from 'react-router';
import { Plus } from 'lucide-react';
import { EmptyState, ErrorState, PageSpinner } from '../../components/ui';
import { errorMessage, host } from '../api';
import { StatusPill } from './common';

export default function ExamsList() {
  const [exams, setExams] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    host
      .exams()
      .then((d) => setExams(d.exams))
      .catch((e) => setError(errorMessage(e, 'Could not load exams')));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Exams</h1>
        <NavLink to="/host/new" className="btn btn-primary btn-sm">
          <Plus size={14} /> New exam
        </NavLink>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!exams && !error && <PageSpinner />}
      {exams && !exams.length && <EmptyState title="No exams yet">Create one to get started.</EmptyState>}
      {exams?.length > 0 && (
        <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
          <table className="table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Status</th>
                <th>Duration</th>
                <th>Groups</th>
                <th>Candidates</th>
                <th>Signed in</th>
                <th>Code</th>
              </tr>
            </thead>
            <tbody>
              {exams.map((e) => (
                <tr key={e.id} className="hover">
                  <td>
                    <NavLink to={`/host/${e.id}`} className="link link-hover font-semibold">
                      {e.title}
                    </NavLink>
                  </td>
                  <td>
                    <StatusPill status={e.status} />
                  </td>
                  <td>{e.durationMinutes} min</td>
                  <td>{e.groups.join(', ') || '—'}</td>
                  <td>{e.candidates}</td>
                  <td>{e.attempts}</td>
                  <td className="font-mono">{e.accessCode}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
