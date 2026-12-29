// Resource Planner screen: backlog on the left, one row per person, one column per day.
// Members get a read-only list of their own confirmed bookings.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Hourglass, Lock, Pencil, Undo2 } from 'lucide-react';
import { card, input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useLanguage, useT } from '../language';
import { OpsAccess, OpsContent, canSeeLeadership } from '../model';
import { friendlyError } from '../data';
import { Banner } from '../pages';
import { Undo, commit, undoWrites, useBoard } from './data';
import {
  BacklogGroup, Board, Booking, PlanError, STAGES, STAGE_LABEL, STATE_LABEL, Task, Write, addDays, backlogGroup,
  TimeLog, creativeOf, dayId, halfLabel, isConfirmed, dayLoad, deaccent, effectiveDue, handoffReady, hours, isWeekend, mixDemand, mondayOf, pendingChanges,
  putTask, remaining, taskWarnings, todayInVietnam, trackerQueue,
  holidayOn, loggedMinutes, applyWrites, isTrailer,
} from './model';
import { TrailerPanel } from './TrailerPanel';
import { ExperiencePanel } from './Experience';
import { reconcile } from './imports';
import { useLibrary } from './libraryData';
import type { Candidate } from './matching';
import { SuggestDialog } from './SuggestDialog';
import { AutoAllocate, Ghost, ghostStyle } from './AutoAllocate';
import { AllocateDialog, DeadlineImport, PTO_STRIPES, PersonDialog, ReviewDialog, SnapshotImport, StudioOffDialog, TaskDialog, Menu } from './dialogs';
import { LogDialog, LogSummary } from './TimeLogs';
import { SpockSync, TeamToday, refreshAttendance, useSpockConfig } from './Availability';
import { ForecastTab } from './ForecastTab';
import { ReadinessLab } from './ReadinessLab';
import { AddWorkDialog, DeliverableDialog, Detail, HealthBadge, QuickFilter, QuickMenu, chipBtn, colorOf, dm, matchesQuick } from './DeliverableViews';
import { Item, closeDeliverable, dueOf, health, itemName, listDeliverables, relatedBookings, saveDeliverable, toDoc } from './deliverables';
import { LaunchSync } from './LaunchSync';

export type Run = (action: string, plan: (board: Board) => Write[], reason?: string) => Promise<boolean>;

type Open =
  | { kind: 'allocate'; taskId: string; memberId?: string; date?: string; bookingId?: string; role?: Booking['role']; plan?: Candidate['slots'] }
  | { kind: 'suggest'; taskId: string }
  | { kind: 'task'; taskId?: string; memberId?: string; date?: string }
  | { kind: 'person'; memberId: string; monday?: string }
  | { kind: 'deliverable'; item?: Item; due?: string; copy?: boolean }
  | { kind: 'addWork'; memberId?: string; date?: string; itemId?: string }
  | { kind: 'sync' }
  | { kind: 'deadlines' } | { kind: 'snapshot' } | { kind: 'review' } | { kind: 'logs' } | { kind: 'studio' };

const GROUPS: [BacklogGroup, string][] = [['unallocated', 'Unallocated'], ['partial', 'Partially allocated'], ['review', 'Needs review']];
const STAGE_COLOR: Record<string, string> = {
  creative: 'bg-blue-500/15 text-blue-800 dark:text-blue-200 border-blue-500',
  mix: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border-emerald-500',
  revise: 'bg-purple-500/15 text-purple-800 dark:text-purple-200 border-purple-500',
  internal: 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500',
};
const NAME_COL = 176, DAY_COL = 150; // board column widths in px
const chip = 'text-[10px] font-bold rounded-full px-1.5 py-0.5 whitespace-nowrap';

const btnIcon = 'w-3.5 h-3.5 flex-shrink-0';
const cardBtn = 'flex items-center justify-center gap-1.5 rounded-lg border border-current/25 bg-surface text-gray-800 px-2 py-1.5 font-semibold hover:brightness-95 disabled:opacity-50';
const menuItem = 'text-left text-sm font-semibold rounded-lg px-2 py-1.5 hover:bg-sky hover:text-navy';

export const shortDay = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;

export const PlannerPage: React.FC<{ uid: string; email: string; access: OpsAccess; titles: OpsContent[] }> = ({ uid, email, access, titles }) => {
  const planner = canSeeLeadership(access);
  const data = useBoard(planner, email);
  const t = useT();
  if (data.error) return <Banner tone="error">{t(data.error)}</Banner>;
  if (!data.loaded) return <p role="status" className="text-sm text-gray-400 font-bold">{t('Loading…')}</p>;
  return planner
    ? <PlannerBoard {...data} uid={uid} email={email} titles={titles.filter(c => c.type === 'naming' && c.status === 'published')} />
    : <MySchedule bookings={data.board.bookings} logs={data.logs} email={email} />;
};

const useWeek = () => {
  const [monday, setMonday] = useState(() => mondayOf(todayInVietnam()));
  return { monday, move: (n: number) => setMonday(m => addDays(m, n * 7)), today: () => setMonday(mondayOf(todayInVietnam())), show: (date: string) => setMonday(mondayOf(date)) };
};

const WeekNav: React.FC<{ week: ReturnType<typeof useWeek> }> = ({ week }) => {
  const t = useT();
  return (
    <div className="flex items-center gap-2">
      <button onClick={() => week.move(-1)} aria-label={t('Previous week')} className={secondaryBtn}><ChevronLeft className="w-4 h-4" /></button>
      <button onClick={week.today} className={secondaryBtn}>{t('Today')}</button>
      <button onClick={() => week.move(1)} aria-label={t('Next week')} className={secondaryBtn}><ChevronRight className="w-4 h-4" /></button>
      <b className="text-sm text-gray-800 whitespace-nowrap">{shortDay(week.monday)} – {shortDay(addDays(week.monday, 6))} · {addDays(week.monday, 6).slice(0, 4)}</b>
    </div>
  );
};

export const MySchedule: React.FC<{ bookings: Booking[]; logs: TimeLog[]; email: string }> = ({ bookings, logs, email }) => {
  const t = useT();
  const week = useWeek();
  const [logging, setLogging] = useState<{ booking?: Booking; log?: TimeLog } | null>(null);
  // Sessions worked this week or on this week's bookings, so every one stays editable,
  // including work done ahead of the booked day or on a booking since moved.
  const inWeek = (date: string) => date >= week.monday && date <= addDays(week.monday, 6);
  const shownIds = new Set(bookings.filter(b => inWeek(b.date)).map(b => b.id));
  const weekLogs = logs.filter(l => inWeek(l.workDate) || shownIds.has(l.bookingId))
    .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.title.localeCompare(b.title));
  const days = Array.from({ length: 7 }, (_, i) => addDays(week.monday, i)).filter(d => !isWeekend(d) || bookings.some(b => b.date === d));
  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 className="font-bold text-2xl text-gray-900 tracking-tight">{t('My schedule')}</h1>
        <p className="text-sm text-gray-600">{t('Only your confirmed bookings and internal work. Official production bookings live on the Production Tracker.')}</p>
      </header>
      <WeekNav week={week} />
      {days.map(date => {
        const mine = bookings.filter(b => b.date === date);
        return (
          <section key={date} className={card}>
            <h2 className="text-sm font-bold text-gray-800">{shortDay(date)}</h2>
            {mine.length === 0 ? <p className="text-sm text-gray-500 mt-1">{t('Nothing confirmed.')}</p> : (
              <ul className="mt-2 space-y-1.5">
                {mine.map(b => {
                  const logged = loggedMinutes(logs.filter(l => l.bookingId === b.id));
                  return (
                    <li key={b.id} className={`rounded-xl border px-3 py-2 text-sm flex flex-wrap items-center gap-2 ${STAGE_COLOR[b.stage]}`}>
                      <span className="mr-auto">
                        <b>{b.title} {b.label}</b> · {t(STAGE_LABEL[b.stage])} · {hours(b.minutes)} · {t(STATE_LABEL[b.state])}
                        <span className="block text-xs">{logged === null ? t('Not logged') : t('Logged {hours}', { hours: hours(logged) })}</span>
                      </span>
                      {b.visible && <button onClick={() => setLogging({ booking: b })} className={secondaryBtn}>{t('Log time')}</button>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      {weekLogs.length > 0 && (
        <section className={card}>
          <h2 className="text-sm font-bold text-gray-800">{t('My logged time')}</h2>
          <ul className="mt-2 space-y-1.5">
            {weekLogs.map(l => (
              <li key={l.id} className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm">
                <span className="mr-auto">{shortDay(l.workDate)} · <b>{l.title} {l.label}</b> · {t(STAGE_LABEL[l.stage])} · {hours(l.minutes)} · {t(l.type === 'revision' ? 'Revision' : 'Production')}</span>
                <button onClick={() => setLogging({ log: l })} className="font-semibold underline">{t('Edit')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {logging && <LogDialog {...logging} email={email} onClose={() => setLogging(null)} />}
    </div>
  );
};

type BoardProps = ReturnType<typeof useBoard> & { uid: string; email: string; titles: OpsContent[] };

export const PlannerBoard: React.FC<BoardProps> = ({ board: saved, latest, logs, uid, email, titles }) => {
  // Bookings being saved are drawn at once; the server check in commit() takes a while.
  const [saving, setSaving] = useState<Write[]>([]);
  const board = saving.length ? applyWrites(saved, saving) : saved;
  const t = useT();
  const { language } = useLanguage();
  const week = useWeek();
  const [filters, setFilters] = useState({ person: '', q: '', stage: '', state: '', source: '' });
  const [weekend, setWeekend] = useState(false);
  const [selected, setSelected] = useState('');
  const [hidePanel, setHidePanel] = useState(false);
  const history = useLibrary(true);
  const { library } = history;
  const task = board.tasks.find(x => x.id === selected);
  const [open, setOpen] = useState<Open | null>(null);
  const [undo, setUndo] = useState<Undo[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const [tab, setTab] = useState<'lab' | 'schedule' | 'forecast' | 'spock'>('schedule');
  const [dueId, setDueId] = useState('');
  const [quick, setQuick] = useState<QuickFilter>('');
  const [who, setWho] = useState<'' | 'available' | 'over' | 'mine'>('');
  const [showDue, setShowDue] = useState(true);
  // The board starts one week before the week in view and grows as it is scrolled.
  // shortcut: columns are never dropped; window them if long scrolling gets slow.
  const [range, setRange] = useState(() => ({ from: addDays(week.monday, -7), count: 4 }));
  const scroller = useRef<HTMLDivElement>(null);
  const keep = useRef<number | null>(null); // distance from the right edge, held while weeks are added on the left
  const jump = useRef(true); // scroll to the week in view after the next render
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const col = el.querySelector<HTMLElement>(`th[data-date="${week.monday}"]`);
    if (jump.current && col) el.scrollLeft = col.offsetLeft - NAME_COL;
    else if (keep.current !== null) el.scrollLeft = el.scrollWidth - keep.current;
    jump.current = false; keep.current = null;
  }, [range]);
  useLayoutEffect(() => { jump.current = true; setRange(r => ({ ...r })); }, [tab]);
  const goTo = (date: string) => { const monday = mondayOf(date); jump.current = true; week.show(monday); setRange({ from: addDays(monday, -7), count: 4 }); };
  const onScroll = () => {
    const el = scroller.current!;
    if (jump.current || keep.current !== null) return;
    const middle = el.scrollLeft + NAME_COL + DAY_COL * 2.5;
    const col = [...el.querySelectorAll<HTMLElement>('th[data-date]')].filter(x => x.offsetLeft <= middle).pop();
    if (col) week.show(col.dataset.date!);
    if (el.scrollLeft < 300) {
      keep.current = el.scrollWidth - el.scrollLeft;
      setRange(r => ({ from: addDays(r.from, -7), count: r.count + 1 }));
    } else if (el.scrollLeft + el.clientWidth > el.scrollWidth - 600) setRange(r => ({ ...r, count: r.count + 1 }));
  };
  const spock = useSpockConfig();
  const [attendanceNote, setAttendanceNote] = useState<Awaited<ReturnType<typeof refreshAttendance>>>(null);
  const [refreshing, setRefreshing] = useState(false);

  const run = async (action: string, plan: (board: Board) => Write[], reason?: string, partial?: boolean) => {
    setBusy(true); setError('');
    try {
      const u = await commit({ uid, email }, action, plan, reason);
      if (u.writes.length) setUndo(s => [...s.slice(-19), { ...u, partial }]);
      return true;
    } catch (e) {
      setError(e instanceof PlanError ? e.message : friendlyError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  // Closes the dialog without waiting. A plan that fails here keeps it open; one the server refuses is taken back and reported.
  const saveNow: Run = async (action, plan, reason) => {
    try { setSaving(plan(saved)); } catch (e) { setError(e instanceof PlanError ? e.message : friendlyError(e)); return false; }
    void run(action, plan, reason).finally(() => setSaving([]));
    return true;
  };
  const errorBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) errorBox.current?.scrollIntoView({ block: 'nearest' }); }, [error]);
  const doUndo = async () => {
    const last = undo[undo.length - 1];
    if (!last) return;
    setBusy(true); setError('');
    try { await commit({ uid, email }, `Undo: ${last.label}`, undoWrites(last)); }
    catch (e) { setError(e instanceof PlanError ? e.message : friendlyError(e)); }
    finally { setUndo(s => s.slice(0, -1)); setBusy(false); }
  };
  useEffect(() => { if (selected && !board.tasks.some(x => x.id === selected)) setSelected(''); }, [board.tasks, selected]);
  const startAuto = async () => {
    setRefreshing(true);
    setAttendanceNote(await refreshAttendance(spock.config, run));
    setRefreshing(false);
    setAuto(true);
  };

  const today = todayInVietnam();
  const deliverables = listDeliverables(board).filter(i => !i.cancelled);
  const healthById = new Map(deliverables.map(i => [i.id, health(board, i, today, deliverables)]));
  // A weekend column also opens when something is due on it, so no deadline is hidden.
  const days = Array.from({ length: range.count * 7 }, (_, i) => addDays(range.from, i)).filter(d => weekend || !isWeekend(d) || deliverables.some(i => i.due === d));
  const view = days.filter(d => d >= week.monday && d <= addDays(week.monday, 6)); // totals and filters follow the week in view
  const q = deaccent(filters.q.trim());
  const matches = (x: { title: string; label: string; stage: string }) =>
    (!q || deaccent(`${x.title} ${x.label}`).includes(q)) && (!filters.stage || x.stage === filters.stage);
  const shownBookings = board.bookings.filter(b => matches(b) && (!filters.state || b.state === filters.state) && (!filters.source || b.source === filters.source));
  // Filters only choose what is drawn: hours are always counted from every booking.
  const people = board.people.filter(p => {
    if (filters.person && p.id !== filters.person) return false;
    if (who === 'mine') return p.id === email;
    if (who === 'over') return view.some(d => dayLoad(board, p, d).over > 0);
    if (who === 'available') return view.some(d => d >= today && dayLoad(board, p, d).free > 0);
    return true;
  });
  const shownDue = deliverables.filter(i => {
    const h = healthById.get(i.id)!;
    return (!q || deaccent(itemName(i)).includes(q)) && (!filters.person || i.ownerId === filters.person || h.lines.some(l => l.memberId === filters.person))
      && matchesQuick(i, h, quick, today);
  });
  const narrowed = !!(quick || filters.person);
  const sel = deliverables.find(i => i.id === dueId);
  const related = sel ? relatedBookings(board, sel, deliverables) : null;
  const own = new Set(related?.own.map(b => b.id)), before = new Set(related?.before.map(b => b.id));
  const itemOfTask = new Map(deliverables.flatMap(i => i.tasks.map(x => [x.id, i] as const)));
  const attention = shownDue.filter(i => ['overdue', 'blocked', 'risk', 'allocate'].includes(healthById.get(i.id)!.key) && i.due && i.due <= addDays(week.monday, 6));
  const backlog = board.tasks.filter(x => !x.completedAt && matches(x)).map(task => ({ task, group: backlogGroup(board, task) })).filter(x => x.group)
    .sort((a, b) => (effectiveDue(a.task) || '9999').localeCompare(effectiveDue(b.task) || '9999') || a.task.title.localeCompare(b.task.title));
  const demand = mixDemand(board, week.monday, addDays(week.monday, 6));
  const conflicts = latest ? reconcile(board, latest.rows).conflicts : [];
  const conflictIds = new Set(conflicts.flatMap(c => c.candidates.map(b => b.id)));
  const pending = pendingChanges(board).length, queue = trackerQueue(board).length;
  const stale = !latest || Date.now() - Date.parse(latest.dataUpdatedAt || latest.importedAt) > 24 * 3600 * 1000;

  // Clicking a deadline opens its details and picks its first unbooked task, ready to be placed on a day.
  const pickDue = (i: Item) => {
    const on = dueId === i.id;
    setDueId(on ? '' : i.id);
    setSelected(on ? '' : i.tasks.find(x => !x.completedAt && remaining(board, x) > 0)?.id ?? '');
  };
  const reschedule = (e: React.DragEvent, due: string) => {
    e.preventDefault();
    const [kind, id] = e.dataTransfer.getData('text/plain').split(':');
    const item = kind === 'due' ? deliverables.find(i => i.id === id) : undefined;
    if (!item || item.due === due) return;
    const after = relatedBookings(board, item, deliverables).own.filter(b => b.date > due).length;
    if (!window.confirm(`${t('Move the deadline of {name} to {date}? Booked work stays where it is.', { name: itemName(item), date: dm(due) })}${after ? `\n⚠ ${t('{count} bookings would fall after the deadline.', { count: after })}` : ''}`)) return;
    run('Move deadline', b => saveDeliverable(b, { ...toDoc(listDeliverables(b).find(x => x.id === id)!), due }));
  };

  const drop = (e: React.DragEvent, memberId: string, date: string) => {
    e.preventDefault();
    const [kind, id] = e.dataTransfer.getData('text/plain').split(':');
    const b = board.bookings.find(x => x.id === id);
    if (kind === 'booking' && b) setOpen({ kind: 'allocate', taskId: b.taskId, bookingId: b.id, memberId, date });
    if (kind === 'task') setOpen({ kind: 'allocate', taskId: id, memberId, date });
    if (kind === 'ghost') ghosts.find(g => g.key === id)?.move(memberId, date);
  };
  const drag = (value: string) => (e: React.DragEvent) => { e.dataTransfer.setData('text/plain', value); e.dataTransfer.effectAllowed = 'move'; };
  const filter = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) => setFilters(f => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end gap-3">
        <div className="flex-1 basis-80">
          <h1 className="font-bold text-2xl text-gray-900 tracking-tight">{t('Resource Planner')}</h1>
          <p className="text-sm text-gray-600">{t('Try out the schedule here. Official production bookings are made on the Production Tracker.')}</p>
        </div>
        <button onClick={doUndo} disabled={!undo.length || busy} className={`${secondaryBtn} disabled:opacity-50`}><Undo2 className="w-4 h-4 inline mr-1" />{t('Undo')}</button>
        <Menu label={t('More')}>
          <a href="#/library" className={menuItem}>{t('Title Library')}</a>
          <button onClick={() => setOpen({ kind: 'logs' })} className={menuItem}>{t('Time Logged')}</button>
          <button onClick={() => setOpen({ kind: 'deadlines' })} className={menuItem}>{t('Import Deadlines')}</button>
          <button onClick={() => setOpen({ kind: 'snapshot' })} className={menuItem}>{t('Import Tracker Snapshot')}</button>
          <button onClick={() => setOpen({ kind: 'sync' })} className={menuItem}>{t('Sync Launch Calendar')}</button>
          <button onClick={() => setOpen({ kind: 'studio' })} className={menuItem}>{t('Studio Off')}</button>
        </Menu>
        <button onClick={() => setOpen({ kind: 'review' })} className={secondaryBtn}>{t('Review Changes')} ({pending + queue + conflicts.length})</button>
        <button onClick={() => { setTab('schedule'); startAuto(); }} disabled={refreshing} aria-pressed={auto} className={secondaryBtn}>{refreshing ? t('Refreshing attendance…') : t('Auto Allocate')}{picked.size > 0 && ` (${picked.size})`}</button>
        <button onClick={() => setOpen({ kind: 'task' })} className={primaryBtn}>＋ {t('New Task')}</button>
        <button onClick={() => setOpen({ kind: 'deliverable', due: today })} className={primaryBtn}>＋ {t('New Deliverable')}</button>
      </header>

      <nav className="flex flex-wrap gap-1 border-b" aria-label={t('Planner views')}>
        {([['schedule', 'Schedule Board'], ['lab', 'Readiness Lab'], ['forecast', 'Forecast'], ['spock', 'Spock Sync']] as const).map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)} aria-current={tab === key ? 'page' : undefined}
            className={`px-3 py-1.5 text-sm font-bold border-b-2 ${tab === key ? 'border-brand text-gray-900' : 'border-transparent text-gray-500'}`}>{t(label)}</button>
        ))}
      </nav>
      {error && <div ref={errorBox}><Banner tone="error">{t(error)}</Banner></div>}
      {spock.error && <Banner tone="error">{t(spock.error)}</Banner>}
      {attendanceNote && <Banner>{t(attendanceNote.text, attendanceNote.values)}</Banner>}
      {tab === 'lab' && <ReadinessLab />}
      {tab === 'spock' && <SpockSync board={board} config={spock.config} email={email} run={run} busy={busy} />}
      {tab === 'forecast' && <ForecastTab board={board} logs={logs} />}
      {tab === 'schedule' && <>
      <TeamToday board={board} config={spock.config} latest={latest} onEdit={(memberId, date) => setOpen({ kind: 'person', memberId, monday: mondayOf(date) })} />
      {stale && (
        <Banner>{latest
          ? t('Tracker data is old: last updated {date}. Import a fresh snapshot before relying on free time.', { date: new Date(latest.dataUpdatedAt || latest.importedAt).toLocaleString() })
          : t('No Tracker snapshot yet, so booked and free time may be incomplete.')}</Banner>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <WeekNav week={{ ...week, move: n => goTo(addDays(week.monday, n * 7)), today: () => goTo(todayInVietnam()), show: goTo }} />
        <span className="flex-1" />
        {saving.length > 0 && <span role="status" className="text-xs font-bold text-gray-500">{t('Saving…')}</span>}
        {attention.length > 0 && <span className="text-xs font-bold text-ember">{t('{count} need attention', { count: attention.length })}</span>}
        <QuickMenu quick={quick} onChange={setQuick} />
        <input type="search" aria-label={t('Search title')} placeholder={t('Search title')} value={filters.q} onChange={filter('q')} className={`${input} !w-40`} />
        <select aria-label={t('Person')} value={filters.person} onChange={filter('person')} className={`${input} !w-auto`}>
          <option value="">{t('Everyone')}</option>{board.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select aria-label={t('People shown')} value={who} onChange={e => setWho(e.target.value as typeof who)} className={`${input} !w-auto`}>
          <option value="">{t('All people')}</option><option value="available">{t('Has free time')}</option><option value="over">{t('Over capacity')}</option><option value="mine">{t('My schedule')}</option>
        </select>
        {(filters.q || filters.person || quick || who) && <button className="text-xs font-semibold underline" onClick={() => { setFilters(f => ({ ...f, q: '', person: '' })); setQuick(''); setWho(''); }}>{t('Clear filters')}</button>}
        <Menu end label={`${t('Filters')}${[filters.stage, filters.state, filters.source, weekend].filter(Boolean).length ? ` (${[filters.stage, filters.state, filters.source, weekend].filter(Boolean).length})` : ''}`}>
        <label className="text-sm font-semibold flex items-center gap-1.5 px-2 py-1"><input type="checkbox" checked={weekend} onChange={e => setWeekend(e.target.checked)} />{t('Weekend')}</label>
        <select aria-label={t('Stage')} value={filters.stage} onChange={filter('stage')} className={`${input} !w-auto`}>
          <option value="">{t('All stages')}</option>{STAGES.map(s => <option key={s} value={s}>{t(STAGE_LABEL[s])}</option>)}
        </select>
        <select aria-label={t('Status')} value={filters.state} onChange={filter('state')} className={`${input} !w-auto`}>
          <option value="">{t('All statuses')}</option>{Object.entries(STATE_LABEL).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
        </select>
        <select aria-label={t('Source')} value={filters.source} onChange={filter('source')} className={`${input} !w-auto`}>
          <option value="">{t('All sources')}</option><option value="hub">{t('Audio Hub')}</option><option value="tracker">{t('Tracker')}</option>
        </select>
        </Menu>
      </div>
      <p className="text-xs font-semibold text-gray-600">
        {t('Mix/Master this week: {booked} booked · {unbooked} still unbooked and due by Sunday', { booked: hours(demand.booked), unbooked: hours(demand.unbooked) })}
      </p>

      {auto && <AutoAllocate board={board} library={history.loaded && !history.error && (library.titles.length || library.credits.length) ? library : null}
        libraryLoaded={history.loaded} picked={picked} setPicked={setPicked} stale={stale} conflicts={conflicts.length} busy={busy}
        save={run} onGhosts={setGhosts} onShow={goTo} onClose={() => setAuto(false)} />}

      {task && hidePanel && <button className={secondaryBtn} onClick={() => setHidePanel(false)}>{t('Experience for {name}', { name: `${task.title} ${task.label}` })}</button>}
      <div id="planner-board" className={`grid gap-4 items-start scroll-mt-4 ${auto ? '' : task && !hidePanel ? 'xl:grid-cols-[250px_minmax(0,1fr)_300px]' : 'xl:grid-cols-[250px_minmax(0,1fr)]'}`}>
        <aside className={`${auto ? 'hidden' : ''} ${card} !p-3 space-y-3 max-h-[45vh] xl:max-h-[75vh] overflow-y-auto`} aria-label={t('Backlog')}>
          <p className="text-xs text-gray-500">{selected ? t('Now choose a day in the calendar.') : t('Click a task for its actions. Drag it onto a day, or select it and choose a day.')}</p>
          {GROUPS.map(([group, label]) => {
            const items = backlog.filter(x => x.group === group);
            return (
              <div key={group}>
                <h2 className="text-xs font-bold text-gray-700 uppercase tracking-wide">{t(label)} ({items.length})</h2>
                <ul className="mt-1.5 space-y-1.5">
                  {items.map(({ task }) => (
                    <TaskCard key={task.id} email={email} picked={picked.has(task.id)} onPick={group === 'review' ? undefined : () => setPicked(p => { const n = new Set(p); if (!n.delete(task.id)) n.add(task.id); return n; })} board={board} task={task} selected={selected === task.id} onSelect={() => { setDueId(''); setSelected(s => (s === task.id ? '' : task.id)); }}
                      onEdit={() => setOpen({ kind: 'task', taskId: task.id })}
                      onSuggest={() => { setSelected(task.id); setOpen({ kind: 'suggest', taskId: task.id }); }} onDrag={drag(`task:${task.id}`)} run={run} busy={busy} />
                  ))}
                </ul>
              </div>
            );
          })}
          {board.tasks.some(x => x.completedAt) && (
            <details>
              <summary className="cursor-pointer text-xs font-bold text-gray-700">{t('Completed')} ({board.tasks.filter(x => x.completedAt).length})</summary>
              <ul className="mt-1 space-y-1 text-xs">
                {board.tasks.filter(x => x.completedAt).map(x => (
                  <li key={x.id} className="flex flex-wrap gap-2"><span className="mr-auto">{x.title} {x.label} · {t(STAGE_LABEL[x.stage])}</span>
                    {/* A trailer goes back through its stages: a reason, and a new version if the Creative changes. */}
                    {x.kind !== 'trailer' || (x.stage !== 'creative' && x.stage !== 'mix')
                      ? <button className="font-semibold underline" disabled={busy} onClick={() => run('Reopen task', b => [putTask({ ...b.tasks.find(y => y.id === x.id)!, completedAt: '' })])}>{t('Reopen')}</button>
                      : x.stage === 'creative' && <div className="basis-full"><TrailerPanel board={board} id={x.deliverableId} run={run} busy={busy} email={email} /></div>}</li>
                ))}
              </ul>
            </details>
          )}
        </aside>

        <div ref={scroller} onScroll={onScroll} className={`${card} !p-0 overflow-auto max-h-[75vh] overscroll-x-contain max-xl:order-last`}>
          <table className="table-fixed border-collapse text-xs" style={{ width: NAME_COL + days.length * DAY_COL }}>
            <thead className="sticky top-0 z-20 bg-page">
              <tr>
                <th scope="col" className="sticky left-0 z-10 w-44 bg-page text-left p-2 border-b border-r">{t('Team')} · {people.length}</th>
                {days.map(d => <th key={d} data-date={d} scope="col" className={`p-2 border-b border-r text-left ${d === todayInVietnam() ? 'text-brand' : ''}`}>{new Date(`${d}T00:00:00`).toLocaleDateString(language, { weekday: 'short' })} {shortDay(d)}
                  {holidayOn(board, d) && <span className="block text-[11px]">{t('Holiday')}</span>}
                </th>)}
              </tr>
              <tr>
                <th scope="row" className="sticky left-0 z-10 bg-page text-left align-top p-2 border-b-2 border-r">
                  <button className="font-bold" aria-expanded={showDue} onClick={() => setShowDue(v => !v)}>{showDue ? '▾' : '▸'} {t('Deliverables')}</button>
                  <span className="block font-normal text-gray-500">{t('By due date')}</span>
                </th>
                {days.map(d => {
                  const due = shownDue.filter(i => i.due === d);
                  return (
                    <td key={d} className="align-top p-1.5 border-b-2 border-r" onDragOver={e => e.preventDefault()} onDrop={e => reschedule(e, d)}>
                      <div className="max-h-56 overflow-y-auto">
                        {!showDue ? (due.length > 0 && <b>{due.length}</b>) : due.map(i => {
                          const h = healthById.get(i.id)!;
                          // A trailer is delivered through its stages, in the detail panel.
                          const canClose = !i.delivered && !isTrailer(board, i.id);
                          return (
                            <div key={i.id} className="relative">
                            <button draggable onDragStart={drag(`due:${i.id}`)} aria-pressed={dueId === i.id} title={itemName(i)} onClick={() => pickDue(i)}
                              className={`${chipBtn} ${colorOf(i.titleId)} ${dueId === i.id ? 'ring-2 ring-brand' : sel && i.id !== sel.prerequisiteId ? 'opacity-40' : ''}`}>
                              <span className={`block font-bold text-gray-900 break-words ${canClose ? 'pr-6' : ''}`}>{itemName(i)}{i.priority === 'high' && ' ❗'}</span>
                              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-1">
                                <HealthBadge k={h.key} />
                                <span className="text-[11px] font-semibold text-gray-600">{[h.missing > 0 && h.key !== 'delivered' && h.key !== 'paused' && t('{hours} missing', { hours: hours(h.missing) }), i.dueTime].filter(Boolean).join(' · ')}</span>
                              </span>
                            </button>
                            {/* Beside the card, not inside it: a button cannot hold a button. */}
                            {canClose && <button type="button" disabled={busy} title={t('Mark Delivered')} aria-label={`${t('Mark Delivered')}: ${itemName(i)}`}
                              onClick={() => saveNow('Mark Delivered', b => closeDeliverable(b, listDeliverables(b).find(x => x.id === i.id)!, { delivered: today }, today))}
                              className="absolute top-2 right-1 grid place-items-center w-6 h-6 rounded-full border border-gray-300 bg-surface text-gray-500 hover:bg-go hover:border-go hover:text-white disabled:opacity-50">
                              <Check aria-hidden="true" className="w-3.5 h-3.5" />
                            </button>}
                            </div>
                          );
                        })}
                      </div>
                      <button aria-label={t('New deliverable due {date}', { date: dm(d) })} onClick={() => setOpen({ kind: 'deliverable', due: d })} className="mt-1 w-full rounded-md text-gray-400 hover:bg-sky hover:text-navy">＋</button>
                    </td>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {people.map(p => {
                const loads = view.map(d => dayLoad(board, p, d));
                const booked = loads.reduce((s, l) => s + l.booked, 0), cap = loads.reduce((s, l) => s + l.capacity, 0);
                const unknown = view.filter((d, i) => loads[i].capacity > 0 && !isConfirmed(board.days.find(x => x.id === dayId(p.id, d)))).length;
                return (
                  <tr key={p.id}>
                    <th scope="row" className="sticky left-0 z-10 bg-page text-left align-top p-2 border-b border-r font-normal">
                      <button onClick={() => setOpen({ kind: 'person', memberId: p.id })} title={t('Edit week')} aria-label={t('Edit week for {name}', { name: p.name })} className="block font-bold text-sm text-gray-900 text-left underline decoration-dotted underline-offset-4">{p.name}</button>
                      <span className="block text-gray-500">{p.primaryStage === 'mix' ? t('Engineer · Mix + Creative') : t('Creative')}</span>
                      <span className={`block font-semibold ${booked > cap ? 'text-ember' : 'text-gray-700'}`}>{hours(booked)} / {hours(cap)}</span>
                      <progress value={booked} max={cap || 1} aria-label={t('Booked hours for {name}', { name: p.name })} className="w-full h-1.5 accent-brand" />
                      <span className="block text-gray-500">{unknown ? t('{count} days unconfirmed', { count: unknown }) : t('{hours} unbooked', { hours: hours(Math.max(0, cap - booked)) })}</span>
                    </th>
                    {days.map(date => {
                      const load = dayLoad(board, p, date);
                      const mine = shownBookings.filter(b => b.memberId === p.id && b.date === date);
                      const holiday = holidayOn(board, date);
                      return (
                        <td key={date} className={`align-top p-1.5 border-b border-r h-24 ${load.status === 'pto' || holiday ? PTO_STRIPES : ''}`}
                          onDragOver={e => e.preventDefault()} onDrop={e => drop(e, p.id, date)}
                          onContextMenu={e => { e.preventDefault(); setOpen({ kind: 'task', memberId: p.id, date }); }}>
                          <button
                            disabled={!selected}
                            onClick={() => setOpen({ kind: 'allocate', taskId: selected, memberId: p.id, date })}
                            aria-label={t('{name}, {date}: place the selected task', { name: p.name, date: shortDay(date) })}
                            className={`w-full text-left rounded-md px-1 py-0.5 font-semibold enabled:hover:bg-sky enabled:ring-1 enabled:ring-brand/40 ${load.over ? 'text-ember' : 'text-gray-500'}`}>
                            {holiday && !load.booked ? t('Holiday')
                              : load.status === 'pto' ? 'PTO'
                              : load.status === 'off' ? t('Not planned')
                              : load.over ? t('{hours} over', { hours: hours(load.over) })
                              : load.status === 'unknown' ? <><span aria-hidden="true" title={t('Unknown')}>–</span><span className="sr-only">{t('Unknown')}</span></>
                              : load.status === 'free' ? t('Free {hours}', { hours: hours(load.free) })
                              : t('{hours} left', { hours: hours(load.free) })}
                          </button>
                          <span className="flex gap-1">
                            {!holiday && load.wfh && <span className={`${chip} bg-sky text-navy`}>WFH {halfLabel(board.days.find(x => x.id === dayId(p.id, date)), 'wfh')}</span>}
                            {load.pto > 0 && load.status !== 'pto' && <span className={`${chip} bg-rose text-ember`}>PTO {halfLabel(board.days.find(x => x.id === dayId(p.id, date)), 'pto') || hours(load.pto)}</span>}
                          </span>
                          {ghosts.filter(g => g.memberId === p.id && g.date === date && (!q || deaccent(g.title).includes(q))
                            && (!filters.stage || board.tasks.find(x => x.id === g.taskId)?.stage === filters.stage)).map(g => (
                            <button key={g.key} draggable onDragStart={drag(`ghost:${g.key}`)} onClick={g.open}
                              title={g.title} className={`mt-1 block w-full text-left rounded-lg px-1.5 py-1 border-2 ${ghostStyle(g)}`}>
                              <span className="block font-bold truncate">{g.pinned && '📌 '}{g.title.split(' · ')[0]}</span>
                              <span className="block">{g.title.split(' · ')[1]} · {hours(g.minutes)}</span>
                              {(g.previewOnly || g.tentative) && <span className="block opacity-80">{t(g.previewOnly ? 'Preview only' : 'Tentative')}</span>}
                            </button>
                          ))}
                          {mine.map(b => {
                            const item = itemOfTask.get(b.taskId), work = board.tasks.find(x => x.id === b.taskId);
                            const late = item && work ? dueOf(item, work) : item?.due;
                            const dim = (sel && !own.has(b.id) && !before.has(b.id)) || (narrowed && !shownDue.some(i => i.id === item?.id));
                            return (
                            <button key={b.id} draggable={!b.locked && !b.removal} onDragStart={drag(`booking:${b.id}`)}
                              onClick={() => { if (item) setDueId(item.id); setOpen({ kind: 'allocate', taskId: b.taskId, bookingId: b.id, memberId: b.memberId, date: b.date }); }}
                              className={`${own.has(b.id) ? 'ring-2 ring-brand' : before.has(b.id) ? 'outline-2 outline-dashed outline-purple-500' : ''} ${dim ? 'opacity-35' : ''} mt-1 block w-full text-left rounded-lg px-1.5 py-1 border ${STAGE_COLOR[b.stage]} ${b.state === 'draft' ? 'border-dashed' : 'border-solid'} ${b.removal ? 'line-through opacity-60' : ''}`}>
                              <span className="block font-bold truncate">{b.locked && <Lock aria-label={t('Locked')} className="w-3 h-3 inline mr-0.5" />}{b.title} {b.label}</span>
                              <span className="block">{item?.milestone && `${item.milestone} · `}{work?.category || t(STAGE_LABEL[b.stage])} · {hours(b.minutes)}{b.role === 'support' && ` · ${t('Support')}`}{late && b.date > late && <b className="text-ember"> · {t('after deadline')}</b>}</span>
                              <span className="block opacity-80">{b.scope === 'internal' ? `${t('Internal work')} · ` : ''}{t(b.removal ? 'To be removed' : STATE_LABEL[b.state])}</span>
                              {conflictIds.has(b.id) && <span className={`${chip} bg-rose text-ember`}>{t('Conflict')}</span>}
                            </button>
                            );
                          })}
                          {!holiday && !isWeekend(date) && <button aria-label={t('Add work for {name} on {date}', { name: p.name, date: dm(date) })} onClick={() => setOpen({ kind: 'addWork', memberId: p.id, date })} className="mt-1 w-full rounded-md text-gray-400 hover:bg-sky hover:text-navy">＋</button>}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!people.length && <p className="p-4 text-sm text-gray-600">{t(board.people.length ? 'Nobody matches this filter.' : 'No active members. An Audio Hub admin adds them on the Access page.')}</p>}
        </div>
        {task && !hidePanel && (
          <aside className={`${card} !p-3 space-y-2 max-h-[55vh] xl:max-h-[75vh] overflow-y-auto`} aria-label={t('Experience')}>
            <div className="flex items-center gap-2">
              <h2 className="font-bold text-sm text-gray-900 mr-auto">{task.title} {task.label}</h2>
              <button className="text-xs font-semibold underline" onClick={() => setHidePanel(true)}>{t('Hide')}</button>
            </div>
            <button className={`${primaryBtn} w-full`} onClick={() => setOpen({ kind: 'suggest', taskId: task.id })}>{t('Suggest PIC')}</button>
            {history.error ? <Banner tone="error">{t(history.error)}</Banner>
              : !history.loaded ? <p role="status" className="text-xs text-gray-500">{t('Loading…')}</p>
              : <ExperiencePanel library={library} task={task} people={board.people} onPick={memberId => setOpen({ kind: 'allocate', taskId: task.id, memberId })} />}
          </aside>
        )}
      </div>

      {deliverables.some(i => !i.due) && (
        <p className="text-xs text-gray-600">{t('No Due Date')}: {shownDue.filter(i => !i.due).map(i => <button key={i.id} className="font-semibold underline mr-2" onClick={() => pickDue(i)}>{itemName(i)}</button>)}</p>
      )}
      {sel ? <Detail email={email} board={board} item={sel} all={deliverables} h={healthById.get(sel.id)!} run={run} busy={busy} today={today}
        inRange={view.includes(sel.due)} onShow={() => goTo(sel.due)} onClose={() => { setDueId(''); setSelected(''); }}
        onEdit={() => setOpen({ kind: 'deliverable', item: sel })} onCopy={() => setOpen({ kind: 'deliverable', item: sel, copy: true })}
        onAdd={() => setOpen({ kind: 'addWork', itemId: sel.id })}
        onAllocate={(taskId, memberId, date) => setOpen({ kind: 'allocate', taskId, memberId, date })} />
        : <p className="text-xs text-gray-500">{t('Select a deliverable to see who works on it. Drag a deadline to move it; drag work to move or reassign it.')}</p>}

      </>}

      {open?.kind === 'allocate' && <AllocateDialog key={`${open.taskId}${open.bookingId}${open.date}${open.memberId}`} library={library} board={board} {...open} defaultDate={week.monday} run={saveNow} busy={busy} error={error}
        onClose={() => { setOpen(null); setSelected(''); setError(''); }} />}
      {open?.kind === 'suggest' && <SuggestDialog key={open.taskId} board={board} taskId={open.taskId} latest={latest} conflictIds={conflictIds}
        library={history.loaded && !history.error && (library.titles.length || library.credits.length) ? library : null} libraryLoaded={history.loaded} importedAt={history.last?.at}
        onClose={() => setOpen(null)}
        onPreview={(c: Candidate) => setOpen({
          kind: 'allocate', taskId: open.taskId, memberId: c.person.id, date: c.slots[0].date, plan: c.slots, role: c.covered < c.need ? 'support' : 'primary',
        })} />}
      {open?.kind === 'task' && <TaskDialog board={board} task={board.tasks.find(x => x.id === open.taskId)} at={open.memberId && open.date ? { memberId: open.memberId, date: open.date } : undefined} titles={titles} library={library} run={open.date ? saveNow : run} busy={busy} error={error} onClose={() => { setOpen(null); setError(''); }} />}
      {open?.kind === 'person' && <PersonDialog board={board} memberId={open.memberId} monday={open.monday ?? week.monday} run={run} busy={busy} error={error} onClose={() => { setOpen(null); setError(''); }} />}
      {open?.kind === 'deadlines' && <DeadlineImport board={board} run={run} busy={busy} error={error} onClose={() => { setOpen(null); setError(''); }}
        onReview={() => { setOpen({ kind: 'review' }); setError(''); }} onSnapshot={() => { setOpen({ kind: 'snapshot' }); setError(''); }} />}
      {open?.kind === 'deliverable' && <DeliverableDialog board={board} all={deliverables} item={open.item} due={open.due} copy={open.copy} run={run} busy={busy} onClose={() => setOpen(null)} onSaved={setDueId} />}
      {open?.kind === 'addWork' && <AddWorkDialog board={board} all={deliverables} itemId={open.itemId} onClose={() => setOpen(null)}
        onPick={taskId => setOpen({ kind: 'allocate', taskId, memberId: open.memberId, date: open.date })} onNewTask={() => setOpen({ kind: 'task', memberId: open.memberId, date: open.date })} />}
      {open?.kind === 'sync' && <LaunchSync board={board} run={run} busy={busy} onClose={() => setOpen(null)} />}
      {open?.kind === 'logs' && <LogSummary board={board} logs={logs} onClose={() => setOpen(null)} />}
      {open?.kind === 'snapshot' && <SnapshotImport board={board} run={run} busy={busy} error={error} onClose={() => { setOpen(null); setError(''); }} />}
      {open?.kind === 'studio' && <StudioOffDialog board={board} run={run} busy={busy} error={error} onClose={() => { setOpen(null); setError(''); }} />}
      {open?.kind === 'review' && <ReviewDialog board={board} latest={latest} run={run} busy={busy} error={error} onClose={() => { setOpen(null); setError(''); }} />}
    </div>
  );
};

const TaskCard: React.FC<{
  board: Board; task: Task; selected: boolean; busy: boolean; run: Run;
  onSelect: () => void; onEdit: () => void; onSuggest: () => void; onDrag: (e: React.DragEvent) => void;
  picked: boolean; onPick?: () => void; email: string;
}> = ({ email, board, task, selected, busy, run, onSelect, onEdit, onSuggest, onDrag, picked, onPick }) => {
  const t = useT();
  const due = effectiveDue(task);
  const left = remaining(board, task);
  const warnings = taskWarnings(board, task);
  const creative = task.stage === 'mix' ? creativeOf(board, task) : undefined;
  const trailer = task.kind === 'trailer' && (task.stage === 'creative' || task.stage === 'mix');
  const change = (label: string, patch: Partial<Task>) => run(label, b => [putTask({ ...b.tasks.find(x => x.id === task.id)!, ...patch })]);
  return (
    <li className={`relative rounded-xl border p-2.5 text-xs ${selected ? 'ring-2 ring-brand' : ''} ${STAGE_COLOR[task.stage]}`}>
      <button draggable onDragStart={onDrag} onClick={onSelect} aria-pressed={selected} className="w-full text-left cursor-grab space-y-0.5">
        <span className={`block font-bold text-sm leading-snug ${onPick ? 'pr-7' : ''}`}>{task.title} {task.label}</span>
        <span className="flex flex-wrap justify-between gap-x-2">
          <span>{task.category || t(STAGE_LABEL[task.stage])} · {left === task.estimatedMinutes ? hours(left) : t('{left} of {total} left', { left: hours(left), total: hours(task.estimatedMinutes) })}</span>
          <span className="font-semibold whitespace-nowrap">{due ? t('Due {date}', { date: shortDay(due) }) : t('No due date')}</span>
        </span>
        {task.actualMinutes !== null && <span className="block">{t('Logged {hours}', { hours: hours(task.actualMinutes) })}</span>}
        {creative && (handoffReady(board, task)
          ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700 text-white font-semibold px-2 py-0.5"><Check className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />{t('Ready to mix')}</span>
          : <span className="flex items-center gap-1 opacity-80"><Hourglass className="w-3 h-3 flex-shrink-0" aria-hidden="true" />{t(trailer ? 'Waiting for Producer approval' : creative.completedAt ? 'Waiting for client approval' : 'Waiting for Creative')}</span>)}
        {warnings.map(w => <span key={w} className="block text-ember font-semibold">⚠ {t(w)}</span>)}
      </button>
      {/* After the card button so it sits on top of it; negative margin keeps the tap area large. */}
      {onPick && <label className="absolute top-1 right-1 p-1.5 cursor-pointer"><input type="checkbox" className="block w-4 h-4 accent-brand" checked={picked} onChange={onPick} aria-label={t('Select {name} for Auto Allocate', { name: `${task.title} ${task.label} ${t(STAGE_LABEL[task.stage])}` })} /></label>}
      {selected && <div className="grid grid-cols-[1fr_auto] gap-1.5 mt-2 pt-2 border-t border-current/20">
        {left > 0 && <button onClick={onSuggest} className={`${cardBtn} col-span-2 !bg-brand !border-brand !text-white`}>{t('Suggest PIC')}</button>}
        {!trailer && creative?.completedAt && !handoffReady(board, task) && <button disabled={busy} onClick={() => run('Client Approved', b => b.tasks.filter(x => x.deliverableId === task.deliverableId && x.stage === 'creative').map(x => putTask({ ...x, handoffVersion: x.version })))} className={`${cardBtn} col-span-2`}><Check className={btnIcon} aria-hidden="true" />{t('Client Approved')}</button>}
        {trailer ? <div className="col-span-2 text-gray-800"><TrailerPanel board={board} id={task.deliverableId} run={run} busy={busy} email={email} /></div>
          : <button disabled={busy} title={t('Use when the work is finished and all time is logged.')} onClick={() => change('Mark Done', { completedAt: todayInVietnam() })} className={cardBtn}><Check className={btnIcon} aria-hidden="true" />{t('Mark Done')}</button>}
        <button onClick={onEdit} title={t('Edit')} aria-label={t('Edit')} className={`${cardBtn} !px-2.5 col-start-2 justify-self-end`}><Pencil className={btnIcon} aria-hidden="true" /></button>
      </div>}
    </li>
  );
};
