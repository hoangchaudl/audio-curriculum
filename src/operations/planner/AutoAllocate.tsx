// Auto Allocate: pick a batch, look at a proposed schedule, then save the reviewed part
// as private drafts. Nothing is written until the confirmation in the review step, and
// nothing about people's scores leaves this component's memory.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, getDocsFromServer } from 'firebase/firestore';
import { db } from '../../firebase';
import { card, input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useOpsEvaluations } from '../data';
import { useLanguage, useT } from '../language';
import type { OpsEvaluation } from '../model';
import { Banner } from '../pages';
import { Block, Input, Plan, Policy, TaskPlan, defaultPolicy, draftWrites, exceptions, fingerprint, needsPlan, preflight, saveable, solve } from './allocation';
import { Dialog, Field } from './dialogs';
import { Library } from './library';
import { fetchLibrary } from './libraryData';
import { COMPONENT_LABEL, COMPONENTS, Msg, STRATEGY_LABEL, STRATEGY_WEIGHTS, Strategy } from './matching';
import { Board, PlanError, STAGES, STAGE_LABEL, Stage, Write, effectiveDue, hours, isDate, mixOf, newId, remaining, todayInVietnam } from './model';

export interface Ghost extends Block { key: string; title: string; open: () => void; move: (memberId: string, date: string) => void }
type Save = (action: string, plan: (board: Board) => Write[], reason: string, partial: boolean) => Promise<boolean>;

const keyOf = (b: { taskId: string; memberId: string; date: string }) => `${b.taskId}|${b.memberId}|${b.date}`;
const short = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
const box = 'border rounded-xl p-2';
export const ghostStyle = (b: { pinned: boolean; tentative: boolean; previewOnly: boolean }) =>
  b.pinned ? 'border-solid border-brand bg-brand/10' : b.tentative || b.previewOnly ? 'border-dashed border-amber-500 bg-amber-500/10' : 'border-dotted border-brand';
const STRATEGY_HINT: Record<Strategy, string> = {
  balanced: 'Good fit, without piling work on one person', creative: 'Skill and genre fit come first',
  load: 'Free time comes first', continuity: 'Whoever already knows the title',
};
const WHY = { missing: 'Missing information', constraint: 'Blocked by a constraint', not_found: 'No plan found' } as const;

export const AutoAllocate: React.FC<{
  board: Board; library: Library | null; libraryLoaded: boolean; picked: Set<string>; setPicked: (s: Set<string>) => void;
  stale: boolean; conflicts: number; busy: boolean; save: Save; onGhosts: (g: Ghost[]) => void; onShow: (date: string) => void; onClose: () => void;
}> = ({ board, library, libraryLoaded, picked, setPicked, stale, conflicts, busy, save, onGhosts, onShow, onClose }) => {
  const t = useT();
  const { language } = useLanguage();
  const evaluations = useOpsEvaluations(true);
  const today = todayInVietnam();
  const [policy, setPolicy] = useState<Policy>(() => defaultPolicy(today));
  const [priority, setPriority] = useState<string[]>([]);
  const [splittable, setSplittable] = useState<string[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [pins, setPins] = useState<Input['pins']>([]);
  const [result, setResult] = useState<{ plan: Plan; asked: string; other: Plan | null; id: string } | null>(null);
  const [compareWith, setCompareWith] = useState<Strategy | ''>('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [editing, setEditing] = useState('');
  const [review, setReview] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  const [filter, setFilter] = useState({ q: '', stage: '', batch: '', due: '', priority: false });
  const [back, setBack] = useState(false); // on step 1 while a plan is kept
  const [tab, setTab] = useState<'tasks' | 'compare' | 'hours'>('tasks');
  const run = useRef(0);

  const evals: OpsEvaluation[] | null = evaluations.error ? null : evaluations.items;
  const smart = !!library || !!evals?.length;
  const ready = evaluations.loaded && libraryLoaded;
  const taskName = (id: string) => { const x = board.tasks.find(y => y.id === id); return x ? `${x.title} ${x.label} · ${t(STAGE_LABEL[x.stage])}` : id; };
  const personName = (id: string) => board.people.find(p => p.id === id)?.name ?? id;
  const day = (iso: string) => `${new Date(`${iso}T00:00:00`).toLocaleDateString(language, { weekday: 'short' })} ${short(iso)}`;
  const msg = ([text, values]: Msg) => t(text, values?.date ? { ...values, date: day(String(values.date)) } : values);

  const open = board.tasks.filter(x => needsPlan(board, x))
    .sort((a, b) => (effectiveDue(a) || '9999').localeCompare(effectiveDue(b) || '9999') || a.id.localeCompare(b.id));
  const chosen = open.filter(x => picked.has(x.id)).map(x => x.id);
  const asked = JSON.stringify([policy, chosen, priority, splittable, excluded, pins]);
  const current = useMemo(() => (ready ? fingerprint(board, smart ? library : null, smart ? evals : null) : ''), [ready, board, smart, library, evaluations.items, evaluations.error]);
  const outdated = !!result && result.plan.fingerprint !== current;
  const changed = !!result && result.asked !== asked;
  const badWindow = !isDate(policy.from) || !isDate(policy.to);

  const generate = (nextPins = pins) => {
    const token = ++run.current;
    const base: Input = {
      board, today, policy, taskIds: chosen, priority, splittable, excludedMembers: excluded, pins: nextPins,
      library: smart ? library : null, evaluations: smart ? evals : null,
    };
    const strategies: Policy[] = [policy, ...(compareWith && compareWith !== policy.strategy ? [{ ...policy, strategy: compareWith, weights: null }] : [])];
    const plans: Plan[] = [];
    let solver = solve({ ...base, policy: strategies[0] });
    setNote(''); setReview(false); setProgress({ done: 0, total: 1 });
    // Small slices so the page stays usable and Cancel works.
    const step = () => {
      if (token !== run.current) return;
      const started = Date.now();
      let next = solver.next();
      while (!next.done && Date.now() - started < 40) next = solver.next();
      if (!next.done) { setProgress(next.value as { done: number; total: number }); setTimeout(step); return; }
      plans.push(next.value);
      if (plans.length < strategies.length) { solver = solve({ ...base, policy: strategies[plans.length] }); setTimeout(step); return; }
      setProgress(null); setSkipped([]); setReasons({}); setBack(false);
      setResult({ plan: plans[0], other: plans[1] ?? null, asked: JSON.stringify([policy, chosen, priority, splittable, excluded, nextPins]), id: newId() });
      const first = plans[0].blocks[0];
      if (first) onShow(first.date);
    };
    setTimeout(step);
  };
  const cancel = () => { run.current++; setProgress(null); };
  useEffect(() => () => { run.current++; onGhosts([]); }, []);

  // Pinning, moving and resizing all pin a block, then regenerate the rest around it.
  const repin = (old: Block, next: Partial<Block> | null) => {
    const rest = (pins ?? []).filter(p => keyOf(p) !== keyOf(old));
    const out = next ? [...rest, { taskId: old.taskId, memberId: old.memberId, date: old.date, minutes: old.minutes, role: old.role, ...next }] : rest;
    setPins(out); setEditing(''); generate(out);
  };
  // Ghost cards call the newest repin, not the one from when they were drawn.
  const latest = useRef(repin);
  latest.current = repin;
  useEffect(() => {
    onGhosts((result?.plan.blocks ?? []).map(b => ({
      ...b, key: keyOf(b), title: taskName(b.taskId), open: () => setEditing(keyOf(b)),
      move: (memberId: string, date: string) => latest.current(b, { memberId, date }),
    })));
  }, [result, language, board]);

  const plan = result?.plan;
  const wanted = plan ? plan.tasks.map(x => x.taskId).filter(id => !skipped.includes(id)) : [];
  const ids = plan ? saveable(board, plan, wanted) : new Set<string>();
  const soft = plan && review ? exceptions(board, plan, ids) : new Map<string, string[]>();
  const saveBlocks = plan?.blocks.filter(b => ids.has(b.taskId) && !b.previewOnly) ?? [];
  const saveMinutes = saveBlocks.reduce((s, b) => s + b.minutes, 0);
  const needsReason = [...soft.keys()].some(id => !reasons[id]?.trim());
  const blocked = !plan || outdated || changed || !ids.size || needsReason || saveBlocks.length > 450;

  const commit = async () => {
    if (!plan || !result || saving) return;
    setSaving(true); setConfirming(false);
    try {
      // Matching inputs are read again from the server; the board is read again by commit().
      const [ratings, fresh] = await Promise.all([
        getDocsFromServer(collection(db, 'operationsEvaluations')).then(s => s.docs.map(d => ({ ...d.data(), id: d.id }) as OpsEvaluation)),
        fetchLibrary(),
      ]);
      const lib = smart && library ? fresh.library : null;
      const ok = await save('Auto allocate drafts', b => {
        if (fingerprint(b, lib, smart && evals ? ratings : null) !== plan.fingerprint) throw new PlanError('The schedule or matching data changed since this plan was made. Nothing was saved. Generate again.');
        return draftWrites(b, plan, ids, result.id, reasons);
      }, [...soft.keys()].map(id => `${id}: ${reasons[id]}`).join('; '), true);
      if (ok) {
        setNote(t('{count} drafts saved. Review changes to approve them; Undo removes the ones nobody has touched.', { count: saveBlocks.length }));
        setResult(null); setPins([]); setReview(false); setPicked(new Set([...picked].filter(id => !ids.has(id))));
      }
    } catch (e) {
      console.error('Planner: auto allocate', e);
      setNote(t('Could not read the latest data. Nothing was saved.'));
    } finally { setSaving(false); }
  };

  const num = (label: string, value: number | null, onChange: (n: number | null) => void, step = 1) => (
    <Field label={t(label)}><input type="number" min={0} step={step} value={value ?? ''} placeholder={t('Off')} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))} className={input} /></Field>
  );
  const check = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} />{t(label)}</label>
  );
  const set = (p: Partial<Policy>) => setPolicy(x => ({ ...x, ...p }));
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]);

  const shown = open.filter(x => (!filter.q || `${x.title} ${x.label}`.toLowerCase().includes(filter.q.toLowerCase()))
    && (!filter.stage || x.stage === filter.stage) && (!filter.batch || x.sheet?.batch === filter.batch)
    && (!filter.due || (effectiveDue(x) && effectiveDue(x) <= filter.due)) && (!filter.priority || priority.includes(x.id)));
  const batches = [...new Set(open.map(x => x.sheet?.batch).filter((b): b is string => !!b))].sort();
  const pre = ready && !badWindow && chosen.length ? preflight(board, chosen, today, policy) : null;
  const editBlock = plan?.blocks.find(b => keyOf(b) === editing);

  const summary = (p: Plan): [string, string][] => [
    ['Covered on time', `${p.metrics.covered} / ${p.metrics.tasks} ${t('tasks')}`],
    ['Proposed hours', hours(p.metrics.placedMinutes)],
    ['Hours still unplaced', hours(p.metrics.remainingMinutes)],
    ['Booking blocks', String(p.metrics.blocks)],
    ['Deadline risks', String(p.metrics.deadlineRisks)],
    ['Mix shortfall', hours(p.metrics.mixShortfall)],
    ['Tentative holds', hours(p.metrics.tentativeMinutes)],
    ['Protected for revisions', hours(p.metrics.reservedMinutes)],
  ];
  const pics = (p: Plan, id: string) => {
    const mine = p.blocks.filter(b => b.taskId === id);
    return mine.length ? mine.map(b => `${personName(b.memberId)} ${short(b.date)} ${hours(b.minutes)}`).join(', ') : t('Not scheduled');
  };

  const step = !result || back ? 1 : review ? 3 : 2;
  const chip = (b: Block) => (
    <button key={keyOf(b)} type="button" onClick={() => setEditing(keyOf(b))} aria-label={t('Change {name}, {date}', { name: personName(b.memberId), date: short(b.date) })}
      className={`rounded-lg border-2 px-2.5 py-1 text-xs font-bold hover:bg-brand/10 ${ghostStyle(b)}`}>
      {b.pinned && '📌 '}{personName(b.memberId)}, {day(b.date)}, {hours(b.minutes)}{b.role === 'support' && ` (${t('Support')})`}
    </button>
  );

  const taskRow = (x: TaskPlan) => {
    const blocks = plan!.blocks.filter(b => b.taskId === x.taskId);
    return (
      <li key={x.taskId} className="py-2.5 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <b className="text-sm mr-auto">{taskName(x.taskId)} <span className="font-normal text-xs text-gray-500">{x.due ? t('Due {date}', { date: day(x.due) }) : t('No due date')}</span></b>
          {blocks.map(chip)}
          {!blocks.length && <span className="text-xs font-bold text-ember">{t(x.status === 'conflict' ? 'Pin conflict' : WHY[x.why ?? 'constraint'])}</span>}
        </div>
        {x.blockers.map((m, i) => <p key={i} className="text-xs font-semibold text-ember">{msg(m)}</p>)}
        <details className="text-xs">
          <summary className="cursor-pointer text-gray-500 hover:text-gray-800">{t('Why this plan?')}</summary>
          <div className="mt-2 space-y-1">
            {x.choice && <p>{msg(x.choice)}</p>}
            <p className="text-gray-500">{t('{hours} left to place', { hours: hours(x.need) })}. {t('Deadline source')}: {t(x.dueSource)}</p>
            {x.warnings.map((m, i) => <p key={i} className="text-gray-600">{msg(m)}</p>)}
            {x.notes.map((m, i) => <p key={i} className="text-gray-500">{t(m[0], m[1]?.name ? { name: t(String(m[1].name)) } : m[1])}</p>)}
            {x.candidates.length > 0 && <>
              <table className="w-full text-left">
                <thead><tr className="text-gray-500 border-b">{['Person', 'Fit out of 100', 'Evidence', 'Room after plan'].map(h => <th key={h} className="pr-2 py-1 font-semibold">{t(h)}</th>)}</tr></thead>
                <tbody>
                  {x.candidates.map(c => {
                    const load = plan!.metrics.people.find(p => p.memberId === c.memberId)!;
                    const chosenOne = blocks.some(b => b.memberId === c.memberId);
                    return (
                      <tr key={c.memberId} className={`border-b border-gray-100 align-top ${chosenOne ? 'bg-brand/10' : ''}`}>
                        <td className="px-1 py-1 font-semibold">{personName(c.memberId)}{chosenOne && ' ✓'}</td>
                        <td className="pr-2 py-1 tabular-nums">{c.score === null ? t('No index') : c.score.toFixed(1)}</td>
                        <td className="pr-2 py-1">
                          {c.used.filter(k => k !== 'W').map(k => `${t(COMPONENT_LABEL[k])} ${Math.round(c.values[k]!)}`).join(', ') || t('Workload only')}
                          {c.coverage !== null && c.coverage < 1 && <span className="block text-gray-500">{t('Skill coverage {percent}%', { percent: Math.round(c.coverage * 100) })}</span>}
                          {c.reasons.map((r, i) => <span key={i} className="block text-gray-500">{msg(r)}</span>)}
                          {c.note && <span className="block text-ember">{msg(c.note)}</span>}
                        </td>
                        <td className="py-1 tabular-nums">{hours(Math.max(0, load.capacity - load.after))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="text-gray-500">{t('A relative fit for this one task, out of 100. Not a chance of success and not a rating of the person.')}</p>
            </>}
          </div>
        </details>
      </li>
    );
  };

  const missed = plan?.tasks.filter(x => x.status !== 'covered') ?? [];
  // One row per reason, so ten tasks with the same problem read as one thing to fix.
  const todo = [...missed.reduce((m, x) => {
    const reason = x.blockers[0] ? msg(x.blockers[0]) : t(WHY[x.why ?? 'constraint']);
    return m.set(reason, [...(m.get(reason) ?? []), taskName(x.taskId)]);
  }, new Map<string, string[]>())];
  const total = plan ? plan.metrics.placedMinutes + plan.metrics.remainingMinutes : 0;
  const steps = [t('Choose tasks'), t('Check the schedule'), t('Save drafts')];
  const differing = plan && result?.other ? plan.tasks.filter(x => pics(plan, x.taskId) !== pics(result.other!, x.taskId)) : [];
  const tabs: ['tasks' | 'compare' | 'hours', string][] = [['tasks', t('Task by task')], ...(result?.other ? [['compare', t('Compare strategies')] as ['compare', string]] : []), ['hours', t('Hours per person')]];
  const shownTab = tabs.some(([k]) => k === tab) ? tab : 'tasks';

  return (
    <section className={`${card} !p-5 space-y-4`} aria-label={t('Auto Allocate')}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-bold text-lg text-gray-900 mr-auto">{t('Auto Allocate')}</h2>
        <ol className="flex flex-wrap items-center gap-1 text-xs font-bold order-last w-full sm:order-none sm:w-auto">
          {steps.map((label, i) => (
            <li key={label} aria-current={step === i + 1 ? 'step' : undefined} className="flex items-center gap-1">
              <button type="button" disabled={i + 1 >= step} onClick={() => { if (i === 0) { setBack(true); setReview(false); } else setReview(false); }}
                className={`rounded-full pl-1 pr-3 py-1 flex items-center gap-1.5 ${step === i + 1 ? 'bg-brand text-white' : i + 1 < step ? 'text-gray-800 hover:bg-sky' : 'text-gray-400'}`}>
                <span className={`w-5 h-5 rounded-full grid place-items-center ${step === i + 1 ? 'bg-white/25' : 'bg-gray-100'}`}>{i + 1 < step ? '✓' : i + 1}</span>{label}
              </button>
            </li>
          ))}
        </ol>
        <button type="button" onClick={onClose} className={secondaryBtn}>{t('Close')}</button>
      </div>
      {import.meta.env.VITE_FIREBASE_EMULATORS === 'true' && <p className="text-xs text-gray-500">{t('Demo data: fictional people and titles from the local emulator.')}</p>}
      {ready && !smart && <Banner>{t('Capacity-only preview: no matching data, so nobody is ranked by skill or experience.')}</Banner>}
      {stale && step !== 1 && <p className="text-xs font-semibold text-ember">{t('Tracker data is missing or old, so free time may be overstated.')}</p>}
      {note && <p role="status" className="rounded-xl border border-emerald-500 bg-emerald-500/10 p-3 text-sm font-bold">{note}</p>}

      {step === 1 && <>
        <div className="rounded-2xl border p-4 space-y-3">
          <p className="text-base font-bold text-gray-900">
            {pre ? t('{count} tasks selected, {demand} of work', { count: chosen.length, demand: hours(pre.demand) }) : t('No tasks selected yet')}
            {pre && <span className="block text-sm font-normal text-gray-600">{t('The team has {free} confirmed free in this window.', { free: hours(pre.free) })}</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={chosen.length ? secondaryBtn : primaryBtn} onClick={() => setPicked(new Set([...picked, ...open.map(x => x.id)]))}>{t('Select all open tasks ({count})', { count: open.length })}</button>
            {!!chosen.length && <button type="button" className={secondaryBtn} onClick={() => setPicked(new Set())}>{t('Clear selection')}</button>}
            {!!pre?.unselectedMix.length && <button type="button" className={secondaryBtn} onClick={() => setPicked(new Set([...picked, ...pre.unselectedMix]))}>{t('Include linked mix tasks ({count})', { count: pre.unselectedMix.length })}</button>}
          </div>
          {pre && (pre.missingDue > 0 || pre.missingEstimate > 0 || pre.blocked > 0 || pre.unknownDays > 0 || conflicts > 0 || pre.overloaded.length > 0) && (
            <ul className="text-xs font-semibold text-ember space-y-0.5">
              {pre.missingDue > 0 && <li>{t('{count} tasks have no deadline and will be left out', { count: pre.missingDue })}</li>}
              {pre.missingEstimate > 0 && <li>{t('{count} tasks have no estimate and will be left out', { count: pre.missingEstimate })}</li>}
              {pre.blocked > 0 && <li>{t('{count} tasks are waiting for assets: preview only', { count: pre.blocked })}</li>}
              {pre.unknownDays > 0 && <li>{t('{count} person-days have no recorded availability and will not be used', { count: pre.unknownDays })}</li>}
              {conflicts > 0 && <li>{t('{count} Tracker conflicts', { count: conflicts })}</li>}
              {pre.overloaded.map(o => <li key={o.name + o.date}>{t('{name} is already {hours} over on {date}', { name: o.name, hours: hours(o.over), date: short(o.date) })}</li>)}
            </ul>
          )}
          <details>
            <summary className="cursor-pointer text-sm font-bold">{t('Pick tasks one by one')}</summary>
            <div className="mt-2 space-y-2">
              <div className="grid gap-2 grid-cols-2 sm:grid-cols-5">
                <Field label={t('Search title')}><input type="search" value={filter.q} onChange={e => setFilter({ ...filter, q: e.target.value })} className={input} /></Field>
                <Field label={t('Stage')}><select value={filter.stage} onChange={e => setFilter({ ...filter, stage: e.target.value })} className={input}><option value="">{t('All stages')}</option>{STAGES.map(s => <option key={s} value={s}>{t(STAGE_LABEL[s as Stage])}</option>)}</select></Field>
                <Field label={t('Delivery Batch')}><select value={filter.batch} onChange={e => setFilter({ ...filter, batch: e.target.value })} className={input}><option value="">{t('Everyone')}</option>{batches.map(b => <option key={b}>{b}</option>)}</select></Field>
                <Field label={t('Due by')}><input type="date" value={filter.due} onChange={e => setFilter({ ...filter, due: e.target.value })} className={input} /></Field>
                <div className="self-end pb-2">{check('Priority only', filter.priority, v => setFilter({ ...filter, priority: v }))}</div>
              </div>
              <button type="button" className={secondaryBtn} onClick={() => setPicked(new Set([...picked, ...shown.map(x => x.id)]))}>{t('Select all shown ({count})', { count: shown.length })}</button>
              <ul className="max-h-72 overflow-y-auto divide-y">
                {shown.map(x => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
                    <label className="flex items-center gap-2 mr-auto font-semibold">
                      <input type="checkbox" checked={picked.has(x.id)} onChange={() => { const next = new Set(picked); if (!next.delete(x.id)) next.add(x.id); setPicked(next); }} />
                      {taskName(x.id)}
                      <span className="font-normal text-xs text-gray-500">{hours(remaining(board, x))}, {effectiveDue(x) ? t('Due {date}', { date: short(effectiveDue(x)) }) : t('No due date')}</span>
                    </label>
                    <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={priority.includes(x.id)} onChange={() => setPriority(p => toggle(p, x.id))} />{t('Priority')}</label>
                    {policy.split && <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={splittable.includes(x.id)} onChange={() => setSplittable(p => toggle(p, x.id))} />{t('May split')}</label>}
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </div>

        <fieldset>
          <legend className="text-sm font-bold text-gray-900 mb-2">{t('What matters most?')}</legend>
          <div className="grid gap-2 sm:grid-cols-4">
            {(Object.keys(STRATEGY_LABEL) as Strategy[]).map(k => (
              <label key={k} className={`rounded-xl border p-3 cursor-pointer focus-within:ring-2 focus-within:ring-brand ${policy.strategy === k ? 'border-brand bg-brand/10' : 'hover:bg-sky'}`}>
                <input type="radio" name="strategy" className="sr-only" checked={policy.strategy === k} onChange={() => { set({ strategy: k, weights: null }); if (compareWith === k) setCompareWith(''); }} />
                <span className="block text-sm font-bold">{t(STRATEGY_LABEL[k])}</span>
                <span className="block text-xs text-gray-600">{t(STRATEGY_HINT[k])}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-2 grid-cols-2 sm:max-w-md">
          <Field label={t('Schedule from')}><input type="date" min={today} value={policy.from} onChange={e => set({ from: e.target.value })} className={input} /></Field>
          <Field label={t('Plan to')}><input type="date" min={policy.from} value={policy.to} onChange={e => set({ to: e.target.value })} className={input} /></Field>
        </div>

        <details>
          <summary className="cursor-pointer text-sm font-bold">{t('More settings')}</summary>
          <div className="mt-3 space-y-3">
            <div className="grid gap-2 grid-cols-2 sm:grid-cols-4">
              <Field label={t('Compare with')}><select value={compareWith} onChange={e => setCompareWith(e.target.value as Strategy | '')} className={input}><option value="">{t('Nothing')}</option>{Object.entries(STRATEGY_LABEL).map(([k, v]) => <option key={k} value={k} disabled={k === policy.strategy}>{t(v)}</option>)}</select></Field>
              {num('Daily production limit (hours)', policy.dailyLimitMinutes === null ? null : policy.dailyLimitMinutes / 60, n => set({ dailyLimitMinutes: n === null ? null : Math.round(n * 4) * 15 }), 0.25)}
              {num('Revision reserve (%)', policy.reservePercent, n => set({ reservePercent: n ?? 0 }))}
              {num('Review days before deadline', policy.leadDays, n => set({ leadDays: Math.max(0, Math.round(n ?? 0)) }))}
            </div>
            <div className="flex flex-wrap gap-4">
              {check('Engineers may take Creative', policy.engineersOnCreative, v => set({ engineersOnCreative: v }))}
              {check('One PIC may use several days', policy.multiDay, v => set({ multiDay: v }))}
              {check('Allow support splitting', policy.split, v => set({ split: v }))}
            </div>
            <fieldset className="flex flex-wrap gap-3 text-sm"><legend className="text-xs font-bold text-gray-600">{t('Leave out of this plan')}</legend>
              {board.people.map(p => <label key={p.id} className="flex items-center gap-1.5"><input type="checkbox" checked={excluded.includes(p.id)} onChange={() => setExcluded(x => toggle(x, p.id))} />{p.name}</label>)}
            </fieldset>
            {smart && (
              <details>
                <summary className="cursor-pointer text-xs font-bold">{t('Weights for this preview')}</summary>
                <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 mt-1">
                  {COMPONENTS.map(k => <React.Fragment key={k}>{num(COMPONENT_LABEL[k], (policy.weights ?? STRATEGY_WEIGHTS[policy.strategy])[k], n => set({ weights: { ...(policy.weights ?? STRATEGY_WEIGHTS[policy.strategy]), [k]: n ?? 0 } }))}</React.Fragment>)}
                </div>
                <button type="button" className={`${secondaryBtn} mt-1`} onClick={() => set({ weights: null })}>{t('Reset to the strategy')}</button>
              </details>
            )}
            {pre && (
              <div className="grid gap-3 sm:grid-cols-2 text-xs">
                <table className="text-left"><thead><tr>{['Stage', 'Needed', 'Free for it'].map(h => <th key={h} className="pr-3">{t(h)}</th>)}</tr></thead>
                  <tbody>{pre.stages.map(r => <tr key={r.stage}><td className="pr-3">{t(STAGE_LABEL[r.stage])}</td><td className="pr-3">{hours(r.demand)}</td><td className={r.demand > r.free ? 'text-ember font-bold' : ''}>{hours(r.free)}</td></tr>)}</tbody></table>
                <table className="text-left"><thead><tr>{['Due by', 'Needed', 'Team free'].map(h => <th key={h} className="pr-3">{t(h)}</th>)}</tr></thead>
                  <tbody>{pre.dates.map(d => <tr key={d.date}><td className="pr-3">{short(d.date)}</td><td className="pr-3">{hours(d.demand)}</td><td className={d.demand > d.free ? 'text-ember font-bold' : ''}>{hours(d.free)}</td></tr>)}</tbody></table>
              </div>
            )}
          </div>
        </details>

        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          {progress ? <>
            <progress value={progress.done} max={progress.total || 1} aria-label={t('Planning')} />
            <button type="button" className={secondaryBtn} onClick={cancel}>{t('Cancel')}</button>
          </> : <button type="button" className={primaryBtn} disabled={!ready || !chosen.length || badWindow} onClick={() => generate()}>{t(result ? 'Regenerate unpinned' : 'Make a proposed schedule')}</button>}
          {result && <button type="button" className={secondaryBtn} onClick={() => setBack(false)}>{t('Back to the schedule')}</button>}
          <span className="text-xs text-gray-500">{t('Nothing is saved until step 3.')}</span>
        </div>
      </>}

      {plan?.error && <Banner tone="error">{msg(plan.error)}</Banner>}
      {step !== 1 && outdated && <Banner tone="error">{t('The schedule or matching data changed after this plan was made. Regenerate before saving.')}</Banner>}
      {step !== 1 && changed && !outdated && <Banner>{t('Selection or settings changed. Regenerate before saving.')}</Banner>}
      {step === 2 && (outdated || changed) && !progress && <button type="button" className={primaryBtn} disabled={!chosen.length} onClick={() => generate()}>{t('Regenerate unpinned')}</button>}
      {step === 2 && progress && <progress value={progress.done} max={progress.total || 1} aria-label={t('Planning')} />}
      {step === 2 && plan?.pinConflicts.map(c => (
        <p key={keyOf(c.pin)} className="text-xs font-semibold text-ember">{t('Pin {task}: {name}, {date}, {hours}', { task: taskName(c.pin.taskId), name: personName(c.pin.memberId), date: short(c.pin.date), hours: hours(c.pin.minutes) })}. {msg(c.reason)}{' '}
          <button type="button" className="underline" onClick={() => repin({ ...c.pin, pinned: true, tentative: false, previewOnly: false }, null)}>{t('Unpin')}</button></p>
      ))}

      {step === 2 && plan && !plan.error && <>
        <div className="space-y-2">
          <p className="text-2xl font-bold text-gray-900 leading-tight">
            {t('{covered} of {total} tasks are scheduled before their deadline', { covered: plan.metrics.covered, total: plan.metrics.tasks })}
          </p>
          <div role="img" aria-label={t('{placed} of {total} hours placed', { placed: hours(plan.metrics.placedMinutes), total: hours(total) })} className="flex h-3 rounded-full overflow-hidden bg-rose">
            <div className="bg-brand" style={{ width: `${total ? (100 * (plan.metrics.placedMinutes - plan.metrics.tentativeMinutes)) / total : 0}%` }} />
            <div className="bg-amber-500" style={{ width: `${total ? (100 * plan.metrics.tentativeMinutes) / total : 0}%` }} />
          </div>
          <p className="text-sm text-gray-600">
            {t('{placed} of {total} hours placed', { placed: hours(plan.metrics.placedMinutes), total: hours(total) })}
            {plan.metrics.tentativeMinutes > 0 && `. ${t('{hours} of it is Mix waiting for Creative (orange)', { hours: hours(plan.metrics.tentativeMinutes) })}`}
          </p>
        </div>

        {todo.length > 0 && (
          <div className="rounded-2xl border border-ember/50 bg-rose/40 p-4 space-y-1.5">
            <h3 className="text-sm font-bold text-ember">{t('{count} tasks need you', { count: missed.length })}</h3>
            <ul className="space-y-1.5 text-sm">
              {todo.map(([reason, names]) => (
                <li key={reason}><b>{reason}</b><span className="block text-xs text-gray-700">{names.slice(0, 4).join(', ')}{names.length > 4 && ` +${names.length - 4}`}</span></li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={primaryBtn} disabled={outdated || changed || !!progress || !plan.blocks.length} onClick={() => setReview(true)}>{t('Continue to save')}</button>
          <button type="button" className={secondaryBtn} onClick={() => document.getElementById('planner-board')?.scrollIntoView({ block: 'start' })}>{t('See it on the calendar')}</button>
          {!!pins?.length && <button type="button" className={secondaryBtn} onClick={() => { setPins([]); generate([]); }}>{t('Unpin all ({count})', { count: pins.length })}</button>}
          <p className="text-xs text-gray-600 w-full">
            {t('Click any proposed card to change the person, day or hours.')}{' '}
            <span className="border-2 border-dotted border-brand rounded px-1">{t('Proposed')}</span>{' '}
            <span className="border-2 border-brand rounded px-1">📌 {t('Pinned')}</span>{' '}
            <span className="border-2 border-dashed border-amber-500 rounded px-1">{t('Tentative')}</span>
          </p>
        </div>

        <details>
          <summary className="cursor-pointer text-sm font-bold">{t('Details')}</summary>
          <div role="tablist" className="flex gap-1 mt-2 border-b">
            {tabs.map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={shownTab === k} onClick={() => setTab(k)}
                className={`px-3 py-2 text-sm font-bold border-b-2 ${shownTab === k ? 'border-brand text-gray-900' : 'border-transparent text-gray-500'}`}>{label}</button>
            ))}
          </div>
          <div role="tabpanel" className="max-h-[55vh] overflow-auto">
            {shownTab === 'tasks' && <ul className="divide-y">{[...plan.tasks].sort((a, b) => Number(a.status === 'covered') - Number(b.status === 'covered')).map(taskRow)}</ul>}
            {shownTab === 'compare' && (
              <table className="w-full text-xs text-left mt-2">
                <thead><tr className="border-b"><th className="pr-2 py-1" /><th className="pr-2">{t(STRATEGY_LABEL[policy.strategy])}</th><th>{t(STRATEGY_LABEL[compareWith as Strategy] ?? '')}</th></tr></thead>
                <tbody>
                  {summary(plan).map(([k, v], i) => <tr key={k} className="border-b border-gray-100"><th className="pr-2 py-1 font-semibold">{t(k)}</th><td className="pr-2">{v}</td><td>{summary(result!.other!)[i][1]}</td></tr>)}
                  <tr><th colSpan={3} className="pt-3 pb-1">{t('{count} tasks are scheduled differently', { count: differing.length })}</th></tr>
                  {differing.map(x => <tr key={x.taskId} className="border-b border-gray-100 align-top"><th className="pr-2 py-1 font-semibold">{taskName(x.taskId)}</th><td className="pr-2">{pics(plan, x.taskId)}</td><td>{pics(result!.other!, x.taskId)}</td></tr>)}
                </tbody>
              </table>
            )}
            {shownTab === 'hours' && (
              <ul className="space-y-2 mt-2">
                {plan.metrics.people.map(p => (
                  <li key={p.memberId} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-xs">
                    <b className="truncate">{personName(p.memberId)}</b>
                    <progress value={p.after} max={p.capacity || 1} aria-label={personName(p.memberId)} className="w-full h-2 accent-brand" />
                    <span className="tabular-nums">{hours(p.after)} / {hours(p.capacity)}{p.after > p.before && <span className="text-brand"> (+{hours(p.after - p.before)})</span>}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      </>}

      {step === 3 && plan && (
        <div className="space-y-3">
          <p className="text-sm text-gray-700">{t('These become private drafts. Existing bookings are not touched. Untick anything you want to leave out.')}</p>
          <ul className="max-h-[50vh] overflow-y-auto divide-y border-y">
            {plan.tasks.filter(x => x.status === 'covered').map(x => {
              const mine = plan.blocks.filter(b => b.taskId === x.taskId);
              const preview = mine.every(b => b.previewOnly);
              return (
                <li key={x.taskId} className="py-2 text-sm">
                  <label className="flex gap-2">
                    <input type="checkbox" disabled={preview} checked={ids.has(x.taskId)} onChange={() => setSkipped(s => toggle(s, x.taskId))} />
                    <span><b>{taskName(x.taskId)}</b><span className="block text-xs text-gray-600">{pics(plan, x.taskId)}</span>
                      {preview && <span className="block text-xs text-ember">{t('Preview only: assets are not ready')}</span>}
                      {!preview && !ids.has(x.taskId) && !skipped.includes(x.taskId) && <span className="block text-xs text-ember">{t('Needs its Creative blocks selected too')}</span>}
                    </span>
                  </label>
                  {soft.get(x.taskId) && <Field label={`${soft.get(x.taskId)!.map(r => t(r)).join(' ')} ${t('Reason for the exception')}`}><input value={reasons[x.taskId] ?? ''} maxLength={200} onChange={e => setReasons(r => ({ ...r, [x.taskId]: e.target.value }))} className={input} /></Field>}
                </li>
              );
            })}
          </ul>
          {saveBlocks.length > 450 && <p className="text-xs font-semibold text-ember">{t('Too many rows at once. Import in smaller batches.')}</p>}
          {needsReason && <p className="text-xs font-semibold text-ember">{t('Write a reason for the exception.')}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryBtn} disabled={blocked || busy || saving} onClick={() => setConfirming(true)}>
              {saving ? t('Saving…') : t('Save selected as drafts ({tasks} tasks, {hours})', { tasks: ids.size, hours: hours(saveMinutes) })}
            </button>
            <button type="button" className={secondaryBtn} onClick={() => setReview(false)}>{t('Back to the schedule')}</button>
          </div>
        </div>
      )}

      {editBlock && (
        <Dialog key={editing} title={taskName(editBlock.taskId)} onClose={() => setEditing('')} error="">
          <form className="space-y-3" onSubmit={e => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            repin(editBlock, { memberId: String(f.get('who')), date: String(f.get('date')), minutes: Math.round(Number(f.get('hours')) * 4) * 15 });
          }}>
            <Field label={t('Assign to')}><select name="who" defaultValue={editBlock.memberId} className={input}>{board.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field label={t('Day')}><input name="date" type="date" required defaultValue={editBlock.date} className={input} /></Field>
            <Field label={t('Hours')}><input name="hours" type="number" required min={0.25} step={0.25} defaultValue={editBlock.minutes / 60} className={input} /></Field>
            <p className="text-xs text-gray-600">{t('Pinning keeps this block and rearranges the rest around it.')}</p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={primaryBtn}>{t('Pin with these values')}</button>
              {editBlock.pinned && <button type="button" className={secondaryBtn} onClick={() => repin(editBlock, null)}>{t('Unpin')}</button>}
              <button type="button" className={secondaryBtn} onClick={() => { setPicked(new Set([...picked].filter(id => id !== editBlock.taskId))); setEditing(''); }}>{t('Exclude task')}</button>
            </div>
          </form>
        </Dialog>
      )}
      {confirming && (
        <Dialog title={t('Save drafts?')} onClose={() => setConfirming(false)} error="">
          <p className="text-sm">{t('{tasks} tasks, {blocks} booking blocks, {hours}. They stay private drafts until you approve them in Review changes.', { tasks: ids.size, blocks: saveBlocks.length, hours: hours(saveMinutes) })}</p>
          <button type="button" className={primaryBtn} disabled={blocked || busy || saving} onClick={commit}>{t('Save drafts')}</button>
        </Dialog>
      )}
    </section>
  );
};
