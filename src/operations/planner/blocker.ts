// Stuck work and how to replan around it. Pure. Nothing moves until a Lead picks an option, and the
// option is worked out again on the fresh board before it is written.
import { Item, itemName, linesOf, listDeliverables, closeDeliverable } from './deliverables.js';
import {
  Block, Board, Booking, PlanError, Task, Write, addDays, allocate, applyWrites, checkAllocation, dayLoad, effectiveDue,
  handoffReady, isWeekend, remaining, trailerFlow, assetsOf, isTrailer, unallocate,
} from './model.js';

const find = (board: Board, id: string): Item => {
  const item = listDeliverables(board).find(x => x.id === id);
  if (!item || item.cancelled) throw new PlanError('This deliverable was cancelled or removed.');
  return item;
};

// What holds this deliverable up: the reported blocker, and any trailer file reported broken.
export const stuck = (board: Board, item: Item): { what: string[]; block?: Block; tasks: Task[] } => {
  const files = isTrailer(board, item.id) ? assetsOf(trailerFlow(board, item.id)) : null;
  const broken = files ? [files.syncCut, files.voice].filter(Boolean) : [];
  const what = [item.blocker, ...broken].filter(Boolean);
  const block = item.blocker ? item.block : undefined;
  const open = item.tasks.filter(t => !t.completedAt);
  const tasks = !what.length ? [] : block?.taskId ? open.filter(t => t.id === block.taskId)
    : item.blocker ? open : open.filter(t => t.stage === 'creative');
  return { what, block, tasks };
};

// Booked work that cannot go ahead: from today, up to the day the missing thing is expected.
// The expected day counts too, because a day plan cannot say what arrives first.
export const affected = (board: Board, item: Item, today: string): Booking[] => {
  const { tasks, block } = stuck(board, item);
  const ids = new Set(tasks.map(t => t.id));
  return board.bookings.filter(b => ids.has(b.taskId) && !b.removal && b.date >= today && (!block?.eta || b.date <= block.eta))
    .sort((a, b) => a.date.localeCompare(b.date) || a.memberId.localeCompare(b.memberId));
};
export const nearestDue = (board: Board, item: Item) => stuck(board, item).tasks.map(effectiveDue).filter(Boolean).sort()[0] ?? item.due;

export const reportBlocker = (board: Board, id: string, what: string, block: Block): Write[] => {
  const { tasks: _t, stored: _s, ...doc } = find(board, id);
  if (!what.trim()) throw new PlanError('Say what the work is waiting for.');
  return [{ col: 'plannerDeliverables', id, data: { ...doc, blocker: what.trim().slice(0, 300), block: { ...block, source: block.source.trim().slice(0, 100) } } }];
};
// `seen`: the blocker the person was looking at. A newer one is not cleared by an old screen.
export const clearBlocker = (board: Board, id: string, seen: string): Write[] => {
  const { tasks: _t, stored: _s, block: _b, ...doc } = find(board, id);
  if (doc.blocker !== seen) throw new PlanError('The blocker changed. Look again before clearing it.');
  return [{ col: 'plannerDeliverables', id, data: { ...doc, blocker: '' } }];
};

// Cancelling frees the hours from today on, through the usual removal steps. Past work and locked bookings stay.
export const cancelDeliverable = (board: Board, id: string, today: string): Write[] => {
  const item = find(board, id);
  const ids = new Set(item.tasks.map(t => t.id));
  return [
    ...closeDeliverable(board, item, { cancelled: true }, today),
    ...board.bookings.filter(b => ids.has(b.taskId) && !b.removal && !b.locked && b.date >= today).flatMap(b => unallocate(board, b.id)),
  ];
};

export type OptionKind = 'swap' | 'reassign' | 'internal' | 'move';
export interface Change { bookingId?: string; taskId: string; memberId: string; date: string; minutes: number; role: Booking['role'] }
// `moved`: where the stuck booking goes (null = back to backlog). `fill`: what takes its place.
export interface Option { key: string; kind: OptionKind; bookingId: string; moved: Change | null; fill: Change | null; writes: Write[] }

const fits = (board: Board, c: Change) => !checkAllocation(board, c).errors.length;
// First working day in (after, due) where the whole block fits.
const laterDay = (board: Board, b: Booking, memberId: string, after: string, due: string, role: Booking['role']): Change | null => {
  const person = board.people.find(p => p.id === memberId)!;
  for (let date = addDays(after, 1), i = 0; (!due || date < due) && i < 30; date = addDays(date, 1), i++) {
    const c = { bookingId: b.id, taskId: b.taskId, memberId, date, minutes: b.minutes, role };
    if (!isWeekend(date) && dayLoad(board, person, date).capacity && fits(board, c)) return c;
  }
  return null;
};

export const options = (board: Board, id: string, bookingId: string, today: string): Option[] => {
  const item = find(board, id), why = stuck(board, item);
  const b = affected(board, item, today).find(x => x.id === bookingId);
  if (!b || b.locked) return [];
  const task = why.tasks.find(t => t.id === b.taskId)!, due = effectiveDue(task), eta = why.block?.eta ?? '';
  const reason = why.what.join('; ');
  const same = eta ? laterDay(board, b, b.memberId, eta, due, b.role) : null;
  const make = (kind: OptionKind, moved: Change | null, fill: Change | null): Option | null => {
    try {
      // The stuck work leaves the slot first, so the fill is checked against the freed hours.
      const first = moved ? allocate(board, moved, reason) : unallocate(board, b.id);
      const freed = applyWrites(board, first);
      const writes = [...first, ...(fill ? allocate(freed, fill, reason) : [])];
      return { key: JSON.stringify([kind, b.id, b.date, b.minutes, moved, fill]), kind, bookingId: b.id, moved, fill, writes };
    } catch (e) { if (e instanceof PlanError) return null; throw e; }
  };

  const freed = applyWrites(board, unallocate(board, b.id));
  const person = board.people.find(p => p.id === b.memberId);
  if (!person) return [];
  // Not the stuck episode itself (its QC or mix waits on the same thing), nor anything queued behind stuck work.
  const all = listDeliverables(board), held = new Set(all.filter(x => stuck(board, x).what.length).map(x => x.id));
  const blocked = new Set(all.filter(x => x.cancelled || x.delivered || held.has(x.id) || held.has(x.prerequisiteId)
    || (x.titleId === item.titleId && x.label === item.label)).map(x => x.id));
  // Work that can really be done that day: assets in, and for a mix the Producer's approval.
  const ready = (t: Task) => !t.completedAt && !blocked.has(t.deliverableId) && person.eligibleStages.includes(t.stage)
    && (t.stage !== 'creative' || t.assetsReady) && (t.stage !== 'mix' || handoffReady(board, t));
  // Never a second person in charge: only your own tasks, or ones nobody holds yet.
  const open = (t: Task) => {
    const held = board.bookings.filter(x => x.taskId === t.id && !x.removal);
    return !held.length || held.some(x => x.memberId === person.id);
  };
  const fill = (t: Task): Change | null => {
    const next = freed.bookings.filter(x => x.taskId === t.id && x.memberId === person.id && !x.removal && !x.locked && x.date > b.date)
      .sort((x, y) => x.date.localeCompare(y.date))[0];
    const minutes = Math.min(b.minutes, next?.minutes ?? remaining(freed, t));
    if (minutes <= 0) return null;
    // Pulling part of a booking forward would lose the rest, so only a whole one moves.
    if (next && next.minutes > b.minutes) return null;
    const c = { bookingId: next?.id, taskId: t.id, memberId: person.id, date: b.date, minutes, role: next?.role ?? 'primary' as const };
    return effectiveDue(t) && b.date > effectiveDue(t) ? null : fits(freed, c) ? c : null;
  };
  const byDue = (x: Task, y: Task) => (effectiveDue(x) || '9999').localeCompare(effectiveDue(y) || '9999');
  const fills = (internal: boolean) => board.tasks.filter(t => (t.scope === 'internal') === internal && t.id !== b.taskId && ready(t) && open(t))
    .sort(byDue).map(fill).filter((c): c is Change => !!c).slice(0, 2);

  const others = eta ? board.people.filter(p => p.id !== b.memberId && !p.excluded && p.eligibleStages.includes(task.stage))
    .map(p => laterDay(board, b, p.id, eta, due, b.role)).filter((c): c is Change => !!c).slice(0, 2) : [];
  return [
    ...fills(false).map(c => make('swap', same, c)),
    ...others.map(c => make('reassign', c, null)),
    ...fills(true).map(c => make('internal', same, c)),
    same && make('move', same, null),
  ].filter((o): o is Option => !!o);
};

export const applyOption = (board: Board, id: string, bookingId: string, key: string, today: string): Write[] => {
  const chosen = options(board, id, bookingId, today).find(o => o.key === key);
  if (!chosen) throw new PlanError('The board changed. Look at the options again.');
  return chosen.writes;
};

// Before and after for one deliverable: hours booked in time, hours still missing, last booked day.
export const outlook = (board: Board, id: string, today: string) => {
  const item = find(board, id), lines = linesOf(board, item, today);
  const ids = new Set(item.tasks.map(t => t.id));
  const dates = board.bookings.filter(b => ids.has(b.taskId) && !b.removal && b.date >= today).map(b => b.date).sort();
  return {
    name: itemName(item), due: item.due,
    booked: board.bookings.filter(b => ids.has(b.taskId) && !b.removal && b.date >= today && (!item.due || b.date <= item.due)).reduce((s, b) => s + b.minutes, 0),
    missing: lines.reduce((s, l) => s + l.missing, 0), last: dates[dates.length - 1] ?? '',
  };
};
