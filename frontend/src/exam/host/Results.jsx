import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { ErrorState, PageSpinner } from '../../components/ui';
import { useToast } from '../../components/ui/Toast';
import { errorMessage, host } from '../api';
import { downloadText } from '../lib';
import { StatusPill } from './common';

export default function Results({ exam, setExam }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setError('');
    host
      .results(exam.id)
      .then(setData)
      .catch((e) => setError(errorMessage(e, 'Could not load results')));
  }, [exam.id]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!data?.judgingPending) return undefined;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [data?.judgingPending, load]);

  const download = async (format) => {
    try {
      const name = `${exam.title.replace(/[^\w-]+/g, '_')}-results.${format}`;
      if (format === 'csv') downloadText(name, await host.resultsCsv(exam.id), 'text/csv');
      else downloadText(name, JSON.stringify(await host.results(exam.id), null, 2), 'application/json');
    } catch (e) {
      toast.error(errorMessage(e, 'Download failed'));
    }
  };

  const toggleShow = async (value) => {
    setSaving(true);
    try {
      setExam(await host.setShowResults(exam.id, value));
      toast.success(value ? 'Students can now see their scores' : 'Scores hidden from students');
    } catch (e) {
      toast.error(errorMessage(e, 'Could not change the setting'));
    } finally {
      setSaving(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <PageSpinner />;
  const { questions, candidates } = data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-primary btn-sm" onClick={() => download('csv')} data-testid="download-csv">
          <Download size={14} /> CSV
        </button>
        <button className="btn btn-sm" onClick={() => download('json')}>
          <Download size={14} /> JSON
        </button>
        <button className="btn btn-ghost btn-sm" onClick={load}>
          <RefreshCw size={14} /> Refresh
        </button>
        {data.judgingPending > 0 && <span className="badge badge-warning">{data.judgingPending} submission(s) still being judged</span>}
        <span className="flex-1" />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="toggle toggle-sm toggle-primary"
            checked={exam.showResults}
            disabled={saving}
            onChange={(e) => toggleShow(e.target.checked)}
            data-testid="show-results"
          />
          Show scores to students
        </label>
      </div>
      <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
        <table className="table table-sm" data-testid="results-table">
          <thead>
            <tr>
              <th>Roll</th>
              <th>Name</th>
              <th>Group</th>
              <th>Status</th>
              {questions.map((q) => (
                <th key={q.problemId} title={q.title} className="max-w-32 truncate">
                  {q.title} <span className="text-base-content/50">[{q.points}]</span>
                </th>
              ))}
              <th>Total</th>
              <th>Subs</th>
              <th>Events</th>
            </tr>
          </thead>
          <tbody>
            {candidates.map((c) => {
              const by = new Map(c.questions.map((q) => [q.problemId, q]));
              return (
                <tr key={c.candidateId}>
                  <td className="font-mono">{c.rollNumber}</td>
                  <td>{c.name}</td>
                  <td>{c.group}</td>
                  <td>
                    <StatusPill status={c.status} />
                  </td>
                  {questions.map((q) => (
                    <td key={q.problemId} className="font-mono text-xs">
                      {by.has(q.problemId) ? `${by.get(q.problemId).score}` : '—'}
                    </td>
                  ))}
                  <td className="font-semibold">
                    {c.totalScore}/{c.maxScore}
                  </td>
                  <td>{c.submissionCount}</td>
                  <td>{c.eventTotal}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
