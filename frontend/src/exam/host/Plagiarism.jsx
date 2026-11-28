import { useEffect, useState } from 'react';
import { ScanSearch } from 'lucide-react';
import { useToast } from '../../components/ui/Toast';
import { errorCode, errorMessage, host } from '../api';
import { examLanguage, formatTime } from '../lib';
import { CodeView } from './common';

const pct = (x) => `${Math.round(x * 100)}%`;

export default function Plagiarism({ exam }) {
  const toast = useToast();
  const [report, setReport] = useState(null);
  const [threshold, setThreshold] = useState(80);
  const [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState(null);

  useEffect(() => {
    host
      .plagiarism(exam.id)
      .then((r) => {
        setReport(r);
        setThreshold(Math.round(r.threshold * 100));
      })
      .catch((e) => errorCode(e) !== 'REPORT_NOT_FOUND' && toast.error(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exam.id]);

  const run = async () => {
    setBusy(true);
    setCompare(null);
    try {
      setReport(await host.runPlagiarism(exam.id, threshold / 100));
    } catch (e) {
      toast.error(errorMessage(e, 'Plagiarism check failed'));
    } finally {
      setBusy(false);
    }
  };

  const open = async (p) => {
    setCompare({ loading: true, pair: p });
    try {
      setCompare({ pair: p, data: await host.comparePair(exam.id, p.problemId, p.a.attemptId, p.b.attemptId) });
    } catch (e) {
      toast.error(errorMessage(e));
      setCompare(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="input input-sm w-44">
          <span className="text-xs opacity-60">Threshold</span>
          <input type="number" min={1} max={100} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
          <span className="text-xs opacity-60">%</span>
        </label>
        <button className="btn btn-primary btn-sm" onClick={run} disabled={busy || !(threshold > 0 && threshold <= 100)} data-testid="run-plagiarism">
          {busy ? <span className="loading loading-spinner loading-xs" /> : <ScanSearch size={14} />} Run check
        </button>
        {report && (
          <span className="text-sm text-base-content/60">
            Last run {formatTime(report.createdAt)} at {pct(report.threshold)} ·{' '}
            {report.questions.map((q) => `${q.title}: ${q.compared} compared`).join(' · ')}
          </span>
        )}
      </div>
      <p className="text-xs text-base-content/50">
        Compares each student's final code per question (best submission, else latest draft) after removing comments, names and the
        start code. High similarity is a reason to look closer, not proof.
      </p>

      {report && (
        <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
          <table className="table table-sm" data-testid="plagiarism-pairs">
            <thead>
              <tr>
                <th>Similarity</th>
                <th>Question</th>
                <th>Student A</th>
                <th>Student B</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {report.pairs.map((p, i) => (
                <tr key={i} className={p.similarity >= 0.95 ? 'bg-error/10' : ''}>
                  <td className="font-semibold">{pct(p.similarity)}</td>
                  <td>{p.title}</td>
                  <td>
                    <span className="font-mono">{p.a?.rollNumber}</span> {p.a?.name}
                  </td>
                  <td>
                    <span className="font-mono">{p.b?.rollNumber}</span> {p.b?.name}
                  </td>
                  <td>
                    <button className="btn btn-ghost btn-xs" onClick={() => open(p)}>
                      Compare
                    </button>
                  </td>
                </tr>
              ))}
              {!report.pairs.length && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-base-content/50">
                    No pairs above the threshold.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {compare && (
        <section className="card border border-base-300 bg-base-100" data-testid="compare">
          <div className="card-body gap-3">
            <h3 className="card-title">
              {compare.pair.title} · {compare.data ? pct(compare.data.similarity) : '…'}
            </h3>
            {compare.loading ? (
              <span className="loading loading-spinner" />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {[compare.data.a, compare.data.b].map((s) => (
                  <div key={s.attemptId}>
                    <p className="mb-1 text-sm">
                      <span className="font-mono">{s.rollNumber}</span> {s.name} · {s.group} · {examLanguage(s.language).label} ·{' '}
                      {s.source === 'submission' ? 'best submission' : 'draft'}
                    </p>
                    <CodeView code={s.code} language={s.language} height={420} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
