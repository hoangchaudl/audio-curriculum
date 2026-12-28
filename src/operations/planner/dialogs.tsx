// Planner dialogs. Native <dialog>: focus trap and Escape come from the browser.
import React, { useEffect, useRef, useState } from 'react';
import { input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useLanguage, useT } from '../language';
import type { OpsContent } from '../model';
import { Banner } from '../pages';
import {
  Board, Booking, Day, KINDS, KIND_LABEL, Kind, NewTask, STAGES, STAGE_LABEL, STATE_LABEL, Stage, addDays, addTasks, allocate,
  allocated, allocateDays, approve, checkDays, dayId, dayLoad, deliverableIdOf, formatChanges, hours, isWeekend, keepBooking, markEntered,
  pendingChanges, edited, putTask, remaining, setLocked, slug, todayInVietnam, trackerQueue, unallocate,
  isDate, studioClosed, studioDays, workdays, PlanError, applyWrites, bookingDays, spread,
} from './model';
import {
  DEADLINE_FIELDS, Mapping, Snapshot, TRACKER_FIELDS, TRACKER_TEMPLATE, addAsSeparate, applyDeadlineChanges, applySnapshot,
  guessMapping, keepTracker, parseTable, readDeadlines, readSnapshot, reconcile,
} from './imports';
import { useSheetMeta } from './data';
import type { Run } from './Planner';
import { ExperiencePanel } from './Experience';
import { Library, findTitle } from './library';
import type { Slot } from './matching';
import { DeadlineSheet } from './DeadlineSheet';

// The team's Production Tracker: official bookings are made there, by hand for now.
export const TRACKER_URL = 'https://tracker-dashboard-opal.vercel.app/operations#cal-dept';

interface Common { board: Board; run: Run; busy: boolean; error: string; onClose: () => void }

export const Dialog: React.FC<{ title: string; onClose: () => void; error: string; wide?: boolean; children: React.ReactNode }> = ({ title, onClose, error, wide, children }) => {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}
      className={`m-auto w-[calc(100%-2rem)] ${wide ? 'max-w-4xl' : 'max-w-md'} max-h-[90vh] rounded-2xl border bg-page text-ink p-5 backdrop:bg-black/50`}>
      <div className="flex items-start gap-3 mb-3">
        <h2 className="font-bold text-lg text-gray-900 mr-auto">{title}</h2>
        <button type="button" onClick={onClose} aria-label={t('Close')} className="w-7 h-7 rounded-full bg-gray-100 text-gray-600 text-xs font-bold">✕</button>
      </div>
      {error && <div className="mb-3"><Banner tone="error">{t(error)}</Banner></div>}
      <div className="space-y-3">{children}</div>
    </dialog>
  );
};

export const PTO_STRIPES = 'bg-[repeating-linear-gradient(-45deg,transparent,transparent_6px,rgb(128_128_128/.18)_6px,rgb(128_128_128/.18)_8px)]';

export const StudioOffDialog: React.FC<Common> = ({ board, run, busy, error, onClose }) => {
  const t = useT();
  const [from, setFrom] = useState(todayInVietnam());
  const [to, setTo] = useState(from);
  const dates = isDate(from) && isDate(to) ? workdays(from, to) : [];
  // Reopening only touches days closed by hand, so custom hours on other days stay.
  const closed = dates.filter(d => studioClosed(board, d));
  const booked = board.bookings.filter(b => !b.removal && dates.includes(b.date)).length;
  const save = async (off: boolean) => {
    const list = off ? dates : closed;
    if (await run(off ? 'Mark studio off' : 'Reopen studio', b => list.flatMap(date => studioDays(b, date, off)).map(d => ({ col: 'plannerDays' as const, id: d.id, data: d })))) onClose();
  };
  return (
    <Dialog title={t('Studio Off')} onClose={onClose} error={error}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('From')}><input type="date" value={from} onChange={e => { setFrom(e.target.value); if (to < e.target.value || to === from) setTo(e.target.value); }} className={input} /></Field>
        <Field label={t('To')}><input type="date" min={from} value={to} onChange={e => setTo(e.target.value)} className={input} /></Field>
      </div>
      <p className="text-xs text-gray-600">{t('{count} working days · weekends are skipped', { count: dates.length })}</p>
      {booked > 0 && <p className="text-xs font-semibold text-ember">⚠ {t('{count} bookings are on those days and will show as over capacity.', { count: booked })}</p>}
      <div className="flex flex-wrap gap-2">
        <button disabled={busy || !dates.length} onClick={() => save(true)} className={`${primaryBtn} disabled:opacity-50`}>{t('Mark as holiday')}</button>
        <button disabled={busy || !closed.length} onClick={() => save(false)} className={`${secondaryBtn} disabled:opacity-50`}>{t('Reopen')}</button>
      </div>
    </Dialog>
  );
};

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block text-xs font-bold text-gray-600 space-y-1"><span className="block">{label}</span>{children}</label>
);
const Lines: React.FC<{ items: string[]; tone: string }> = ({ items, tone }) => {
  const t = useT();
  return items.length ? <ul className={`text-xs font-semibold ${tone}`}>{items.map(x => <li key={x}>⚠ {t(x)}</li>)}</ul> : null;
};

type Prefill = { role?: Booking['role']; plan?: Slot[] }; // from Suggest PIC
export const AllocateDialog: React.FC<Common & Prefill & { taskId: string; memberId?: string; date?: string; bookingId?: string; defaultDate: string; library: Library }> = (
  { board, run, busy, error, onClose, taskId, memberId, date, bookingId, defaultDate, library, role: suggestedRole, plan },
) => {
  const t = useT();
  const task = board.tasks.find(x => x.id === taskId);
  const old = board.bookings.find(x => x.id === bookingId);
  const [who, setWho] = useState(memberId ?? old?.memberId ?? board.people[0]?.id ?? '');
  const [when, setWhen] = useState(date ?? old?.date ?? defaultDate);
  const [hrs, setHrs] = useState(() => {
    if (old) return String(old.minutes / 60);
    if (plan?.length) return String(plan[0].minutes / 60);
    const p = board.people.find(x => x.id === who);
    const left = task ? remaining(board, task) : 0;
    const free = p ? dayLoad(board, p, when).free : 0;
    return String((Math.min(left, free || left) || 15) / 60);
  });
  const [role, setRole] = useState<Booking['role']>(old?.role ?? suggestedRole ?? 'primary');
  const [later, setLater] = useState(() => (plan ?? []).slice(1).map(s => ({ date: s.date, hrs: String(s.minutes / 60) })));
  const [reason, setReason] = useState('');
  const [until, setUntil] = useState('');
  const [mode, setMode] = useState<'perDay' | 'total'>('perDay');
  const [total, setTotal] = useState(() => String((task ? remaining(board, task) : 0) / 60));

  const done = async (ok: Promise<boolean>) => { if (await ok) onClose(); };
  const title = old ? `${old.title} ${old.label}` : task ? `${task.title} ${task.label}` : '';

  // A booking whose task isn't on the board (imported from the Tracker) can only be locked or removed.
  const a = { bookingId, taskId, memberId: who, date: when, minutes: Math.round(Number(hrs) * 60), role };
  // The other suggested days only stand while the person and first day are the suggested ones.
  const suggested = !!plan?.length && who === memberId && when === date;
  const person = board.people.find(p => p.id === who);
  // Only a new booking can repeat or share out a total; editing changes one day.
  const fresh = !old && !suggested;
  const sharing = fresh && mode === 'total';
  const end = fresh && isDate(until) && isDate(when) ? until : '';
  const range = person && end > when ? bookingDays(board, person, when, end) : [when];
  // 30 working days at most, and workdays() looks no further than 100 calendar days.
  const rangeError = end && end < when ? 'The repeat-until date is before the first day.'
    : end && (range.length > 30 || end > addDays(when, 99)) ? 'Choose a range of 30 working days or less.' : '';
  // A refused range is not added up: it may have been cut short.
  const days = rangeError ? [when] : range;
  const asked = Math.round(Number(total) * 60);
  const askedValid = asked > 0 && asked % 15 === 0;
  const free = days.map(d => (person ? dayLoad(board, person, d, bookingId).free : 0));
  const shares = sharing && askedValid && !rangeError ? spread(asked, free) : null;
  const unfit = sharing && askedValid && !rangeError && !shares && days.length > 1;
  // A total on a single day is just that day's hours, so the usual per day errors explain it.
  const list = sharing
    ? (shares ? days.map((d, i) => ({ ...a, date: d, minutes: shares[i] })).filter(x => x.minutes > 0) : [{ ...a, minutes: asked }])
    : [...days.map(d => ({ ...a, date: d })), ...(suggested ? later.filter(x => Number(x.hrs) > 0).map(x => ({ ...a, date: x.date, minutes: Math.round(Number(x.hrs) * 60) })) : [])];
  const check = task && !unfit && !rangeError ? checkDays(board, list) : { errors: [], soft: [], notes: [] };
  const moved = suggested && person ? plan!.map(s => ({ ...s, now: dayLoad(board, person, s.date).free })).filter(s => s.now - (s.now % 15) !== s.free) : [];
  // What is left to place before this booking; the one being edited does not count against itself.
  const left = task ? Math.max(0, task.estimatedMinutes - allocated(board, task.id, bookingId)) : 0;
  const booking = sharing ? asked : list.reduce((s, x) => s + x.minutes, 0);
  const over = booking - left;
  // Says by how much, instead of the model's general estimate error.
  const errors = check.errors.filter(x => !(over > 0 && x === 'More than the task estimate.'));
  const blocked = !task || !!rangeError || unfit || check.errors.length > 0 || (check.soft.length > 0 && !reason.trim());

  return (
    <Dialog title={title} onClose={onClose} error={error}>
      {old && <p className="text-xs font-semibold text-gray-600">{t(old.source === 'tracker' ? 'From the Tracker' : 'Planned in Audio Hub')} · {t(old.removal ? 'To be removed' : STATE_LABEL[old.state])}</p>}
      {old?.removal ? (
        <button disabled={busy} className={secondaryBtn} onClick={() => done(run('Keep booking', b => keepBooking(b, old.id)))}>{t('Keep this booking after all')}</button>
      ) : old?.locked ? (
        <>
          <p className="text-sm text-gray-700">{t('Locked. Unlocking lets you plan a change; the Tracker still has the original until you update it there.')}</p>
          <button disabled={busy} className={secondaryBtn} onClick={() => run('Unlock booking', b => setLocked(b, old.id, false))}>{t('Unlock')}</button>
        </>
      ) : (
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (!blocked) done(run(old ? 'Move booking' : 'Allocate', b => allocateDays(b, list, reason), reason)); }}>
          {task && <>
            <Field label={t('Assign to')}>
              <select value={who} onChange={e => setWho(e.target.value)} className={input}>
                {board.people.map(p => <option key={p.id} value={p.id}>{p.name}{p.eligibleStages.includes(task.stage) ? '' : ` (${t('not for this stage')})`}</option>)}
              </select>
            </Field>
            {fresh && (
              <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
                <legend className="text-xs font-bold text-gray-600 mb-1">{t('Allocation mode')}</legend>
                {([['perDay', 'Hours per day'], ['total', 'Distribute total hours']] as const).map(([k, label]) => (
                  <label key={k} className="flex items-center gap-1.5"><input type="radio" name="allocation-mode" className="accent-brand" checked={mode === k} onChange={() => setMode(k)} />{t(label)}</label>
                ))}
              </fieldset>
            )}
            <Field label={t('Day')}><input type="date" required value={when} onChange={e => setWhen(e.target.value)} className={input} /></Field>
            <Field label={t(sharing ? 'Total hours (15 minute steps) · {left} left to place' : 'Hours per day (15 minute steps) · {left} left to place', { left: hours(left) })}>
              <input type="number" required min={0.25} step={0.25} value={sharing ? total : hrs} onChange={e => (sharing ? setTotal : setHrs)(e.target.value)} className={input} />
            </Field>
            {fresh && <Field label={t('Repeat until (optional)')}><input type="date" min={when} value={until} onChange={e => setUntil(e.target.value)} className={input} /></Field>}
            <Field label={t('Role')}>
              <select value={role} onChange={e => setRole(e.target.value as Booking['role'])} className={input}>
                <option value="primary">{t('Primary PIC')}</option><option value="support">{t('Support')}</option>
              </select>
            </Field>
            {suggested && later.length > 0 && (
              <fieldset className="space-y-1.5 border rounded-xl p-2">
                <legend className="text-xs font-bold text-gray-600">{t('Also save these days as drafts (0 hours skips a day)')}</legend>
                {later.map((x, i) => (
                  <label key={x.date} className="flex items-center gap-2 text-sm font-semibold">
                    <span className="mr-auto">{x.date}</span>
                    <input type="number" min={0} step={0.25} value={x.hrs} aria-label={t('Hours on {date}', { date: x.date })} className={`${input} !w-24`}
                      onChange={e => setLater(l => l.map((y, j) => (j === i ? { ...y, hrs: e.target.value } : y)))} />
                  </label>
                ))}
              </fieldset>
            )}
            {end > when && !rangeError && booking > 0 && (
              <div className="rounded-xl border p-2.5 text-xs space-y-1.5" role="status">
                <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 font-semibold">
                  {([
                    sharing ? ['Total hours', hours(asked)] : ['Hours per day', hours(a.minutes)],
                    ['Working days', t('{count} days', { count: days.length })],
                    ['Total allocation', hours(booking)],
                    ['Remaining estimate', hours(left)],
                  ] as const).map(([k, v]) => <React.Fragment key={k}><dt className="text-gray-600">{t(k)}</dt><dd className="text-right">{v}</dd></React.Fragment>)}
                </dl>
                {!unfit && (
                  <ul className="border-t pt-1.5 max-h-32 overflow-y-auto" aria-label={t('Daily breakdown')}>
                    {days.map((d, i) => (
                      <li key={d} className="flex justify-between gap-3">
                        <span>{d.slice(8)}/{d.slice(5, 7)}/{d.slice(0, 4)}</span>
                        <span className={!sharing && a.minutes > free[i] ? 'font-bold text-ember' : ''}>
                          {hours(sharing ? shares?.[i] ?? 0 : a.minutes)} <span className="text-gray-500 font-normal">· {t('{hours} free', { hours: hours(free[i]) })}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div aria-live="polite" className="text-xs font-semibold space-y-1">
              {over > 0 && <p className="text-ember">⚠ {t('Exceeds remaining estimate by {hours}.', { hours: hours(over) })}</p>}
              {unfit && <p className="text-ember">⚠ {t('Only {free} free on these days, so {total} does not fit.', { free: hours(free.reduce((s, f) => s + f - (f % 15), 0)), total: hours(asked) })}</p>}
              {sharing && !askedValid && <p className="text-ember">⚠ {t('Hours must be positive, in 15 minute steps.')}</p>}
              {!blocked && over <= 0 && <p className="text-gray-600">{t('{hours} remaining after allocation.', { hours: hours(-over) })}</p>}
            </div>
            {rangeError && <Lines items={[rangeError]} tone="text-ember" />}
            {moved.map(s => <p key={s.date} className="text-xs font-semibold text-ember">⚠ {t('The schedule changed: free time on {date} was {before}, now {after}.', { date: s.date, before: hours(s.free), after: hours(s.now) })}</p>)}
            <Lines items={errors.filter(x => !(sharing && !askedValid && x === 'Hours must be positive, in 15 minute steps.'))} tone="text-ember" />
            <Lines items={check.soft} tone="text-ember" />
            <Lines items={check.notes} tone="text-gray-600" />
            {check.soft.length > 0 && <Field label={t('Reason for the exception')}><input value={reason} onChange={e => setReason(e.target.value)} maxLength={500} className={input} /></Field>}
            <button type="submit" disabled={busy || blocked} className={`${primaryBtn} disabled:opacity-50`}>{busy ? t('Saving…') : list.length > 1 ? t('Save {count} drafts', { count: list.length }) : t('Save draft')}</button>
          </>}
        </form>
      )}
      {task && !old?.removal && !old?.locked && (
        <details className="border-t pt-3">
          <summary className="cursor-pointer text-sm font-bold">{t('Experience')}</summary>
          <div className="mt-2"><ExperiencePanel library={library} task={task} people={board.people} onPick={setWho} /></div>
        </details>
      )}
      {old && !old.removal && (
        <div className="flex gap-2 border-t pt-3">
          {!old.locked && <button disabled={busy} className={secondaryBtn} onClick={() => done(run('Lock booking', b => setLocked(b, old.id, true)))}>{t('Lock')}</button>}
          {!old.locked && <button disabled={busy} className={`${secondaryBtn} !text-ember`} onClick={() => done(run('Return to backlog', b => unallocate(b, old.id)))}>{t('Return hours to backlog')}</button>}
        </div>
      )}
    </Dialog>
  );
};

// With `at`, the new task is also booked on that person and day, in the same save.
export const TaskDialog: React.FC<Common & { task?: Board['tasks'][number]; at?: { memberId: string; date: string }; titles: OpsContent[]; library: Library }> = ({ board, run, busy, error, onClose, task, at, titles, library }) => {
  const t = useT();
  const [f, setF] = useState({
    title: task?.title ?? '', kind: (task?.kind ?? 'trailer') as Kind, label: task?.label ?? '', stage: (task?.stage ?? 'creative') as Stage,
    category: task?.category ?? '', hours: task ? String(task.estimatedMinutes / 60) : '4', due: task?.due ?? '', dueReason: task?.dueReason ?? '',
    scope: task?.scope ?? 'production', etc: task?.etcMinutes == null ? '' : String(task.etcMinutes / 60), mix: true, mixHours: '2', assetsReady: task?.assetsReady ?? false,
  });
  const [opened] = useState(f);
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }));
  const overridden = !!task?.sheetDue && f.due !== task.sheetDue;
  const [reason, setReason] = useState('');
  const newTasks = (b: Board) => {
    // A library title brings its stable id, canonical name and genres with it.
    const known = findTitle(library.titles, { title: f.title });
    const n: NewTask = {
      title: known?.name ?? f.title, titleId: known?.id, genreTags: known?.genreTags, kind: f.kind, label: f.label, stage: f.stage,
      estimatedMinutes: Math.round(Number(f.hours) * 60), due: f.due, scope: f.stage === 'internal' ? 'internal' : f.scope,
    };
    return addTasks(b, [n], f.stage === 'creative' && f.mix ? Math.round(Number(f.mixHours) * 60) : 0);
  };
  const booking = (b: Board) => {
    const writes = newTasks(b);
    const made = writes.find(w => (w.data as Board['tasks'][number]).stage === f.stage);
    if (!made) throw new PlanError('These tasks already exist.');
    const a = { taskId: made.id, memberId: at!.memberId, date: at!.date, minutes: Math.round(Number(f.hours) * 60), role: 'primary' as const };
    return { writes, a, board: applyWrites(b, writes) };
  };
  // Warnings for the booking, shown before saving. An unfinished form is left to the browser's own checks.
  let check = { errors: [] as string[], soft: [] as string[], notes: [] as string[] };
  if (at && f.title.trim()) try { const x = booking(board); check = checkDays(x.board, [x.a]); } catch (e) { if (e instanceof PlanError) check.errors = [e.message]; }
  const blocked = check.errors.length > 0 || (check.soft.length > 0 && !reason.trim());
  const who = at && board.people.find(p => p.id === at.memberId)?.name;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (overridden && !f.dueReason.trim()) return;
    const minutes = Math.round(Number(f.hours) * 60);
    const ok = task
      ? await run('Edit task', b => {
        const patch = (x: typeof f) => ({
          estimatedMinutes: Math.round(Number(x.hours) * 60), due: x.due,
          dueReason: task.sheetDue && x.due !== task.sheetDue ? x.dueReason.trim() : '', assetsReady: x.assetsReady, scope: x.scope,
          category: x.category.trim(), etcMinutes: x.etc === '' ? null : Math.round(Number(x.etc) * 4) * 15,
        });
        const change = edited(patch(opened), patch(f));
        // A new date always travels with its reason.
        if (change.due !== undefined) change.dueReason = patch(f).dueReason;
        return [putTask({ ...b.tasks.find(x => x.id === task.id)!, ...change })];
      }, f.dueReason)
      : at
        ? !blocked && await run('New Task', b => {
          const x = booking(b);
          return [...x.writes, ...allocate(x.board, x.a, reason)];
        }, reason)
        : await run('New Task', newTasks);
    if (ok) onClose();
  };
  const remove = async () => {
    if (!task || !window.confirm(t('Delete this task?'))) return;
    if (await run('Delete task', () => [{ col: 'plannerTasks', id: task.id, data: null }])) onClose();
  };
  const mixExists = board.tasks.some(x => x.stage === 'mix' && x.deliverableId === deliverableIdOf(slug(f.title), f.kind, f.label));
  return (
    <Dialog title={task ? `${task.title} ${task.label}` : at ? `${t('New Task')} · ${who} · ${at.date.slice(8)}/${at.date.slice(5, 7)}` : t('New Task')} onClose={onClose} error={error}>
      <form onSubmit={save} className="space-y-3">
        {task && task.stage !== 'internal' && <Field label={t('Task category')}><input maxLength={40} placeholder={t('Dialogue, SFX, QC…')} value={f.category} onChange={e => set({ category: e.target.value })} className={input} /></Field>}
        {!task && <>
          <Field label={t('Title or work name')}>
            <input required maxLength={200} list="planner-titles" value={f.title} onChange={e => set({ title: e.target.value })} className={input} />
            <datalist id="planner-titles">{[...new Set([...titles.map(c => c.title), ...library.titles.map(x => x.name)])].map(x => <option key={x} value={x} />)}</datalist>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('Deliverable')}><select value={f.kind} onChange={e => set({ kind: e.target.value as Kind })} className={input}>{KINDS.map(k => <option key={k} value={k}>{t(KIND_LABEL[k])}</option>)}</select></Field>
            <Field label={t('Episode or trailer number')}><input maxLength={60} placeholder="T4B, E68" value={f.label} onChange={e => set({ label: e.target.value })} className={input} /></Field>
          </div>
          <Field label={t('Stage')}><select value={f.stage} onChange={e => set({ stage: e.target.value as Stage })} className={input}>{STAGES.map(s => <option key={s} value={s}>{t(STAGE_LABEL[s])}</option>)}</select></Field>
        </>}
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('Estimate (hours)')}><input type="number" required min={0.25} step={0.25} value={f.hours} onChange={e => set({ hours: e.target.value })} className={input} /></Field>
          <Field label={t('Due date')}><input type="date" value={f.due} onChange={e => set({ due: e.target.value })} className={input} /></Field>
        </div>
        {task && <Field label={t('Hours still needed (optional, overrides the forecast)')}><input type="number" min={0} step={0.25} value={f.etc} onChange={e => set({ etc: e.target.value })} className={input} /></Field>}
        {overridden && <Field label={t('Why differ from the sheet date {date}?', { date: task!.sheetDue })}><input required value={f.dueReason} onChange={e => set({ dueReason: e.target.value })} maxLength={500} className={input} /></Field>}
        {f.stage !== 'internal' && (
          <Field label={t('Booked where')}>
            <select value={f.scope} onChange={e => set({ scope: e.target.value as 'production' | 'internal' })} className={input}>
              <option value="production">{t('Production Tracker')}</option><option value="internal">{t('Internal Audio only')}</option>
            </select>
          </Field>
        )}
        {task?.sheet && <p className="text-xs text-gray-600">{t('From the sheet')}: {([['External CR1', task.sheet.externalCr1], ['Final', task.sheet.final], ['Voice Ready', task.sheet.voiceReady], ['Delivery Batch', task.sheet.batch], ['Pod', task.sheet.pod]] as const).filter(x => x[1]).map(([k, v]) => `${t(k)} ${v}`).join(' · ')}</p>}
        {/* A trailer is never held by this tick (assetsHold); its faults are reported as a blocker. */}
        {task?.stage === 'creative' && task.kind !== 'trailer' && <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={f.assetsReady} onChange={e => set({ assetsReady: e.target.checked })} />{t('Assets are ready')}</label>}
        {!task && f.stage === 'creative' && !mixExists && <>
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={f.mix} onChange={e => set({ mix: e.target.checked })} />{t('Also create the Mix/Master task')}</label>
          {f.mix && <Field label={t('Mix/Master estimate (hours)')}><input type="number" min={0.25} step={0.25} value={f.mixHours} onChange={e => set({ mixHours: e.target.value })} className={input} /></Field>}
        </>}
        {at && <>
          <Lines items={check.errors} tone="text-ember" />
          <Lines items={check.soft} tone="text-ember" />
          <Lines items={check.notes} tone="text-gray-600" />
          {check.soft.length > 0 && <Field label={t('Reason for the exception')}><input value={reason} onChange={e => setReason(e.target.value)} maxLength={500} className={input} /></Field>}
        </>}
        <div className="flex gap-2">
          <button type="submit" disabled={busy || blocked} className={`${primaryBtn} disabled:opacity-50`}>{t(busy ? 'Saving…' : at ? 'Save draft' : 'Save')}</button>
          {task && allocated(board, task.id) === 0 && !board.bookings.some(b => b.taskId === task.id) && <button type="button" onClick={remove} className={`${secondaryBtn} !text-ember`}>{t('Delete')}</button>}
        </div>
      </form>
    </Dialog>
  );
};

export const PersonDialog: React.FC<Common & { memberId: string; monday: string }> = ({ board, run, busy, error, onClose, memberId, monday }) => {
  const t = useT();
  const p = board.people.find(x => x.id === memberId);
  const [capacity, setCapacity] = useState(String((p?.capacityMinutes ?? 480) / 60));
  const [stages, setStages] = useState<Stage[]>(p?.eligibleStages ?? []);
  const blank = (date: string): Day => board.days.find(x => x.id === dayId(memberId, date))
    ?? { id: dayId(memberId, date), memberId, date, capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 0, wfh: false, confirmed: false };
  const [days, setDays] = useState(() => Array.from({ length: 7 }, (_, i) => blank(addDays(monday, i))));
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [excluded, setExcluded] = useState(!!p?.excluded);
  const settings = { capacityMinutes: Math.max(0, Math.min(1440, Math.round(Number(capacity) * 4) * 15)), eligibleStages: stages, excluded };
  // What the form showed when opened or last saved, so a save writes only what was changed here.
  const shown = useRef(settings);
  const [openedDays] = useState(days);
  if (!p) return null;
  // Typing anything into a day vouches for it.
  const set = (i: number, patch: Partial<Day>) => {
    setTouched(s => new Set(s).add(days[i].id));
    setDays(d => d.map((x, j) => (j === i ? { ...x, confirmed: true, ...patch } : x)));
  };
  const minutes = (v: string) => Math.max(0, Math.min(1440, Math.round(Number(v) * 4) * 15));
  const saveSettings = async () => {
    if (await run('Person settings', b => {
      const now = b.people.find(x => x.id === memberId);
      if (!now) throw new PlanError('This person is no longer on the roster.');
      return [{ col: 'plannerPeople', id: memberId, data: { id: memberId, capacityMinutes: now.capacityMinutes, eligibleStages: now.eligibleStages, excluded: !!now.excluded, ...edited(shown.current, settings) } }];
    })) shown.current = settings;
  };
  const saveDays = async () => {
    const keep = days.filter(d => touched.has(d.id));
    if (!keep.length) return onClose();
    // The calendar's part is taken from the server's copy, so a sync during editing is not undone.
    if (await run('Confirm availability', b => keep.map(d => {
      const now = b.days.find(x => x.id === d.id), was = openedDays.find(x => x.id === d.id)!;
      const { spock: _, ...mine } = { ...(now ?? was), ...edited(was, d), confirmed: d.confirmed };
      return { col: 'plannerDays' as const, id: d.id, data: now?.spock ? { ...mine, spock: now.spock } : mine };
    }))) onClose();
  };
  return (
    <Dialog title={p.name} onClose={onClose} error={error} wide>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('Usual hours per working day')}><input type="number" min={0} max={24} step={0.25} value={capacity} onChange={e => setCapacity(e.target.value)} className={input} /></Field>
        <fieldset className="text-sm font-semibold flex flex-wrap gap-3">
          <legend className="text-xs font-bold text-gray-600">{t('Can take')}</legend>
          {STAGES.map(s => <label key={s} className="flex items-center gap-1.5"><input type="checkbox" checked={stages.includes(s)} onChange={e => setStages(x => (e.target.checked ? [...x, s] : x.filter(y => y !== s)))} />{t(STAGE_LABEL[s])}</label>)}
        </fieldset>
        <label className="flex items-center gap-1.5 text-sm font-semibold"><input type="checkbox" checked={excluded} onChange={e => setExcluded(e.target.checked)} />{t('Leave out of capacity totals')}</label>
        <button disabled={busy} onClick={saveSettings} className={secondaryBtn}>{t('Save settings')}</button>
      </div>
      <div className="overflow-x-auto border-t pt-3">
        <table className="w-full text-xs">
          <thead><tr className="text-left">{['Day', 'Working hours', 'PTO hours', 'Meeting hours', 'WFH', 'Office', 'Confirmed', 'Spock'].map(h => <th key={h} className="p-1">{t(h)}</th>)}</tr></thead>
          <tbody>
            {days.map((d, i) => (
              <tr key={d.date}>
                <td className="p-1 font-semibold whitespace-nowrap">{d.date}</td>
                <td className="p-1"><input aria-label={t('Working hours') + ' ' + d.date} type="number" min={0} max={24} step={0.25} placeholder={String(isWeekend(d.date) ? 0 : Number(capacity))} value={d.capacityMinutes === null ? '' : d.capacityMinutes / 60} onChange={e => set(i, { capacityMinutes: e.target.value === '' ? null : minutes(e.target.value) })} className={input} /></td>
                <td className="p-1"><input aria-label={t('PTO hours') + ' ' + d.date} type="number" min={0} max={24} step={0.25} value={d.ptoMinutes / 60} onChange={e => set(i, { ptoMinutes: minutes(e.target.value) })} className={input} /></td>
                <td className="p-1"><input aria-label={t('Meeting hours') + ' ' + d.date} type="number" min={0} max={24} step={0.25} value={d.meetingMinutes / 60} onChange={e => set(i, { meetingMinutes: minutes(e.target.value) })} className={input} /></td>
                <td className="p-1"><input aria-label={'WFH ' + d.date} type="checkbox" checked={d.wfh} onChange={e => set(i, { wfh: e.target.checked, ...(e.target.checked ? { office: false } : {}) })} /></td>
                <td className="p-1"><input aria-label={t('Office') + ' ' + d.date} type="checkbox" checked={!!d.office} onChange={e => set(i, { office: e.target.checked, ...(e.target.checked ? { wfh: false } : {}) })} /></td>
                <td className="p-1"><input aria-label={t('Confirmed') + ' ' + d.date} type="checkbox" checked={d.confirmed !== false} onChange={e => set(i, { confirmed: e.target.checked })} /></td>
                <td className="p-1 whitespace-nowrap">{d.spock ? <label className="flex items-center gap-1">
                  {(['Am', 'Pm'] as const).map(h => `${h.toUpperCase()} ${[d.spock![`pto${h}`] && 'PTO', d.spock![`wfh${h}`] && 'WFH'].filter(Boolean).join('+') || '·'}`).join(' ')}
                  <input type="checkbox" checked={!!d.spockOff} onChange={e => set(i, { spockOff: e.target.checked, confirmed: d.confirmed !== false })} />{t('ignore')}
                </label> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500">{t('Holidays: set working hours to 0. Do not record why someone is away. WFH does not reduce hours.')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={secondaryBtn} onClick={() => days.forEach((d, i) => { if (!isWeekend(d.date)) set(i, {}); })}>{t('Tick Monday to Friday as confirmed')}</button>
        <button disabled={busy || !touched.size} onClick={saveDays} className={`${primaryBtn} disabled:opacity-50`}>{t('Save {count} days', { count: touched.size })}</button>
      </div>
    </Dialog>
  );
};

const usePaste = (fields: readonly { key: string; label: string; col?: string }[]) => {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<string[][]>([]);
  const [header, setHeader] = useState(0);
  const [mapping, setMapping] = useState<Mapping>({});
  const [order, setOrder] = useState<'mdy' | 'dmy'>('mdy');
  const load = (value: string) => {
    setText(value);
    const parsed = parseTable(value);
    const guess = guessMapping(parsed, fields);
    setRows(parsed); setHeader(Math.max(0, guess.header)); setMapping(guess.mapping);
  };
  return { text, load, rows, header, setHeader, mapping, setMapping, order, setOrder };
};

const PasteControls: React.FC<{ paste: ReturnType<typeof usePaste>; fields: readonly { key: string; label: string }[]; placeholder: string }> = ({ paste, fields, placeholder }) => {
  const t = useT();
  const width = Math.max(0, ...paste.rows.slice(0, 20).map(r => r.length));
  return <>
    <Field label={t('Paste rows from Google Sheets, or CSV')}>
      <textarea rows={5} value={paste.text} onChange={e => paste.load(e.target.value)} placeholder={placeholder} className={`${input} font-mono !text-xs`} />
    </Field>
    <Field label={t('Or choose a CSV / TSV file')}>
      <input type="file" accept=".csv,.tsv,.txt" onChange={async e => { const file = e.target.files?.[0]; if (file) paste.load(await file.text()); }} className="text-xs" />
    </Field>
    {paste.rows.length > 0 && (
      <div className="flex flex-wrap gap-2">
        <Field label={t('Header row')}><input type="number" min={1} max={paste.rows.length} value={paste.header + 1} onChange={e => paste.setHeader(Math.max(0, Number(e.target.value) - 1))} className={`${input} !w-20`} /></Field>
        <Field label={t('Dates read as')}><select value={paste.order} onChange={e => paste.setOrder(e.target.value as 'mdy' | 'dmy')} className={input}><option value="mdy">{t('month/day')}</option><option value="dmy">{t('day/month')}</option></select></Field>
        {fields.map(f => (
          <Field key={f.key} label={t(f.label)}>
            <select value={paste.mapping[f.key] ?? ''} onChange={e => paste.setMapping(m => ({ ...m, [f.key]: e.target.value === '' ? undefined : Number(e.target.value) }))} className={`${input} !w-36`}>
              <option value="">—</option>
              {Array.from({ length: width }, (_, i) => <option key={i} value={i}>{paste.rows[paste.header]?.[i] || `${t('Column')} ${i + 1}`}</option>)}
            </select>
          </Field>
        ))}
      </div>
    )}
  </>;
};

export const DeadlineImport: React.FC<Common & { onReview: () => void; onSnapshot: () => void }> = ({ board, run, busy, error, onClose, onReview, onSnapshot }) => {
  const t = useT();
  const paste = usePaste(DEADLINE_FIELDS);
  const [stage, setStage] = useState<Stage>('creative');
  const [estimate, setEstimate] = useState('6');
  const [mixHours, setMixHours] = useState('2');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [yearOk, setYearOk] = useState(false);
  const rows = paste.rows.length ? readDeadlines(paste.rows, paste.header, paste.mapping, board, todayInVietnam(), paste.order, stage) : [];
  const chosen = rows.filter(r => picked.has(r.line) && (r.status === 'new' || r.status === 'changed'));
  const needsYear = chosen.some(r => r.assumedYear);
  const save = async () => {
    const fresh = chosen.filter(r => r.status === 'new'), changed = chosen.filter(r => r.status === 'changed');
    if (await run('Import deadlines', b => [
      ...(fresh.length ? addTasks(b, fresh.map(r => ({
        title: r.title, kind: 'trailer' as const, label: r.label, stage, estimatedMinutes: Math.round(Number(estimate) * 60), due: r.due, sheetDue: r.due,
      })), stage === 'creative' ? Math.round(Number(mixHours) * 60) : 0) : []),
      ...applyDeadlineChanges(b, changed, stage),
    ])) onClose();
  };
  return (
    <Dialog title={t('Import Deadlines')} onClose={onClose} error={error} wide>
      <DeadlineSheet board={board} run={run} busy={busy} onClose={onClose} onReview={onReview} onSnapshot={onSnapshot} />
      <p className="text-xs text-gray-600">{t('Copy the rows you need from the Trailer Deadlines tab, including its header row. Nothing is saved until you choose rows.')}</p>
      <PasteControls paste={paste} fields={DEADLINE_FIELDS} placeholder={'Title\tTrailer\t…\tInternal CR1'} />
      {rows.length > 0 && <>
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Field label={t('Create which task')}><select value={stage} onChange={e => { setStage(e.target.value as Stage); setPicked(new Set()); }} className={input}><option value="creative">{t('Creative')}</option><option value="mix">{t('Mix / Master')}</option><option value="revise">{t('Revise')}</option></select></Field>
          <Field label={t('Estimate (hours)')}><input type="number" min={0.25} step={0.25} value={estimate} onChange={e => setEstimate(e.target.value)} className={`${input} !w-28`} /></Field>
          {stage === 'creative' && <Field label={t('Mix/Master estimate (hours, 0 = none)')}><input type="number" min={0} step={0.25} value={mixHours} onChange={e => setMixHours(e.target.value)} className={`${input} !w-28`} /></Field>}
        </div>
        <div className="overflow-auto max-h-64 border rounded-xl">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-page"><tr className="text-left">{['', 'Row', 'Title', 'Trailer', 'Due date', 'Result'].map(h => <th key={h} className="p-1.5">{h && t(h)}</th>)}</tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.line} className="border-t">
                  <td className="p-1.5"><input type="checkbox" aria-label={`${r.title} ${r.label}`} disabled={r.status === 'error' || r.status === 'duplicate'} checked={picked.has(r.line)} onChange={e => setPicked(s => { const n = new Set(s); if (e.target.checked) n.add(r.line); else n.delete(r.line); return n; })} /></td>
                  <td className="p-1.5">{r.line}</td><td className="p-1.5">{r.title}</td><td className="p-1.5">{r.label}</td>
                  <td className="p-1.5 whitespace-nowrap">{r.due || t('Unknown')}{r.assumedYear && ` (${t('year assumed')})`}</td>
                  <td className="p-1.5">{r.status === 'error' ? <span className="text-ember font-semibold">{r.errors.join(', ')}</span> : r.status === 'changed' ? t('Date changes from {date}', { date: r.previousDue || '—' }) : t(r.status === 'new' ? 'New' : 'Already on the board')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="text-xs font-semibold underline" onClick={() => setPicked(new Set(rows.filter(r => r.status === 'new' || r.status === 'changed').map(r => r.line)))}>{t('Select all new and changed')}</button>
        {needsYear && <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={yearOk} onChange={e => setYearOk(e.target.checked)} />{t('I checked the years that were assumed')}</label>}
        <div><button disabled={busy || !chosen.length || (needsYear && !yearOk)} onClick={save} className={`${primaryBtn} disabled:opacity-50`}>{t('Import {count} rows', { count: chosen.length })}</button></div>
      </>}
    </Dialog>
  );
};

export const SnapshotImport: React.FC<Common> = ({ board, run, busy, error, onClose }) => {
  const t = useT();
  const paste = usePaste(TRACKER_FIELDS);
  const { aliases } = useSheetMeta();
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [updated, setUpdated] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16));
  const [level, setLevel] = useState<Snapshot['level']>('manual');
  const rows = paste.rows.length ? readSnapshot(paste.rows, paste.header, paste.mapping, board.people, todayInVietnam(), paste.order, chosen, aliases) : [];
  const good = rows.filter(r => !r.errors.length);
  const preview = reconcile(board, good);
  const unmatched = [...new Set(rows.filter(r => r.memberText && (!r.memberId || r.memberText in chosen)).map(r => r.memberText))];
  const save = async () => {
    if (await run('Import Tracker snapshot', b => applySnapshot(b, {
      id: '', source: level === 'export' ? 'Tracker export' : 'Typed from the Tracker calendar',
      importedAt: new Date().toISOString(), dataUpdatedAt: new Date(updated).toISOString(), level, rows: good,
    } as Snapshot))) onClose();
  };
  return (
    <Dialog title={t('Import Tracker Snapshot')} onClose={onClose} error={error} wide>
      <p className="text-xs text-gray-600">{t('One row per booking, PTO, WFH or meeting. Rows missing from a snapshot are never treated as cancelled. Do not paste leave reasons.')}</p>
      <details className="text-xs"><summary className="font-semibold cursor-pointer">{t('Column template')}</summary><pre className="mt-1 p-2 rounded-lg bg-gray-100 overflow-x-auto">{TRACKER_TEMPLATE}</pre></details>
      <div className="flex flex-wrap gap-2">
        <Field label={t('Tracker data as of')}><input type="datetime-local" value={updated} onChange={e => setUpdated(e.target.value)} className={input} /></Field>
        <Field label={t('How it was read')}><select value={level} onChange={e => setLevel(e.target.value as Snapshot['level'])} className={input}><option value="manual">{t('Typed from the calendar')}</option><option value="export">{t('Exported file')}</option></select></Field>
      </div>
      <PasteControls paste={paste} fields={TRACKER_FIELDS} placeholder={TRACKER_TEMPLATE} />
      {unmatched.map(name => (
        <Field key={name} label={t('Who is “{name}”?', { name })}>
          <select value={chosen[name] ?? ''} onChange={e => setChosen(c => ({ ...c, [name]: e.target.value }))} className={input}>
            <option value="">{t('Skip these rows')}</option>{board.people.map(p => <option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}
          </select>
        </Field>
      ))}
      {rows.length > 0 && <>
        <p className="text-sm font-semibold">{t('{matched} will be verified · {added} new from the Tracker · {conflicts} conflicts · {bad} rows with errors', {
          matched: preview.matched.length, added: preview.added.length, conflicts: preview.conflicts.length, bad: rows.length - good.length,
        })}</p>
        <ul className="text-xs text-ember max-h-32 overflow-auto">{rows.filter(r => r.errors.length).map(r => <li key={r.line}>{t('Row')} {r.line}: {r.errors.join(', ')}</li>)}</ul>
        <button disabled={busy || !good.length || !updated} onClick={save} className={`${primaryBtn} disabled:opacity-50`}>{t('Import {count} rows', { count: good.length })}</button>
      </>}
    </Dialog>
  );
};

export const ReviewDialog: React.FC<Common & { latest?: Snapshot }> = ({ board, run, busy, error, onClose, latest }) => {
  const t = useT();
  const { language } = useLanguage();
  const [copied, setCopied] = useState('');
  const [links, setLinks] = useState<Record<number, string>>({});
  const pending = pendingChanges(board), queue = trackerQueue(board);
  const conflicts = latest ? reconcile(board, latest.rows).conflicts : [];
  const name = (id: string) => board.people.find(p => p.id === id)?.name ?? id;
  const line = (b: Booking) => `${name(b.memberId)} · ${b.date} · ${t(STAGE_LABEL[b.stage])} · ${hours(b.minutes)}`;
  const byTask = [...new Set(pending.map(b => b.taskId))].map(id => pending.filter(b => b.taskId === id));
  const copy = async () => {
    const text = formatChanges(board, queue);
    try { await navigator.clipboard.writeText(text); setCopied('Copied.'); } catch { setCopied(text); }
  };
  return (
    <Dialog title={t('Review Changes')} onClose={onClose} error={error} wide>
      <section className="space-y-2">
        <h3 className="font-bold text-sm">{t('Drafts to approve')} ({pending.length})</h3>
        {byTask.map(list => (
          <div key={list[0].taskId} className="rounded-xl border p-2 text-xs">
            <p className="font-bold text-sm">{list[0].title} {list[0].label}</p>
            <div className="grid sm:grid-cols-2 gap-2 mt-1">
              <div><p className="font-semibold text-gray-500">{t('Before')}</p>{list.filter(b => b.removal).map(b => <p key={b.id} className="line-through">{line(b)}</p>)}{!list.some(b => b.removal) && <p>—</p>}</div>
              <div><p className="font-semibold text-gray-500">{t('After')}</p>{list.filter(b => !b.removal).map(b => <p key={b.id}>{line(b)}</p>)}{!list.some(b => !b.removal) && <p>{t('Removed')}</p>}</div>
            </div>
          </div>
        ))}
        {pending.length > 0 && <button disabled={busy} className={primaryBtn} onClick={() => run('Approve changes', b => approve(b, pending.map(x => x.id)))}>{t('Approve all')}</button>}
      </section>

      <section className="space-y-2 border-t pt-3">
        <h3 className="font-bold text-sm">{t('Needs booking on the Tracker')} ({queue.length})</h3>
        <p className="text-xs text-gray-600">{t('Enter these on the Tracker, then press “Mark entered”. The next snapshot verifies them.')}</p>
        {/* One card per title, rows in date order: scan by title, then by day. */}
        {[...new Set(queue.map(b => `${b.title} ${b.label}`))].sort((x, y) => x.localeCompare(y, 'vi', { numeric: true })).map(group => {
          const list = queue.filter(b => `${b.title} ${b.label}` === group).sort((x, y) => x.date.localeCompare(y.date));
          return (
            <div key={group} className="rounded-xl border overflow-hidden">
              <div className="flex items-center gap-2 bg-gray-100/60 px-3 py-1.5">
                <h4 className="font-bold text-sm mr-auto">{group}</h4>
                <span className="text-xs font-semibold text-gray-600">{hours(list.reduce((n, b) => n + b.minutes, 0))}</span>
                {list.length > 1 && <button disabled={busy} className="text-xs font-semibold text-navy hover:underline" onClick={() => run('Mark entered', x => markEntered(x, list.map(b => b.id)))}>{t('Mark all {count}', { count: list.length })}</button>}
              </div>
              <ul>
                {list.map(b => (
                  <li key={b.id} className="grid grid-cols-[4.5rem_1fr_auto_auto] sm:grid-cols-[5.5rem_1fr_7rem_3rem_auto] items-center gap-x-3 gap-y-0.5 border-t px-3 py-1.5 text-xs">
                    <span className="font-semibold text-gray-600">{new Date(`${b.date}T00:00:00`).toLocaleDateString(language, { weekday: 'short' })} {b.date.slice(8)}/{b.date.slice(5, 7)}</span>
                    <span className="font-semibold text-gray-900 break-words">{name(b.memberId)}{b.removal && <span className="ml-2 rounded-full bg-warm/20 text-ember px-2 py-0.5 text-[11px] font-bold">{t('Remove')}</span>}</span>
                    <span className="hidden sm:block text-gray-600">{t(STAGE_LABEL[b.stage])}</span>
                    <span className={`text-right font-bold ${b.removal ? 'line-through text-gray-500' : 'text-gray-900'}`}>{hours(b.minutes)}</span>
                    <button disabled={busy} className="rounded-full bg-sky text-navy px-2.5 py-1 font-bold hover:opacity-80" onClick={() => run('Mark entered', x => markEntered(x, [b.id]))}>{t('Mark entered')}</button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {queue.length > 0 && <button className={secondaryBtn} onClick={copy}>{t('Copy change list')}</button>}{' '}
        <a href={TRACKER_URL} target="_blank" rel="noreferrer" className={`${secondaryBtn} inline-block`}>{t('Open the Tracker')}</a>
        {copied === 'Copied.' ? <p role="status" className="text-xs font-semibold">{t(copied)}</p> : copied && <textarea readOnly rows={4} value={copied} className={`${input} font-mono !text-xs`} />}
      </section>

      <section className="space-y-2 border-t pt-3">
        <h3 className="font-bold text-sm">{t('Conflicts')} ({conflicts.length})</h3>
        {conflicts.map(({ row, candidates }) => {
          const link = links[row.line] ?? candidates[0].id;
          return (
            <div key={row.line} className="rounded-xl border p-2 text-xs space-y-1">
              <p><b>{t('Tracker')}:</b> {row.title} {row.label} · {name(row.memberId)} · {row.date} · {t(STAGE_LABEL[row.stage])} · {hours(row.minutes)}</p>
              <label className="block"><b>{t('Audio Hub')}:</b>{' '}
                <select aria-label={t('Matching Hub booking')} value={link} onChange={e => setLinks(l => ({ ...l, [row.line]: e.target.value }))} className={`${input} !w-auto !text-xs`}>
                  {board.bookings.filter(b => !b.removal && (candidates.some(c => c.id === b.id) || (b.memberId === row.memberId && b.state !== 'verified')))
                    .map(b => <option key={b.id} value={b.id}>{b.title} {b.label} · {line(b)}</option>)}
                </select>
              </label>
              <div className="flex gap-3 font-semibold underline">
                <button disabled={busy} onClick={() => run('Keep Tracker booking', b => keepTracker(b, row, link))}>{t('Keep the Tracker booking')}</button>
                <button disabled={busy} onClick={() => run('Add Tracker booking', b => addAsSeparate(b, row))}>{t('They are separate work')}</button>
              </div>
            </div>
          );
        })}
        {conflicts.length > 0 && <p className="text-xs text-gray-600">{t('To keep your own plan instead, leave the draft as it is or edit it on the calendar.')}</p>}
      </section>
    </Dialog>
  );
};

// A <details> dropdown that closes on Escape, an outside press, or choosing an item.
// `end`: the trigger sits near the right edge on phones, so open leftwards there too.
export const Menu: React.FC<{ label: React.ReactNode; end?: boolean; children: React.ReactNode }> = ({ label, end, children }) => {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) ref.current?.removeAttribute('open');
    };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, []);
  return (
    <details ref={ref} className="relative">
      <summary className={`${secondaryBtn} cursor-pointer list-none select-none`}>{label} ▾</summary>
      <div className={`absolute ${end ? 'right-0' : 'left-0 sm:left-auto sm:right-0'} z-30 mt-1 min-w-56 flex flex-col items-stretch gap-1 rounded-xl border bg-page p-2 shadow-lg`}
        onClick={e => { if ((e.target as HTMLElement).closest('button, a')) ref.current?.removeAttribute('open'); }}>{children}</div>
    </details>
  );
};
