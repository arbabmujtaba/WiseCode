import { useCallback, useEffect, useRef, useState } from 'react';
import { FileUp, Search, Trash2, Unlink, Upload, UserPlus } from 'lucide-react';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui';
import { useToast } from '../../components/ui/Toast';
import { errorMessage, host } from '../api';
import { formatTime } from '../lib';
import { StatusPill } from './common';

const SAMPLE = 'rollNumber,name,group\n21CS001,Asha Rao,Group A\n21CS002,Vikram Singh,Group B\n';

function Importer({ exam, onImported }) {
  const toast = useToast();
  const [csv, setCsv] = useState('');
  const [mode, setMode] = useState('merge');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const readFile = async (file) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return setError('The file is larger than 2 MB.');
    setCsv(await file.text());
    setPreview(null);
  };

  const check = async () => {
    setBusy(true);
    setError('');
    try {
      setPreview(await host.importCandidates(exam.id, csv, { dryRun: true, mode }));
    } catch (err) {
      setError(errorMessage(err, 'Could not read the CSV'));
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await host.importCandidates(exam.id, csv, { dryRun: false, mode });
      toast.success(`Imported: ${r.summary.create} new, ${r.summary.update} updated`);
      setCsv('');
      setPreview(null);
      onImported();
    } catch (err) {
      setError(errorMessage(err, 'Import failed'));
      if (err.response?.data?.errors) setPreview((p) => ({ ...(p || {}), errors: err.response.data.errors, summary: err.response.data.summary }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-base-content/60">
        Columns: <code>rollNumber,name,group</code>. Group names must match this exam's groups (
        {exam.groups.map((g) => g.name).join(', ')}).
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn btn-sm">
          <FileUp size={14} /> Choose file
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => readFile(e.target.files?.[0])} data-testid="csv-file" />
        </label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => (setCsv(SAMPLE), setPreview(null))}>
          Insert example
        </button>
        <select className="select select-sm w-48" value={mode} onChange={(e) => (setMode(e.target.value), setPreview(null))}>
          <option value="merge">Merge with existing</option>
          <option value="replace">Replace all candidates</option>
        </select>
      </div>
      <textarea
        className="textarea w-full font-mono text-xs"
        rows={6}
        placeholder={SAMPLE}
        value={csv}
        onChange={(e) => (setCsv(e.target.value), setPreview(null))}
        data-testid="csv-text"
      />
      <div className="flex gap-2">
        <button className="btn btn-sm" disabled={!csv.trim() || busy} onClick={check} data-testid="csv-preview">
          Preview
        </button>
        <button
          className="btn btn-primary btn-sm"
          disabled={!preview || preview.errors?.length > 0 || busy}
          onClick={commit}
          data-testid="csv-import"
        >
          {busy ? <span className="loading loading-spinner loading-xs" /> : <Upload size={14} />} Import
        </button>
      </div>
      {error && <div className="alert alert-error alert-soft text-sm">{error}</div>}
      {preview && (
        <div className="space-y-2" data-testid="csv-result">
          {preview.summary && (
            <p className="text-sm">
              {preview.summary.total} rows: {preview.summary.create} new, {preview.summary.update} updated, {preview.summary.unchanged}{' '}
              unchanged, <span className={preview.summary.errors ? 'font-semibold text-error' : ''}>{preview.summary.errors} with errors</span>
              {preview.summary.removed ? `, ${preview.summary.removed} existing removed` : ''}
            </p>
          )}
          {preview.errors?.length > 0 && (
            <ul className="max-h-40 overflow-y-auto rounded-lg bg-error/10 p-2 text-xs text-error">
              {preview.errors.map((e, i) => (
                <li key={i}>
                  Line {e.line}
                  {e.rollNumber ? ` (${e.rollNumber})` : ''}: {e.message}
                </li>
              ))}
            </ul>
          )}
          {preview.rows?.length > 0 && (
            <div className="max-h-56 overflow-auto rounded-lg border border-base-300">
              <table className="table table-xs">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Roll number</th>
                    <th>Name</th>
                    <th>Group</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.line}>
                      <td>{r.line}</td>
                      <td className="font-mono">{r.rollNumber}</td>
                      <td>{r.name}</td>
                      <td>{r.group}</td>
                      <td>{r.action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Add students one at a time: roll number, name, group, then Enter. The group stays selected for the next student.
function ManualAdd({ exam, onAdded }) {
  const toast = useToast();
  const groups = exam.groups.map((g) => g.name);
  const [rollNumber, setRollNumber] = useState('');
  const [name, setName] = useState('');
  const [group, setGroup] = useState(groups.length === 1 ? groups[0] : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rollRef = useRef(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const c = await host.addCandidate(exam.id, { rollNumber, name, group });
      toast.success(`Added ${c.rollNumber} (${c.name})`);
      setRollNumber('');
      setName('');
      onAdded();
      rollRef.current?.focus();
    } catch (err) {
      setError(errorMessage(err, 'Could not add the student'));
    } finally {
      setBusy(false);
    }
  };

  if (!groups.length) {
    return <div className="alert alert-warning alert-soft text-sm">Add at least one group to this exam before adding students.</div>;
  }

  return (
    <form className="space-y-3" onSubmit={submit} data-testid="manual-add">
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr_1fr_auto] sm:items-end">
        <label className="form-control">
          <span className="label-text mb-1 text-sm">1. Roll number</span>
          <input
            ref={rollRef}
            className="input input-sm w-full font-mono"
            value={rollNumber}
            onChange={(e) => setRollNumber(e.target.value)}
            placeholder="21CS001"
            maxLength={40}
            required
            autoFocus
            data-testid="manual-roll"
          />
        </label>
        <label className="form-control">
          <span className="label-text mb-1 text-sm">2. Name</span>
          <input
            className="input input-sm w-full"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Asha Rao"
            maxLength={100}
            required
            data-testid="manual-name"
          />
        </label>
        <label className="form-control">
          <span className="label-text mb-1 text-sm">3. Group</span>
          <select
            className="select select-sm w-full"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            required
            data-testid="manual-group"
          >
            <option value="" disabled>
              Choose group
            </option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={busy || !rollNumber.trim() || !name.trim() || !group}
          data-testid="manual-submit"
        >
          {busy ? <span className="loading loading-spinner loading-xs" /> : <UserPlus size={14} />} Add student
        </button>
      </div>
      <p className="text-xs text-base-content/60">Press Enter to add. The form clears for the next student and keeps the same group.</p>
      {error && <div className="alert alert-error alert-soft text-sm">{error}</div>}
    </form>
  );
}

function AddCandidates({ exam, onChanged }) {
  const [how, setHow] = useState('manual');
  return (
    <section className="card border border-base-300 bg-base-100">
      <div className="card-body gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="card-title">Add students</h2>
          <div role="tablist" className="tabs tabs-box tabs-sm w-fit">
            <button type="button" role="tab" className={`tab ${how === 'manual' ? 'tab-active' : ''}`} onClick={() => setHow('manual')}>
              One by one
            </button>
            <button type="button" role="tab" className={`tab ${how === 'csv' ? 'tab-active' : ''}`} onClick={() => setHow('csv')}>
              Import CSV
            </button>
          </div>
        </div>
        {how === 'manual' ? <ManualAdd exam={exam} onAdded={onChanged} /> : <Importer exam={exam} onImported={onChanged} />}
      </div>
    </section>
  );
}

export default function Candidates({ exam, onChanged }) {
  const toast = useToast();
  const [list, setList] = useState(null);
  const [search, setSearch] = useState('');
  const [confirm, setConfirm] = useState(null); // { kind: 'reset'|'delete', c }
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => host.candidates(exam.id, search).then((d) => setList(d.candidates)).catch(() => {}), [exam.id, search]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const act = async () => {
    setBusy(true);
    try {
      if (confirm.kind === 'reset') {
        const r = await host.resetBinding(exam.id, confirm.c.id);
        toast.success(`${confirm.c.rollNumber} can now sign in from a new computer${r.previousIp ? ` (was ${r.previousIp})` : ''}`);
      } else {
        await host.deleteCandidate(exam.id, confirm.c.id);
        toast.success(`${confirm.c.rollNumber} removed`);
      }
      setConfirm(null);
      load();
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err, 'Action failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {exam.status !== 'ended' && <AddCandidates exam={exam} onChanged={() => (load(), onChanged())} />}
      <section className="card border border-base-300 bg-base-100">
        <div className="card-body gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="card-title">Candidates {list && <span className="text-base-content/50">({list.length})</span>}</h2>
            <label className="input input-sm w-64">
              <Search size={14} className="opacity-50" />
              <input type="search" placeholder="Roll number, name or group" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
          </div>
          {list && !list.length && <EmptyState title="No candidates">Add students above, one by one or from a CSV file.</EmptyState>}
          {list?.length > 0 && (
            <div className="overflow-x-auto">
              <table className="table table-sm" data-testid="candidates-table">
                <thead>
                  <tr>
                    <th>Roll number</th>
                    <th>Name</th>
                    <th>Group</th>
                    <th>Status</th>
                    <th>Bound computer (IP)</th>
                    <th>Last sign-in</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono">{c.rollNumber}</td>
                      <td>{c.name}</td>
                      <td>{c.group}</td>
                      <td>
                        <StatusPill status={c.status} />
                      </td>
                      <td className="font-mono">{c.boundIp || '—'}</td>
                      <td>{formatTime(c.lastLoginAt)}</td>
                      <td className="text-right whitespace-nowrap">
                        {c.boundIp && (
                          <button className="btn btn-ghost btn-xs" onClick={() => setConfirm({ kind: 'reset', c })}>
                            <Unlink size={12} /> Reset IP
                          </button>
                        )}
                        {c.status === 'not_logged_in' && (
                          <button className="btn btn-ghost btn-xs text-error" onClick={() => setConfirm({ kind: 'delete', c })} aria-label="Remove">
                            <Trash2 size={12} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
      <ConfirmDialog
        open={!!confirm}
        busy={busy}
        title={confirm?.kind === 'reset' ? `Reset ${confirm?.c.rollNumber}'s computer binding?` : `Remove ${confirm?.c.rollNumber}?`}
        tone={confirm?.kind === 'reset' ? 'btn-warning' : 'btn-error'}
        confirmLabel={confirm?.kind === 'reset' ? 'Reset binding' : 'Remove'}
        onConfirm={act}
        onCancel={() => !busy && setConfirm(null)}
      >
        {confirm?.kind === 'reset'
          ? 'The student is signed out and can sign in again from any lab computer. Their work and time are kept.'
          : 'The candidate is removed from this exam.'}
      </ConfirmDialog>
    </div>
  );
}
