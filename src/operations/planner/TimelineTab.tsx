// Delivery schedule: deadlines on top, each person's bookings below, on one shared date axis.
// Reads and writes the same tasks and bookings as the Schedule Board.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CalendarDays, CalendarRange, Check, CheckCheck, ChevronLeft, ChevronRight, Clock, HelpCircle, List, Lock, UserX, X } from 'lucide-react';
import { card, input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useLanguage, useT } from '../language';
import {
  Board, Booking, Deliverable, KINDS, KIND_LABEL, Kind, STAGES, STAGE_LABEL, Stage, addDays, dayId, dayLoad, deaccent, holidayOn, hours, isTrailer, isWeekend, mondayOf, remaining, todayInVietnam,
} from './model';
import { BlockerPanel, quietBtn } from './BlockerPanel';
import { cancelDeliverable, stuck } from './blocker';
import { Effort, HEALTH, Health, HealthKey, Item, closeDeliverable, health, itemName, listDeliverables, newDeliverableId, relatedBookings, saveDeliverable, suggest, toDoc } from './deliverables';
import { Dialog, Field, Menu, PTO_STRIPES } from './dialogs';
import type { Run } from './Planner';
import { LaunchSync } from './LaunchSync';
import { TrailerPanel } from './TrailerPanel';

const COLORS = [
  'border-l-blue-500 bg-blue-500/12', 'border-l-emerald-500 bg-emerald-500/12', 'border-l-purple-500 bg-purple-500/12',
  'border-l-orange-500 bg-orange-500/12', 'border-l-pink-500 bg-pink-500/12', 'border-l-cyan-500 bg-cyan-500/12',
];
export const colorOf = (titleId: string) => COLORS[[...titleId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % COLORS.length];
const dm = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
const DAY = 172, WEEKEND = 72, WEEK = DAY * 5 + WEEKEND * 2; // column widths in px
export const chipBtn = 'block w-full text-left rounded-md border-l-[3px] px-2 py-1 mt-1 text-xs';
const link = 'font-semibold underline';

const HEALTH_ICON = { ontrack: Check, allocate: Clock, risk: AlertTriangle, overdue: AlertCircle, blocked: Lock, delivered: CheckCheck, unestimated: HelpCircle };
export const HealthBadge: React.FC<{ k: HealthKey }> = ({ k }) => {
  const t = useT(), Icon = HEALTH_ICON[k];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${HEALTH[k].tone}`}><Icon aria-hidden="true" className="w-3 h-3 shrink-0" />{t(HEALTH[k].label)}</span>;
};

type QuickFilter = '' | 'today' | 'week' | 'unassigned' | HealthKey;
const QUICK = [['', 'All Deliverables', List], ['today', 'Due today', CalendarDays], ['week', 'Due this week', CalendarRange], ['unassigned', 'Unassigned', UserX]] as const;
const HINTS: Record<HealthKey, string> = {
  ontrack: 'Enough hours booked before the deadline',
  allocate: 'Some hours are not booked yet; there is still room',
  risk: 'Booked plan will likely miss: overload, wrong order or no free time',
  overdue: 'Deadline passed and not marked delivered',
  blocked: 'Waiting on something: a blocker or an earlier deliverable',
  delivered: 'Marked as delivered',
  unestimated: 'No work hours or no due date entered',
};
type PeopleFilter = '' | 'available' | 'over' | 'mine';
interface Props {
  board: Board; run: Run; busy: boolean; email: string;
  onBooking: (b: Booking) => void;
  onAllocate: (taskId: string, memberId?: string, date?: string, bookingId?: string) => void;
  onPerson: (memberId: string, date: string) => void;
  onTask: () => void;
}

export const TimelineTab: React.FC<Props> = ({ board, run, busy, email, onBooking, onAllocate, onPerson, onTask }) => {
  const t = useT();
  const { language } = useLanguage();
  const today = todayInVietnam();
  // On a weekend the week worth looking at is the next one.
  const thisWeek = mondayOf(isWeekend(today) ? addDays(today, 2) : today);
  // The grid starts one week before the week in view and grows as it is scrolled.
  // shortcut: columns are never dropped; window them if long scrolling gets slow.
  const [monday, setMonday] = useState(thisWeek);
  const [range, setRange] = useState({ from: addDays(thisWeek, -7), count: 4 });
  const scroller = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(WEEK); // scrollLeft to apply after the next render
  useLayoutEffect(() => {
    if (pending.current !== null) scroller.current!.scrollLeft = pending.current;
    pending.current = null;
  }, [range]);
  const show = (week: string) => { pending.current = WEEK; setMonday(week); setRange({ from: addDays(week, -7), count: 4 }); };
  const onScroll = () => {
    const el = scroller.current!;
    if (pending.current !== null) return;
    setMonday(addDays(range.from, 7 * Math.floor((el.scrollLeft + WEEK / 2) / WEEK)));
    if (el.scrollLeft < 300) {
      pending.current = el.scrollLeft + WEEK; // keep the same days under the pointer
      setRange({ from: addDays(range.from, -7), count: range.count + 1 });
    } else if (el.scrollLeft + el.clientWidth > el.scrollWidth - 600) setRange({ ...range, count: range.count + 1 });
  };
  const [syncing, setSyncing] = useState(false);
  const [q, setQ] = useState('');
  const [quick, setQuick] = useState<QuickFilter>('');
  const [who, setWho] = useState<PeopleFilter>('');
  const [person, setPerson] = useState('');
  const [selected, setSelected] = useState('');
  const [showDue, setShowDue] = useState(true);
  const [editing, setEditing] = useState<{ item?: Item; due?: string; copy?: boolean } | null>(null);
  const [adding, setAdding] = useState<{ memberId?: string; date?: string; itemId?: string } | null>(null);

  const days = Array.from({ length: range.count * 7 }, (_, i) => addDays(range.from, i));
  const view = Array.from({ length: 7 }, (_, i) => addDays(monday, i)); // totals and filters follow the week in view
  const all = listDeliverables(board).filter(i => !i.cancelled);
  const healthById = new Map(all.map(i => [i.id, health(board, i, today, all)]));
  const needle = deaccent(q.trim());
  const matches = (i: Item) => {
    const h = healthById.get(i.id)!;
    if (needle && !deaccent(itemName(i)).includes(needle)) return false;
    if (person && i.ownerId !== person && !h.lines.some(l => l.memberId === person)) return false;
    if (quick === 'today') return i.due === today;
    if (quick === 'week') return i.due >= mondayOf(today) && i.due <= addDays(mondayOf(today), 6);
    if (quick === 'unassigned') return h.lines.some(l => !l.memberId) || !i.tasks.length;
    return !quick || h.key === quick;
  };
  const shown = all.filter(matches);
  const filtering = !!(needle || quick || person);
  const itemOfTask = new Map(all.flatMap(i => i.tasks.map(x => [x.id, i] as const)));
  const sel = all.find(i => i.id === selected);
  const related = sel ? relatedBookings(board, sel, all) : null;
  const own = new Set(related?.own.map(b => b.id)), before = new Set(related?.before.map(b => b.id));
  // Filters only choose what is drawn: hours are always counted from every booking.
  const people = board.people.filter(p => {
    if (person && p.id !== person) return false;
    if (who === 'mine') return p.id === email;
    const loads = view.map(d => dayLoad(board, p, d));
    if (who === 'over') return loads.some(l => l.over > 0);
    if (who === 'available') return loads.some((l, i) => view[i] >= today && l.free > 0);
    return true;
  });
  const attention = shown.filter(i => ['overdue', 'blocked', 'risk', 'allocate'].includes(healthById.get(i.id)!.key) && i.due && i.due <= view[6]);

  const reschedule = (id: string, due: string) => {
    const item = all.find(i => i.id === id);
    if (!item || item.due === due) return;
    const after = relatedBookings(board, item, all).own.filter(b => b.date > due).length;
    if (!window.confirm(`${t('Move the deadline of {name} to {date}? Booked work stays where it is.', { name: itemName(item), date: dm(due) })}${after ? `\n⚠ ${t('{count} bookings would fall after the deadline.', { count: after })}` : ''}`)) return;
    run('Move deadline', b => saveDeliverable(b, { ...toDoc(listDeliverables(b).find(x => x.id === id)!), due }));
  };
  const drop = (e: React.DragEvent, date: string, memberId?: string) => {
    e.preventDefault();
    const [kind, id] = e.dataTransfer.getData('text/plain').split('|');
    if (kind === 'due' && !memberId) reschedule(id, date);
    const b = board.bookings.find(x => x.id === id);
    if (kind === 'booking' && b && memberId) onAllocate(b.taskId, memberId, date, b.id);
  };
  const drag = (value: string) => (e: React.DragEvent) => { e.dataTransfer.setData('text/plain', value); e.dataTransfer.effectAllowed = 'move'; };
  const width = (d: string) => (isWeekend(d) ? WEEKEND : DAY);

  const dueCard = (i: Item) => {
    const h = healthById.get(i.id)!;
    return (
      <button key={i.id} draggable onDragStart={drag(`due|${i.id}`)} aria-pressed={selected === i.id} title={itemName(i)}
        onClick={() => setSelected(x => (x === i.id ? '' : i.id))}
        className={`${chipBtn} ${colorOf(i.titleId)} ${selected === i.id ? 'ring-2 ring-brand' : sel && i.id !== sel.prerequisiteId ? 'opacity-40' : ''}`}>
        <span className="block font-bold text-gray-900 break-words">{itemName(i)}{i.priority === 'high' && ' ❗'}</span>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-1">
          <HealthBadge k={h.key} />
          <span className="text-[11px] font-semibold text-gray-600">{[h.missing > 0 && h.key !== 'delivered' && t('{hours} missing', { hours: hours(h.missing) }), i.dueTime].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    );
  };
  const workCard = (b: Booking) => {
    const item = itemOfTask.get(b.taskId);
    const task = board.tasks.find(x => x.id === b.taskId);
    const dim = sel && !own.has(b.id) && !before.has(b.id);
    return (
      <button key={b.id} draggable={!b.locked} onDragStart={drag(`booking|${b.id}`)}
        onClick={() => (item && selected !== item.id ? setSelected(item.id) : onBooking(b))}
        title={`${b.title} ${b.label}`}
        className={`${chipBtn} ${item ? colorOf(item.titleId) : 'border-l-amber-500 bg-amber-500/10 border-dashed'} ${own.has(b.id) ? 'ring-2 ring-brand' : before.has(b.id) ? 'outline-2 outline-dashed outline-purple-500' : ''} ${dim || (filtering && !shown.some(i => i.id === item?.id)) ? 'opacity-35' : ''}`}>
        <b className="float-right ml-1">{hours(b.minutes)}</b>
        <span className="block font-semibold text-gray-900 break-words">{b.title} {b.label}</span>
        <span className="block text-gray-600">{[item?.milestone, task?.category || t(STAGE_LABEL[b.stage])].filter(Boolean).join(' · ')}{item && item.due && b.date > item.due && <b className="text-ember"> · {t('after deadline')}</b>}</span>
      </button>
    );
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button className={secondaryBtn} aria-label={t('Previous week')} onClick={() => show(addDays(monday, -7))}><ChevronLeft className="w-4 h-4" /></button>
        <button className={secondaryBtn} onClick={() => show(thisWeek)}>{t('Today')}</button>
        <button className={secondaryBtn} aria-label={t('Next week')} onClick={() => show(addDays(monday, 7))}><ChevronRight className="w-4 h-4" /></button>
        <b className="text-sm text-gray-800 mr-auto">{dm(view[0])} – {dm(view[6])} · {view[6].slice(0, 4)}</b>
        {attention.length > 0 && <span className="text-xs font-bold text-ember">{t('{count} need attention', { count: attention.length })}</span>}
        <button className={secondaryBtn} onClick={() => setSyncing(true)}>{t('Sync Launch Calendar')}</button>
        <button className={primaryBtn} onClick={() => setEditing({ due: today })}>＋ {t('New Deliverable')}</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" aria-label={t('Search title')} placeholder={t('Search title or episode')} value={q} onChange={e => setQ(e.target.value)} className={`${input} !w-52`} />
        <Menu label={quick && quick in HEALTH ? <HealthBadge k={quick as HealthKey} /> : t(QUICK.find(x => x[0] === quick)![1])}>
          <div className="max-h-[60vh] overflow-auto flex flex-col gap-1">
          {QUICK.map(([value, label, Icon]) => (
            <button key={value} aria-pressed={quick === value} onClick={() => setQuick(value)} className={`flex items-center gap-2 text-left text-sm font-semibold rounded-lg px-2 py-1.5 hover:bg-sky ${quick === value ? 'bg-sky text-navy' : ''}`}><Icon aria-hidden="true" className="w-4 h-4 shrink-0" />{t(label)}</button>
          ))}
          <hr className="my-1" />
          {(Object.keys(HEALTH) as HealthKey[]).map(k => (
            <button key={k} aria-pressed={quick === k} onClick={() => setQuick(k)} className={`text-left rounded-lg px-2 py-1.5 hover:bg-sky ${quick === k ? 'bg-sky' : ''}`}>
              <HealthBadge k={k} /><span className="block mt-0.5 max-w-64 text-[11px] text-gray-600">{t(HINTS[k])}</span>
            </button>
          ))}
          </div>
        </Menu>
        <select aria-label={t('Person')} value={person} onChange={e => setPerson(e.target.value)} className={`${input} !w-auto`}>
          <option value="">{t('Everyone')}</option>{board.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select aria-label={t('People shown')} value={who} onChange={e => setWho(e.target.value as PeopleFilter)} className={`${input} !w-auto`}>
          <option value="">{t('All people')}</option><option value="available">{t('Has free time')}</option><option value="over">{t('Over capacity')}</option><option value="mine">{t('My schedule')}</option>
        </select>
        {(filtering || who) && <button className={`text-xs ${link}`} onClick={() => { setQ(''); setQuick(''); setPerson(''); setWho(''); }}>{t('Clear filters')}</button>}
      </div>

      <div ref={scroller} onScroll={onScroll} className={`${card} !p-0 overflow-auto max-h-[68vh] overscroll-x-contain`}>
        <table className="border-separate border-spacing-0 text-xs table-fixed" style={{ width: 160 + range.count * WEEK }}>
          <colgroup><col style={{ width: 160 }} />{days.map(d => <col key={d} style={{ width: width(d) }} />)}</colgroup>
          <thead>
            <tr>
              <th className="sticky top-0 left-0 z-30 bg-page border-b border-r p-2 text-left font-semibold text-gray-500">GMT+7</th>
              {days.map(d => (
                <th key={d} scope="col" className={`sticky top-0 z-20 bg-page border-b border-r p-2 ${d === today ? 'text-brand' : 'text-gray-600'}`}>
                  <span className="font-semibold">{new Date(`${d}T00:00:00`).toLocaleDateString(language, { weekday: 'short' })}</span>{' '}
                  <b className={`text-base ${d === today ? 'rounded-full bg-brand text-white px-1.5' : ''}`}>{d.slice(8)}</b>
                  {holidayOn(board, d) && <span className="block text-[11px] font-semibold">{t('Holiday')}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className="sticky left-0 z-10 bg-page border-b-2 border-r p-2 text-left align-top">
                <button className="font-bold text-sm text-gray-900" aria-expanded={showDue} onClick={() => setShowDue(v => !v)}>{showDue ? '▾' : '▸'} {t('Deliverables')}</button>
                <span className="block text-gray-500 font-normal">{t('By due date')}</span>
              </th>
              {days.map(d => {
                const due = shown.filter(i => i.due === d);
                return (
                  <td key={d} className={`align-top border-b-2 border-r p-1.5 ${holidayOn(board, d) ? PTO_STRIPES : isWeekend(d) ? 'bg-gray-100/60' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => drop(e, d)}>
                    {!showDue ? (due.length > 0 && <b>{due.length}</b>) : due.map(dueCard)}
                    <button aria-label={t('New deliverable due {date}', { date: dm(d) })} onClick={() => setEditing({ due: d })} className="mt-1 w-full rounded-md text-gray-400 hover:bg-sky hover:text-navy">＋</button>
                  </td>
                );
              })}
            </tr>
            {people.map(p => (
              <tr key={p.id} className={sel && related?.own.some(b => b.memberId === p.id) ? 'bg-brand/5' : ''}>
                <th scope="row" className="sticky left-0 z-10 bg-page border-b border-r p-2 text-left align-top font-normal">
                  <span className="flex gap-2 items-start">
                    <span aria-hidden="true" className="shrink-0 grid place-items-center w-7 h-7 rounded-full bg-sky text-navy font-bold">{p.name.trim().split(' ').pop()![0]}</span>
                    <span className="min-w-0"><b className="block text-sm text-gray-900 break-words">{p.name}</b><span className="text-gray-500">{t(p.primaryStage === 'mix' ? 'Engineer' : 'Creative')}</span></span>
                  </span>
                  {(() => {
                    const loads = view.map(d => dayLoad(board, p, d));
                    const booked = loads.reduce((s, l) => s + l.booked, 0), cap = loads.reduce((s, l) => s + l.capacity, 0);
                    return <span className={`block mt-1 font-semibold ${booked > cap ? 'text-ember' : 'text-gray-600'}`}>{hours(booked)} / {hours(cap)} · {cap ? `${Math.round((booked / cap) * 100)}%` : '—'}</span>;
                  })()}
                </th>
                {days.map(d => {
                  const load = dayLoad(board, p, d);
                  const mine = board.bookings.filter(b => b.memberId === p.id && b.date === d && !b.removal);
                  const holiday = holidayOn(board, d), closed = isWeekend(d) || holiday;
                  return (
                    <td key={d} className={`align-top border-b border-r p-1.5 ${holiday || load.status === 'pto' ? PTO_STRIPES : closed ? 'bg-gray-100/60' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => drop(e, d, p.id)}>
                      {(load.capacity > 0 || load.booked > 0) ? (
                        <button className="w-full flex items-center gap-1.5 text-[11px]" onClick={() => onPerson(p.id, d)} title={t('Edit week')}>
                          <span className="flex-1 h-1 rounded bg-gray-100 overflow-hidden"><span className={`block h-full ${load.over ? 'bg-ember' : 'bg-brand/70'}`} style={{ width: `${load.capacity ? Math.min(100, (load.booked / load.capacity) * 100) : 100}%` }} /></span>
                          <span className={load.over ? 'text-ember font-bold' : 'text-gray-500'}>{load.over ? t('{hours} over', { hours: hours(load.over) }) : t('{hours} free', { hours: hours(load.free) })}{load.status === 'unknown' && '?'}</span>
                        </button>
                      ) : !closed && <button className="text-[11px] font-semibold text-gray-500" onClick={() => onPerson(p.id, d)}>{load.status === 'pto' ? 'PTO' : t('Not working')}</button>}
                      {holiday && <span className="block text-[11px] font-semibold text-gray-500">{t('Holiday')}</span>}
                      {!holiday && (load.wfh || (load.pto > 0 && load.status !== 'pto')) && <span className="block text-[10px] font-bold text-gray-500">{load.wfh && 'WFH '}{load.pto > 0 && load.status !== 'pto' && `PTO ${hours(load.pto)}`}</span>}
                      {mine.map(b => workCard(b))}
                      {!closed && <button aria-label={t('Add work for {name} on {date}', { name: p.name, date: dm(d) })} onClick={() => setAdding({ memberId: p.id, date: d })} className="mt-1 w-full rounded-md text-gray-400 hover:bg-sky hover:text-navy">＋</button>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!people.length && <p className="p-4 text-sm text-gray-600">{t('Nobody matches this filter.')}</p>}
      </div>

      {all.some(i => !i.due) && (
        <p className="text-xs text-gray-600">{t('No Due Date')}: {all.filter(i => !i.due && matches(i)).map(i => <button key={i.id} className={`${link} mr-2`} onClick={() => setSelected(i.id)}>{itemName(i)}</button>)}</p>
      )}

      {sel ? <Detail email={email} board={board} item={sel} all={all} h={healthById.get(sel.id)!} run={run} busy={busy} today={today}
        inRange={view.includes(sel.due)} onShow={() => show(mondayOf(sel.due))} onClose={() => setSelected('')}
        onEdit={() => setEditing({ item: sel })} onCopy={() => setEditing({ item: sel, copy: true })}
        onAdd={() => setAdding({ itemId: sel.id })} onAllocate={onAllocate} />
        : <p className="text-xs text-gray-500">{t('Select a deliverable to see who works on it. Drag a deadline to move it; drag work to move or reassign it.')}</p>}

      {syncing && <LaunchSync board={board} run={run} busy={busy} onClose={() => setSyncing(false)} />}
      {editing && <DeliverableDialog board={board} all={all} {...editing} run={run} busy={busy} onClose={() => setEditing(null)} onSaved={setSelected} />}
      {adding && (
        <Dialog title={t('Add Work')} onClose={() => setAdding(null)} error="">
          <ul className="space-y-1 max-h-72 overflow-auto">
            {board.tasks.filter(x => !x.completedAt && remaining(board, x) > 0 && (!adding.itemId || x.deliverableId === adding.itemId)).map(x => (
              <li key={x.id}><button className={`${chipBtn} ${x.stage === 'internal' ? 'border-l-amber-500 bg-amber-500/10' : colorOf(x.titleId)}`}
                onClick={() => { setAdding(null); onAllocate(x.id, adding.memberId, adding.date); }}>
                <b>{itemOfTask.get(x.id) ? itemName(itemOfTask.get(x.id)!) : `${x.title} ${x.label}`}</b> · {x.category || t(STAGE_LABEL[x.stage])} · {t('{left} of {total} left', { left: hours(remaining(board, x)), total: hours(x.estimatedMinutes) })}
              </button></li>
            ))}
          </ul>
          <p className="text-xs text-gray-600">{t('Meetings, admin and other work without a deadline: create an internal task.')}</p>
          <button className={secondaryBtn} onClick={() => { setAdding(null); onTask(); }}>{t('New Task')}</button>
        </Dialog>
      )}
    </div>
  );
};

const Detail: React.FC<{
  board: Board; item: Item; all: Item[]; h: Health; run: Run; busy: boolean; today: string; inRange: boolean;
  onShow: () => void; onClose: () => void; onEdit: () => void; onCopy: () => void; onAdd: () => void; onAllocate: Props['onAllocate']; email: string;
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
        <button className={`${quietBtn} ml-auto !text-ember`} disabled={busy} onClick={async () => {
          if (window.confirm(t('Cancel {name}? It is hidden from the schedule; hours from today are released for removal; past work is kept.', { name: itemName(item) })) && await run('Cancel Deliverable', b => cancelDeliverable(b, item.id, today))) onClose();
        }}>{t('Cancel Deliverable')}</button>
      </div>
    </section>
  );
};

const DeliverableDialog: React.FC<{
  board: Board; all: Item[]; item?: Item; due?: string; copy?: boolean; run: Run; busy: boolean; onClose: () => void; onSaved: (id: string) => void;
}> = ({ board, all, item, due, copy, run, busy, onClose, onSaved }) => {
  const t = useT();
  const old = copy ? undefined : item;
  const [f, setF] = useState<Deliverable>(() => (item ? { ...toDoc(item), ...(copy ? { id: '', delivered: '', milestone: '' } : {}) } : {
    id: '', titleId: '', title: '', label: '', milestone: '', due: due ?? '', dueTime: '', ownerId: '', priority: '', delivered: '', cancelled: false,
    prerequisiteId: '', blocker: '', notes: '', link: '',
  }));
  const [lines, setLines] = useState<{ category: string; stage: Stage; hrs: string }[]>(() => (copy
    ? item!.tasks.map(x => ({ category: x.category ?? '', stage: x.stage, hrs: String(x.estimatedMinutes / 60) }))
    : old ? [] : [{ category: '', stage: 'creative', hrs: '' }]));
  const set = (p: Partial<Deliverable>) => setF(x => ({ ...x, ...p }));
  // Never guessed from the label: a person picks the type when the first work is added.
  const [kind, setKind] = useState<Kind | ''>(item?.tasks[0]?.kind ?? '');
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = f.id || newDeliverableId(f.title, f.label, f.milestone);
    if (!old && all.some(x => x.id === id)) return window.alert(t('This deliverable already exists.'));
    const add: Effort[] = lines.filter(l => Number(l.hrs) > 0).map(l => ({ category: l.category, stage: l.stage, minutes: Math.round(Number(l.hrs) * 60) }));
    const known = all.find(x => x.title === f.title.trim());
    if (await run(old ? 'Edit deliverable' : 'New Deliverable', b => saveDeliverable(b, { ...f, id, title: f.title.trim(), titleId: f.titleId || known?.titleId || '' }, add,
      !old?.tasks.length || kind !== old.tasks[0].kind ? kind || undefined : undefined))) { onSaved(id); onClose(); }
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
