// Deliverable pieces of the Schedule Board: deadline cards, filters, detail panel and dialogs.
import React, { useState } from 'react';
import { AlertCircle, AlertTriangle, CalendarDays, CalendarRange, Check, CheckCheck, Clock, HelpCircle, List, Lock, Pause, UserX, X } from 'lucide-react';
import { card, input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import {
  Board, Deliverable, KINDS, KIND_LABEL, Kind, STAGES, STAGE_LABEL, Stage, addDays, hours, isTrailer, mondayOf, remaining,
} from './model';
import { BlockerPanel, quietBtn } from './BlockerPanel';
import { cancelDeliverable, stuck } from './blocker';
import { Effort, HEALTH, Health, HealthKey, Item, closeDeliverable, health, itemName, latest, listDeliverables, newDeliverableId, relatedBookings, saveDeliverable, suggest, toDoc } from './deliverables';
import { Dialog, Field, Menu } from './dialogs';
import type { Run } from './Planner';
import { TrailerPanel } from './TrailerPanel';

const COLORS = [
  'border-l-blue-500 bg-blue-500/12', 'border-l-emerald-500 bg-emerald-500/12', 'border-l-purple-500 bg-purple-500/12',
  'border-l-orange-500 bg-orange-500/12', 'border-l-pink-500 bg-pink-500/12', 'border-l-cyan-500 bg-cyan-500/12',
];
export const colorOf = (titleId: string) => COLORS[[...titleId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % COLORS.length];
export const dm = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
export const chipBtn = 'block w-full text-left rounded-md border-l-[3px] px-2 py-1 mt-1 text-xs';
const link = 'font-semibold underline';

const HEALTH_ICON = { ontrack: Check, allocate: Clock, risk: AlertTriangle, overdue: AlertCircle, blocked: Lock, delivered: CheckCheck, paused: Pause, unestimated: HelpCircle };
export const HealthBadge: React.FC<{ k: HealthKey }> = ({ k }) => {
  const t = useT(), Icon = HEALTH_ICON[k];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${HEALTH[k].tone}`}><Icon aria-hidden="true" className="w-3 h-3 shrink-0" />{t(HEALTH[k].label)}</span>;
};

export type QuickFilter = '' | 'today' | 'week' | 'unassigned' | HealthKey;
const QUICK = [['', 'All Deliverables', List], ['today', 'Due today', CalendarDays], ['week', 'Due this week', CalendarRange], ['unassigned', 'Unassigned', UserX]] as const;
const HINTS: Record<HealthKey, string> = {
  ontrack: 'Enough hours booked before the deadline',
  allocate: 'Some hours are not booked yet; there is still room',
  risk: 'Booked plan will likely miss: overload, wrong order or no free time',
  overdue: 'Deadline passed and not marked delivered',
  blocked: 'Waiting on something: a blocker or an earlier deliverable',
  delivered: 'Marked as delivered',
  paused: 'On hold until someone resumes it',
  unestimated: 'No work hours or no due date entered',
};
export const matchesQuick = (i: Item, h: Health, quick: QuickFilter, today: string) => {
  if (quick === 'today') return i.due === today;
  if (quick === 'week') return i.due >= mondayOf(today) && i.due <= addDays(mondayOf(today), 6);
  if (quick === 'unassigned') return h.lines.some(l => !l.memberId) || !i.tasks.length;
  return !quick || h.key === quick;
};

export const QuickMenu: React.FC<{ quick: QuickFilter; onChange: (q: QuickFilter) => void }> = ({ quick, onChange }) => {
  const t = useT();
  return (
    <Menu label={quick && quick in HEALTH ? <HealthBadge k={quick as HealthKey} /> : t(QUICK.find(x => x[0] === quick)![1])}>
      <div className="max-h-[60vh] overflow-auto flex flex-col gap-1">
      {QUICK.map(([value, label, Icon]) => (
        <button key={value} aria-pressed={quick === value} onClick={() => onChange(value)} className={`flex items-center gap-2 text-left text-sm font-semibold rounded-lg px-2 py-1.5 hover:bg-sky ${quick === value ? 'bg-sky text-navy' : ''}`}><Icon aria-hidden="true" className="w-4 h-4 shrink-0" />{t(label)}</button>
      ))}
      <hr className="my-1" />
      {(Object.keys(HEALTH) as HealthKey[]).map(k => (
        <button key={k} aria-pressed={quick === k} onClick={() => onChange(k)} className={`text-left rounded-lg px-2 py-1.5 hover:bg-sky ${quick === k ? 'bg-sky' : ''}`}>
          <HealthBadge k={k} /><span className="block mt-0.5 max-w-64 text-[11px] text-gray-600">{t(HINTS[k])}</span>
        </button>
      ))}
      </div>
    </Menu>
  );
};

// Work that still needs hours, to place on a chosen person and day.
export const AddWorkDialog: React.FC<{
  board: Board; all: Item[]; itemId?: string; onPick: (taskId: string) => void; onNewTask: () => void; onClose: () => void;
}> = ({ board, all, itemId, onPick, onNewTask, onClose }) => {
  const t = useT();
  return (
    <Dialog title={t('Add Work')} onClose={onClose} error="">
      <button className={primaryBtn} onClick={onNewTask}>＋ {t('New Task')}</button>
      <ul className="space-y-1 max-h-72 overflow-auto">
        {board.tasks.filter(x => !x.completedAt && remaining(board, x) > 0 && (!itemId || x.deliverableId === itemId)).map(x => {
          const item = all.find(i => i.tasks.some(y => y.id === x.id));
          return (
            <li key={x.id}><button className={`${chipBtn} ${x.stage === 'internal' ? 'border-l-amber-500 bg-amber-500/10' : colorOf(x.titleId)}`} onClick={() => onPick(x.id)}>
              <b>{item ? itemName(item) : `${x.title} ${x.label}`}</b> · {x.category || t(STAGE_LABEL[x.stage])} · {t('{left} of {total} left', { left: hours(remaining(board, x)), total: hours(x.estimatedMinutes) })}
            </button></li>
          );
        })}
      </ul>
      <p className="text-xs text-gray-600">{t('Meetings, admin and other work without a deadline: create an internal task.')}</p>
    </Dialog>
  );
};

export const Detail: React.FC<{
  board: Board; item: Item; all: Item[]; h: Health; run: Run; busy: boolean; today: string; inRange: boolean;
  onShow: () => void; onClose: () => void; onEdit: () => void; onCopy: () => void; onAdd: () => void; onAllocate: (taskId: string, memberId?: string, date?: string) => void; email: string;
}> = ({ email, board, item, all, h, run, busy, today, inRange, onShow, onClose, onEdit, onCopy, onAdd, onAllocate }) => {
  const t = useT();
  const name = (id: string) => board.people.find(p => p.id === id)?.name ?? id;
  // No more hours for work that is waiting on something.
  const s = item.delivered || stuck(board, item).what.length ? null : suggest(board, item, today);
  const before = all.find(x => x.id === item.prerequisiteId);
  const held = !item.delivered && stuck(board, item).what.length > 0;
  const blockers = !item.delivered && <BlockerPanel key={`block-${item.id}`} board={board} item={item} run={run} busy={busy} email={email} />;
  const close = (label: string, patch: Partial<Deliverable>) => run(label, b => closeDeliverable(b, listDeliverables(b).find(x => x.id === item.id)!, patch, today));
  return (
    <section className={`${card} !py-4 space-y-3`} aria-label={t('Deliverable details')}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="mr-auto space-y-1">
          <h2 className="font-bold text-lg text-gray-900">{itemName(item)}</h2>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <HealthBadge k={h.key} />
            <span className="font-semibold">{item.due ? t('Due {date}', { date: `${dm(item.due)}${item.dueTime ? ` ${item.dueTime}` : ''}` }) : t('No Due Date')}</span>
            {item.ownerId && <span className="text-gray-600">{t('Owner: {name}', { name: name(item.ownerId) })}</span>}
            {item.link && <a className={link} href={item.link} target="_blank" rel="noreferrer">{t('Open Link')}</a>}
          </p>
        </div>
        {item.due && !inRange && <button className={quietBtn} onClick={onShow}>{t('Go to {date}', { date: dm(item.due) })}</button>}
        <button className={quietBtn} onClick={onClose} aria-label={t('Clear')} title={t('Clear')}><X aria-hidden="true" className="w-4 h-4" /></button>
      </div>
      {held && blockers}
      {isTrailer(board, item.id) && <TrailerPanel key={item.id} board={board} id={item.id} run={run} busy={busy} email={email} />}
      {h.reasons.filter(([text]) => !(held && text === item.blocker)).map(([text, values]) => <p key={text} className="text-sm font-semibold text-ember">⚠ {t(text, values)}</p>)}
      {before && <p className="text-sm text-gray-700">{t('Depends on {name}', { name: itemName(before) })}{before.delivered && ' ✓'}</p>}
      {h.lines.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-gray-500">{['Person', 'Task', 'Booked', 'Status'].map(x => <th key={x} className="px-1 pb-1 font-semibold">{t(x)}</th>)}</tr></thead>
            <tbody className="tabular-nums">
              {h.lines.map(l => (
                <tr key={l.task.id + l.memberId} className="border-t">
                  <td className="px-1 py-1.5 font-semibold">{l.memberId ? name(l.memberId) : t('Unassigned')}</td>
                  <td className="px-1 py-1.5">{l.task.category || t(STAGE_LABEL[l.task.stage])}</td>
                  <td className="px-1 py-1.5">
                    {hours(l.scheduled)} / {hours(l.remaining)}
                    <span aria-hidden="true" className="mt-1 block h-1 w-24 overflow-hidden rounded-full bg-gray-100">
                      <span className="block h-full bg-brand" style={{ width: `${l.remaining ? Math.min(100, (l.scheduled / l.remaining) * 100) : 100}%` }} />
                    </span>
                  </td>
                  <td className={`px-1 py-1.5 font-semibold ${l.missing ? 'text-ember' : ''}`}>{l.task.completedAt ? t('Done') : l.missing ? t('Missing {hours}', { hours: hours(l.missing) }) : t('Covered')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {/* The fix for missing hours sits with the hours. */}
      <div className="flex flex-wrap items-center gap-3">
        {s && <button className={`${secondaryBtn} !text-xs !px-3 !py-1.5 !border-brand`} disabled={busy} onClick={() => onAllocate(s.taskId, s.memberId, s.date)}>＋ {t('Add {hours} for {name} on {date}', { hours: hours(s.minutes), name: name(s.memberId), date: dm(s.date) })}</button>}
        {h.key !== 'delivered' && <p className="text-[11px] text-gray-500">{t('Estimated by day. Booked hours count as planned, not as done.')}</p>}
      </div>
      {item.notes && <p className="text-xs text-gray-600 whitespace-pre-wrap">{item.notes}</p>}
      <div className="flex flex-wrap items-center gap-1 border-t pt-2">
        {!item.delivered && item.tasks.length > 0 && <button className={quietBtn} onClick={onAdd}>{t('Add Work')}</button>}
        <button className={quietBtn} onClick={onEdit}>{t('Edit')}</button>
        <button className={quietBtn} onClick={onCopy}>{t('Duplicate')}</button>
        {!held && blockers}
        {/* A trailer is sent from its stages above. */}
        {(item.delivered || !isTrailer(board, item.id)) && <button className={quietBtn} disabled={busy} onClick={() => close(item.delivered ? 'Reopen deliverable' : 'Mark Delivered', { delivered: item.delivered ? '' : today })}>{t(item.delivered ? 'Reopen' : 'Mark Delivered')}</button>}
        {!item.delivered && <button className={quietBtn} disabled={busy} onClick={() => close(item.paused ? 'Resume deliverable' : 'Pause deliverable', { paused: !item.paused })}>{t(item.paused ? 'Resume' : 'Pause')}</button>}
        <button className={`${quietBtn} ml-auto !text-ember`} disabled={busy} onClick={async () => {
          if (window.confirm(t('Cancel {name}? It is hidden from the schedule; hours from today are released for removal, locked ones too; past work is kept.', { name: itemName(item) })) && await run('Cancel Deliverable', b => cancelDeliverable(b, item.id, today))) onClose();
        }}>{t('Cancel Deliverable')}</button>
      </div>
    </section>
  );
};

export const DeliverableDialog: React.FC<{
  board: Board; all: Item[]; item?: Item; due?: string; copy?: boolean; run: Run; busy: boolean; onClose: () => void; onSaved: (id: string) => void;
}> = ({ board, all, item, due, copy, run, busy, onClose, onSaved }) => {
  const t = useT();
  const old = copy ? undefined : item;
  const [f, setF] = useState<Deliverable>(() => (item ? { ...toDoc(item), ...(copy ? { id: '', delivered: '', milestone: '', paused: false } : {}) } : {
    id: '', titleId: '', title: '', label: '', milestone: '', due: due ?? '', dueTime: '', ownerId: '', priority: '', delivered: '', cancelled: false,
    prerequisiteId: '', blocker: '', notes: '', link: '',
  }));
  const [lines, setLines] = useState<{ category: string; stage: Stage; hrs: string }[]>(() => (copy
    ? item!.tasks.map(x => ({ category: x.category ?? '', stage: x.stage, hrs: String(x.estimatedMinutes / 60) }))
    : old ? [] : [{ category: '', stage: 'creative', hrs: '' }]));
  const [opened] = useState(f);
  const set = (p: Partial<Deliverable>) => setF(x => ({ ...x, ...p }));
  // Never guessed from the label: a person picks the type when the first work is added.
  const [kind, setKind] = useState<Kind | ''>(item?.tasks[0]?.kind ?? '');
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = f.id || newDeliverableId(f.title, f.label, f.milestone);
    if (!old && all.some(x => x.id === id)) return window.alert(t('This deliverable already exists.'));
    const add: Effort[] = lines.filter(l => Number(l.hrs) > 0).map(l => ({ category: l.category, stage: l.stage, minutes: Math.round(Number(l.hrs) * 60) }));
    const known = all.find(x => x.title === f.title.trim());
    if (await run(old ? 'Edit deliverable' : 'New Deliverable', b => {
      const next = old ? latest(b, opened, f) : f;
      return saveDeliverable(b, { ...next, id, title: next.title.trim(), titleId: next.titleId || known?.titleId || '' }, add,
        !old?.tasks.length || kind !== old.tasks[0].kind ? kind || undefined : undefined);
    })) { onSaved(id); onClose(); }
  };
  const field = (key: keyof Deliverable, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    <Field label={t(label)}><input {...props} value={String(f[key])} onChange={e => set({ [key]: e.target.value })} className={input} /></Field>;
  return (
    <Dialog title={old ? itemName(old) : t('New Deliverable')} onClose={onClose} error="" wide>
      <form onSubmit={save} className="space-y-3">
        <datalist id="dl-titles">{[...new Set(all.map(x => x.title))].map(x => <option key={x} value={x} />)}</datalist>
        <datalist id="dl-milestones">{[...new Set(all.map(x => x.milestone).filter(Boolean))].map(x => <option key={x} value={x} />)}</datalist>
        <div className="grid gap-2 sm:grid-cols-3">
          {field('title', 'Title or work name', { required: true, maxLength: 200, list: 'dl-titles' })}
          {field('label', 'Episode or trailer number', { maxLength: 60 })}
          {field('milestone', 'Stage name, e.g. C R1', { maxLength: 40, list: 'dl-milestones' })}
          {field('due', 'Due date', { type: 'date' })}
          {field('dueTime', 'Due time (optional)', { type: 'time' })}
          <Field label={t('Owner')}><select value={f.ownerId} onChange={e => set({ ownerId: e.target.value })} className={input}><option value="">—</option>{board.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label={t('Priority')}><select value={f.priority} onChange={e => set({ priority: e.target.value as Deliverable['priority'] })} className={input}><option value="">{t('Normal')}</option><option value="high">{t('High')}</option><option value="low">{t('Low')}</option></select></Field>
          <Field label={t('Depends on')}><select value={f.prerequisiteId} onChange={e => set({ prerequisiteId: e.target.value })} className={input}><option value="">—</option>{all.filter(x => x.id !== f.id).map(x => <option key={x.id} value={x.id}>{itemName(x)}</option>)}</select></Field>
        </div>
        {field('link', 'Reference or delivery link', { type: 'url', maxLength: 500, placeholder: 'https://' })}
        <Field label={t('Notes')}><textarea value={f.notes} maxLength={2000} rows={2} onChange={e => set({ notes: e.target.value })} className={input} /></Field>
        <fieldset className="border rounded-xl p-2 space-y-2">
          <legend className="text-xs font-bold text-gray-600">{t(old ? 'Add more work' : 'Work needed')}</legend>
          <Field label={t('Type')}>
            <select value={kind} required={!old?.tasks.length && lines.some(l => Number(l.hrs) > 0)} onChange={e => setKind(e.target.value as Kind)} className={`${input} !w-40`}>
              <option value="">{t('Choose…')}</option>{KINDS.map(k => <option key={k} value={k}>{t(KIND_LABEL[k])}</option>)}
            </select>
          </Field>
          {old?.tasks.map(x => <p key={x.id} className="text-xs">{x.category || t(STAGE_LABEL[x.stage])} · {hours(x.estimatedMinutes)}</p>)}
          {lines.map((l, i) => {
            const patch = (p: Partial<typeof l>) => setLines(list => list.map((y, j) => (j === i ? { ...y, ...p } : y)));
            return (
              <div key={i} className="flex flex-wrap gap-2">
                <input aria-label={t('Task category')} placeholder={t('Dialogue, SFX, QC…')} value={l.category} maxLength={40} onChange={e => patch({ category: e.target.value })} className={`${input} !w-44`} />
                <select aria-label={t('Stage')} value={l.stage} onChange={e => patch({ stage: e.target.value as Stage })} className={`${input} !w-40`}>{STAGES.filter(x => x !== 'internal').map(x => <option key={x} value={x}>{t(STAGE_LABEL[x])}</option>)}</select>
                <input aria-label={t('Estimate (hours)')} placeholder={t('Hours')} type="number" min={0} step={0.25} value={l.hrs} onChange={e => patch({ hrs: e.target.value })} className={`${input} !w-24`} />
              </div>
            );
          })}
          <button type="button" className={`text-xs ${link}`} onClick={() => setLines(l => [...l, { category: '', stage: 'creative', hrs: '' }])}>＋ {t('Add a line')}</button>
        </fieldset>
        <button type="submit" disabled={busy} className={primaryBtn}>{t(busy ? 'Saving…' : 'Save')}</button>
      </form>
    </Dialog>
  );
};
