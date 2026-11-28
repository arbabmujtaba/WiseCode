import { useEffect, useMemo, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { NavLink, useNavigate, useParams } from 'react-router';
import { AlertCircle, ArrowLeft, Plus, Save, Trash2, X } from 'lucide-react';
import FormField from '../../components/ui/FormField';
import { DifficultyBadge, PageSpinner } from '../../components/ui';
import { useToast } from '../../components/ui/Toast';
import { errorMessage, host } from '../api';
import { EXAM_LANGUAGES } from '../lib';
import ProblemPicker from './ProblemPicker';

const DIFFS = ['easy', 'medium', 'hard'];
const num = (min, max) => z.coerce.number({ invalid_type_error: 'Enter a number' }).int('Whole number').min(min).max(max);

const schema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120),
  instructions: z.string().max(5000).optional(),
  durationMinutes: num(1, 1440),
  allowedLanguages: z.array(z.string()).min(1, 'Choose at least one language'),
  showResults: z.boolean(),
  pointsByDifficulty: z.object({ easy: num(0, 1000), medium: num(0, 1000), hard: num(0, 1000) }),
  groups: z
    .array(
      z.object({
        name: z.string().trim().min(1, 'Group name is required').max(40),
        mode: z.enum(['fixed', 'random']),
        problemIds: z.array(z.string()),
        counts: z.object({ easy: num(0, 50), medium: num(0, 50), hard: num(0, 50) }),
      })
    )
    .min(1, 'Add at least one group')
    .superRefine((groups, ctx) => {
      const seen = new Set();
      groups.forEach((g, i) => {
        const k = g.name.trim().toLowerCase();
        if (seen.has(k)) ctx.addIssue({ code: 'custom', path: [i, 'name'], message: 'Duplicate group name' });
        seen.add(k);
      });
    }),
});

const emptyGroup = (n) => ({ name: `Group ${String.fromCharCode(65 + n)}`, mode: 'fixed', problemIds: [], counts: { easy: 0, medium: 0, hard: 0 } });

// Same rules as the server's validateGroup: every problem needs hidden tests, and a random rule
// can't ask for more problems of a difficulty than the pool has.
const poolErrors = (group, problems) => {
  const errs = [];
  if (!group.problemIds.length) errs.push('The pool has no problems.');
  for (const id of group.problemIds) {
    const p = problems[id];
    if (p && !p.hiddenCount) errs.push(`"${p.title}" has no hidden test cases.`);
  }
  if (group.mode === 'random') {
    const c = group.counts || {};
    const total = DIFFS.reduce((n, d) => n + (Number(c[d]) || 0), 0);
    if (total < 1) errs.push('Choose how many easy/medium/hard questions each student gets.');
    for (const d of DIFFS) {
      const have = group.problemIds.filter((id) => problems[id]?.difficulty === d).length;
      if ((Number(c[d]) || 0) > have) errs.push(`Needs ${c[d]} ${d} problem(s) but the pool has ${have}.`);
    }
  }
  return errs;
};

function GroupEditor({ index, form, problems, cacheProblems, onRemove, canRemove }) {
  const { register, watch, setValue, formState } = form;
  const group = watch(`groups.${index}`);
  const selected = useMemo(() => new Set(group.problemIds), [group.problemIds]);
  const errs = poolErrors(group, problems);
  const fieldErr = formState.errors.groups?.[index];

  const toggle = (p) => {
    cacheProblems([p]);
    const ids = selected.has(p.id) ? group.problemIds.filter((x) => x !== p.id) : [...group.problemIds, p.id];
    setValue(`groups.${index}.problemIds`, ids, { shouldDirty: true });
  };
  const byDiff = DIFFS.map((d) => [d, group.problemIds.filter((id) => problems[id]?.difficulty === d).length]);

  return (
    <div className="space-y-3 rounded-box border border-base-300 bg-base-100 p-4" data-testid={`group-${index}`}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48">
          <FormField label="Group name" registration={register(`groups.${index}.name`)} error={fieldErr?.name?.message} />
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium">Question selection</span>
          <div className="join">
            {[
              ['fixed', 'Fixed list'],
              ['random', 'Random by difficulty'],
            ].map(([v, l]) => (
              <button
                key={v}
                type="button"
                className={`btn join-item btn-sm ${group.mode === v ? 'btn-primary' : ''}`}
                onClick={() => setValue(`groups.${index}.mode`, v, { shouldDirty: true })}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        {group.mode === 'random' &&
          DIFFS.map((d) => (
            <div key={d} className="w-24">
              <FormField label={`${d[0].toUpperCase()}${d.slice(1)}`} type="number" min={0} registration={register(`groups.${index}.counts.${d}`)} />
            </div>
          ))}
        <span className="flex-1" />
        {canRemove && (
          <button type="button" className="btn btn-ghost btn-sm text-error" onClick={onRemove}>
            <Trash2 size={14} /> Remove group
          </button>
        )}
      </div>
      <p className="text-xs text-base-content/60">
        {group.mode === 'fixed'
          ? 'Every student in this group gets all selected problems, in a shuffled order.'
          : 'Each student gets the chosen number of problems per difficulty, picked at random from the pool.'}{' '}
        Pool: {group.problemIds.length} ({byDiff.map(([d, n]) => `${n} ${d}`).join(', ')})
      </p>

      {group.problemIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {group.problemIds.map((id) => (
            <span key={id} className="badge badge-outline gap-1">
              {problems[id]?.title || id}
              {problems[id] && <DifficultyBadge difficulty={problems[id].difficulty} className="badge-xs" />}
              <button type="button" onClick={() => toggle(problems[id] || { id })} aria-label="Remove">
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <ProblemPicker selected={selected} onToggle={toggle} onSeen={cacheProblems} />
      {errs.length > 0 && (
        <ul className="space-y-0.5 text-sm text-error" data-testid="pool-errors">
          {errs.map((e) => (
            <li key={e}>• {e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ExamForm() {
  const { examId } = useParams();
  const editing = Boolean(examId);
  const navigate = useNavigate();
  const toast = useToast();
  const [loaded, setLoaded] = useState(!editing);
  const [problems, setProblems] = useState({});
  const [serverError, setServerError] = useState('');
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      title: '',
      instructions: '',
      durationMinutes: 90,
      allowedLanguages: EXAM_LANGUAGES.map((l) => l.id),
      showResults: false,
      pointsByDifficulty: { easy: 10, medium: 20, hard: 30 },
      groups: [emptyGroup(0)],
    },
  });
  const { register, handleSubmit, control, reset, watch, formState } = form;
  const groups = useFieldArray({ control, name: 'groups' });
  const cacheProblems = (list) =>
    setProblems((prev) => {
      const next = { ...prev };
      for (const p of list) if (p?.title) next[p.id] = p;
      return next;
    });

  useEffect(() => {
    if (!editing) return;
    host
      .exam(examId)
      .then((e) => {
        setProblems(e.problems || {});
        reset({
          title: e.title,
          instructions: e.instructions,
          durationMinutes: e.durationMinutes,
          allowedLanguages: e.allowedLanguages,
          showResults: e.showResults,
          pointsByDifficulty: e.pointsByDifficulty,
          groups: e.groups.map((g) => ({ ...g, counts: g.counts || { easy: 0, medium: 0, hard: 0 } })),
        });
        setLoaded(true);
      })
      .catch((err) => setServerError(errorMessage(err, 'Could not load the exam')));
  }, [editing, examId, reset]);

  const values = watch();
  const poolProblemCount = values.groups.reduce((n, g) => n + poolErrors(g, problems).length, 0);

  const onSubmit = async (v) => {
    setServerError('');
    if (poolProblemCount) {
      setServerError('Fix the problem pools before saving.');
      return;
    }
    const body = {
      ...v,
      groups: v.groups.map((g) => ({ name: g.name, mode: g.mode, problemIds: g.problemIds, ...(g.mode === 'random' ? { counts: g.counts } : {}) })),
    };
    try {
      const saved = editing ? await host.updateExam(examId, body) : await host.createExam(body);
      toast.success(editing ? 'Exam saved' : 'Exam created');
      navigate(`/host/${saved.id}`);
    } catch (err) {
      setServerError(errorMessage(err, 'Could not save the exam'));
    }
  };

  if (!loaded) return serverError ? <div className="alert alert-error">{serverError}</div> : <PageSpinner />;

  return (
    <form className="space-y-5" onSubmit={handleSubmit(onSubmit)} noValidate>
      <div className="flex items-center gap-3">
        <NavLink to={editing ? `/host/${examId}` : '/host'} className="btn btn-ghost btn-sm">
          <ArrowLeft size={14} />
        </NavLink>
        <h1 className="text-2xl font-bold">{editing ? 'Edit exam' : 'New exam'}</h1>
      </div>

      <section className="card border border-base-300 bg-base-100">
        <div className="card-body grid gap-4 md:grid-cols-2">
          <FormField label="Title" registration={register('title')} error={formState.errors.title?.message} />
          <FormField
            label="Duration (minutes)"
            type="number"
            min={1}
            registration={register('durationMinutes')}
            error={formState.errors.durationMinutes?.message}
          />
          <div className="md:col-span-2">
            <label className="mb-1.5 block text-sm font-medium" htmlFor="instructions">
              Instructions shown in the lobby
            </label>
            <textarea id="instructions" className="textarea w-full" rows={3} {...register('instructions')} />
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium">Allowed languages</span>
            <div className="flex gap-4">
              {EXAM_LANGUAGES.map((l) => (
                <label key={l.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="checkbox checkbox-sm" value={l.id} {...register('allowedLanguages')} /> {l.label}
                </label>
              ))}
            </div>
            {formState.errors.allowedLanguages && <p className="mt-1 text-xs text-error">{formState.errors.allowedLanguages.message}</p>}
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium">Points per question</span>
            <div className="flex gap-2">
              {DIFFS.map((d) => (
                <label key={d} className="input input-sm w-28">
                  <span className="text-xs capitalize opacity-60">{d}</span>
                  <input type="number" min={0} {...register(`pointsByDifficulty.${d}`)} />
                </label>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" className="toggle toggle-sm toggle-primary" {...register('showResults')} />
            Show scores to students during and after the exam
          </label>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Groups</h2>
          <button type="button" className="btn btn-sm" onClick={() => groups.append(emptyGroup(groups.fields.length))}>
            <Plus size={14} /> Add group
          </button>
        </div>
        <p className="text-sm text-base-content/60">Candidates are assigned to a group by the "group" column of the roll list CSV.</p>
        {formState.errors.groups?.message && <p className="text-sm text-error">{formState.errors.groups.message}</p>}
        {groups.fields.map((f, i) => (
          <GroupEditor
            key={f.id}
            index={i}
            form={form}
            problems={problems}
            cacheProblems={cacheProblems}
            canRemove={groups.fields.length > 1}
            onRemove={() => groups.remove(i)}
          />
        ))}
      </section>

      {serverError && (
        <div role="alert" className="alert alert-error alert-soft text-sm">
          <AlertCircle size={16} /> {serverError}
        </div>
      )}
      <div className="flex justify-end">
        <button className="btn btn-primary" disabled={formState.isSubmitting} data-testid="save-exam">
          {formState.isSubmitting ? <span className="loading loading-spinner loading-sm" /> : <Save size={16} />}
          {editing ? 'Save changes' : 'Create exam'}
        </button>
      </div>
    </form>
  );
}
