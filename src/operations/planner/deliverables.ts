// Deliverables and delivery health. Pure: no Firebase, no React.
// A deliverable is every task sharing a deliverableId, plus an optional plannerDeliverables
// document for the milestone facts. Scheduled hours never count as completed work.
import {
  Board, Booking, Deliverable, Kind, PlanError, Task, Write, addDays, allocated, checkAllocation, dayLoad, doneMinutes, edited, deliveryBlock, effectiveDue, isTrailer, isWeekend, newId, putTask, release, slug, withFinalDue,
} from './model.js';

export interface Item extends Deliverable { tasks: Task[]; stored: boolean }

export const listDeliverables = (board: Board): Item[] => {
  const docs = new Map((board.deliverables ?? []).map(d => [d.id, d]));
  const byId = new Map<string, Task[]>();
  for (const t of board.tasks) if (t.stage !== 'internal') byId.set(t.deliverableId, [...(byId.get(t.deliverableId) ?? []), t]);
  const ids = new Set([...docs.keys(), ...byId.keys()]);
  return [...ids].map(id => {
    const tasks = byId.get(id) ?? [], stored = docs.get(id);
    const first = tasks[0];
    // Without a document the deadline is the latest one among its tasks.
    const derived: Deliverable = {
      id, titleId: first?.titleId ?? '', title: first?.title ?? '', label: first?.label ?? '', milestone: '',
      due: tasks.map(effectiveDue).sort().pop() ?? '', dueTime: '', ownerId: '', priority: '',
      // Finished trailer tasks do not mean the client received it.
      delivered: tasks.length && tasks.every(t => t.completedAt && t.kind !== 'trailer') ? tasks.map(t => t.completedAt!).sort().pop()! : '',
      cancelled: false, prerequisiteId: '', blocker: '', notes: '', link: '',
    };
    const d = stored ?? derived;
    return { ...d, titleId: d.titleId || slug(d.title), tasks, stored: !!stored };
  }).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title, 'vi') || a.milestone.localeCompare(b.milestone));
};

export const itemName = (i: Pick<Deliverable, 'milestone' | 'title' | 'label'>) => `${i.milestone ? `[${i.milestone}] ` : ''}${i.title} ${i.label}`.trim();

// Minutes of work left on a task. Only an explicit completion, estimate-to-complete or time log reduces it.
export const needOf = (t: Task) => (t.completedAt ? 0 : t.etcMinutes ?? Math.max(0, t.estimatedMinutes - (t.actualMinutes ?? 0)));

const live = (board: Board, taskIds: Set<string>) => board.bookings.filter(b => taskIds.has(b.taskId) && !b.removal);

export interface Line { task: Task; memberId: string; scheduled: number; remaining: number; missing: number }
export type HealthKey = 'delivered' | 'paused' | 'overdue' | 'blocked' | 'risk' | 'allocate' | 'unestimated' | 'ontrack';
// tone = the app's status pill: tinted fill with dark text (see STATUS_BADGE).
export const HEALTH: Record<HealthKey, { label: string; tone: string }> = {
  ontrack: { label: 'On Track', tone: 'bg-go/20 text-leaf' },
  allocate: { label: 'Needs Allocation', tone: 'bg-amber-500/20 text-amber-800 dark:text-amber-200' },
  risk: { label: 'At Risk', tone: 'bg-warm/20 text-ember' },
  overdue: { label: 'Overdue', tone: 'bg-warm text-white' },
  blocked: { label: 'Blocked', tone: 'bg-purple-500/15 text-purple-700 dark:text-purple-300' },
  delivered: { label: 'Delivered', tone: 'bg-sky text-navy' },
  paused: { label: 'Paused', tone: 'bg-gray-200 text-gray-700' },
  unestimated: { label: 'Not Estimated', tone: 'bg-gray-100 text-gray-500' },
};
export interface Health { key: HealthKey; missing: number; reasons: [string, Record<string, string | number>?][]; lines: Line[] }

// The date a task's hours must be in by: its own deadline (a Mix may follow "[F]"), else the deliverable's.
export const dueOf = (item: Item, task: Task) => effectiveDue(task) || item.due;

// Hours that count toward delivery: from today up to the task's deadline.
export const linesOf = (board: Board, item: Item, today: string): Line[] => item.tasks.flatMap(task => {
  const mine = board.bookings.filter(b => b.taskId === task.id && !b.removal);
  const due = dueOf(item, task);
  const counted = mine.filter(b => b.date >= today && (!due || b.date <= due));
  // Coming bookings must cover what is not already done; past ones count as done unless a Lead has set the hours still needed.
  const open = task.completedAt || task.etcMinutes != null ? needOf(task) : Math.max(0, task.estimatedMinutes - doneMinutes(board, task.id, today, task.actualMinutes ?? 0));
  const missing = Math.max(0, open - counted.reduce((s, b) => s + b.minutes, 0));
  const members = [...new Set(mine.map(b => b.memberId))];
  if (!members.length) return [{ task, memberId: '', scheduled: 0, remaining: needOf(task), missing }];
  return members.map((memberId, i) => ({
    task, memberId, scheduled: mine.filter(b => b.memberId === memberId).reduce((s, b) => s + b.minutes, 0),
    remaining: i ? 0 : needOf(task), missing: i ? 0 : missing, // the task's shortfall is listed once
  }));
});

export const health = (board: Board, item: Item, today: string, all: Item[] = listDeliverables(board), seen: Set<string> = new Set()): Health => {
  const lines = linesOf(board, item, today);
  const missing = lines.reduce((s, l) => s + l.missing, 0);
  const done = (key: HealthKey, reasons: Health['reasons'] = []): Health => ({ key, missing, reasons, lines });
  if (item.delivered) return done('delivered');
  if (item.paused) return done('paused');
  if (item.due && item.due < today) return done('overdue');
  if (item.blocker) return done('blocked', [[item.blocker]]);
  const before = item.prerequisiteId && !seen.has(item.id) ? all.find(x => x.id === item.prerequisiteId) : undefined;
  if (before && !before.cancelled && !before.delivered) {
    const h = health(board, before, today, all, new Set([...seen, item.id]));
    if (h.key !== 'ontrack') return done('blocked', [['Waiting for {name}', { name: itemName(before) }]]);
  }
  if (!item.tasks.length) return done('unestimated');
  if (!item.due) return done('unestimated', [['No Due Date']]);
  const ids = new Set(item.tasks.map(t => t.id)), mine = live(board, ids);
  const reasons: Health['reasons'] = [];
  const dues = new Map(item.tasks.map(t => [t.id, dueOf(item, t)]));
  if (missing && mine.some(b => b.date > dues.get(b.taskId)!)) reasons.push(['Hours are booked after the deadline']);
  const creative = mine.filter(b => b.stage === 'creative').map(b => b.date).sort().pop();
  const mix = mine.filter(b => b.stage === 'mix').map(b => b.date).sort()[0];
  if (creative && mix && creative > mix) reasons.push(['Mix is scheduled before the Creative work ends']);
  if (before && !before.delivered) {
    const ends = live(board, new Set(before.tasks.map(t => t.id))).map(b => b.date).sort().pop();
    const starts = mine.map(b => b.date).sort()[0];
    if (ends && starts && ends > starts) reasons.push(['Scheduled before its prerequisite finishes']);
  }
  const over = board.people.filter(p => mine.some(b => b.memberId === p.id && b.date >= today && b.date <= dues.get(b.taskId)! && dayLoad(board, p, b.date).over > 0));
  if (over.length) reasons.push(['Over capacity: {names}', { names: over.map(p => p.name).join(', ') }]);
  if (missing && (lines.some(l => l.missing && dueOf(item, l.task) < today) || !suggest(board, item, today))) reasons.push(['No free hours left before the deadline']);
  if (reasons.length) return done('risk', reasons);
  return done(missing ? 'allocate' : 'ontrack');
};

export interface Suggestion { taskId: string; memberId: string; date: string; minutes: number; role: 'primary' | 'support' }
// The first day before the deadline where someone can take some of the missing hours: whoever
// already works on the task first, then anyone set up for the stage. Unconfirmed days come last.
export const suggest = (board: Board, item: Item, today: string): Suggestion | null => {
  if (item.paused || !item.due || item.due < today) return null;
  const line = linesOf(board, item, today).find(l => l.missing > 0 && dueOf(item, l.task) >= today);
  if (!line) return null;
  const { task } = line, due = dueOf(item, task);
  const already = new Set(board.bookings.filter(b => b.taskId === task.id && !b.removal).map(b => b.memberId));
  const people = board.people.filter(p => !p.excluded && p.eligibleStages.includes(task.stage))
    .sort((a, b) => Number(already.has(b.id)) - Number(already.has(a.id)) || Number(a.primaryStage !== task.stage) - Number(b.primaryStage !== task.stage));
  const room = task.estimatedMinutes - allocated(board, task.id);
  let fallback: Suggestion | null = null;
  for (const p of people) for (let date = today; date <= due; date = addDays(date, 1)) {
    if (isWeekend(date)) continue;
    const load = dayLoad(board, p, date);
    const minutes = Math.floor(Math.min(line.missing, load.free, room) / 15) * 15;
    if (minutes <= 0) continue;
    const s: Suggestion = { taskId: task.id, memberId: p.id, date, minutes, role: already.size && !already.has(p.id) ? 'support' : 'primary' };
    if (checkAllocation(board, s).errors.length) continue;
    if (load.status !== 'unknown') return s;
    fallback ??= s;
  }
  return fallback;
};

// ----- writes -----
const doc = (i: Item): Deliverable => {
  const { tasks: _tasks, stored: _stored, ...d } = i;
  return d;
};
export const createsCycle = (all: Deliverable[], id: string, prerequisiteId: string) => {
  const seen = new Set<string>();
  for (let next = prerequisiteId; next; next = all.find(d => d.id === next)?.prerequisiteId ?? '') {
    if (next === id || seen.has(next)) return true;
    seen.add(next);
  }
  return false;
};

export interface Effort { category: string; stage: Task['stage']; minutes: number }
export const newDeliverableId = (title: string, label: string, milestone: string) =>
  [slug(title), slug(label) || 'all', slug(milestone) || newId()].join('.');

// Save the milestone, add the new effort lines as tasks, and carry a changed deadline onto its
// tasks so capacity, forecast and Auto Allocate read the same date. Bookings are never moved.
// `kind` is what a person chose; without it existing tasks keep theirs.
export const saveDeliverable = (board: Board, d: Deliverable, add: Effort[] = [], kind?: Kind): Write[] => {
  if (!slug(d.title)) throw new PlanError('Add a title.');
  if (d.link && !d.link.startsWith('https://')) throw new PlanError('The link must start with https://');
  const all = listDeliverables(board);
  if (d.prerequisiteId && createsCycle(all, d.id, d.prerequisiteId)) throw new PlanError('That prerequisite would create a loop.');
  const old = all.find(x => x.id === d.id);
  const tasks = old?.tasks ?? [];
  const writes: Write[] = [{ col: 'plannerDeliverables', id: d.id, data: { ...d, titleId: d.titleId || slug(d.title) } }];
  const nextKind = kind ?? tasks[0]?.kind ?? 'episode';
  const blocked = d.delivered && d.delivered !== old?.delivered ? deliveryBlock(board, d.id) : '';
  if (blocked) throw new PlanError(blocked);
  // A changed deadline moves only the tasks it is the deadline of: a Creative review date (CR1) never
  // moves the Mix, an "[F]" date keeps deciding the Mix, and a Tracker override is never rewritten.
  const moved = d.due !== (old?.due ?? '');
  const milestone = d.milestone.trim().toUpperCase();
  const hasFinal = new Set(withFinalDue(tasks, board.deliverables ?? []).filter(t => t.finalDue).map(t => t.id));
  const follows = (t: Task) => t.stage !== 'mix' || milestone === 'F' || (!/CR\d/.test(milestone.replace(/\s/g, '')) && !hasFinal.has(t.id));
  for (const t of tasks) {
    const due = moved && follows(t) ? { due: d.due, dueReason: milestone === 'F' && t.stage === 'mix' ? '' : 'Deliverable deadline changed' } : null;
    if (due || (kind && t.kind !== kind)) writes.push(putTask({ ...t, ...due, kind: nextKind }));
  }
  const ids = new Set(board.tasks.map(t => t.id));
  for (const e of add) {
    if (!(e.minutes > 0) || e.minutes % 15) throw new PlanError('Hours must be positive, in 15 minute steps.');
    const category = e.category.trim();
    const id = [d.id, e.stage, ...(category ? [slug(category)] : [])].join('.');
    const titleId = d.titleId || slug(d.title);
    if (ids.has(id)) throw new PlanError('These tasks already exist.');
    // The deadline sheet or an earlier milestone may already hold this trailer's work.
    if (nextKind === 'trailer' && slug(d.label) && board.tasks.some(t => t.kind === 'trailer' && t.deliverableId !== d.id && t.stage === e.stage && t.titleId === titleId && slug(t.label) === slug(d.label)))
      throw new PlanError('This trailer already has a task for this stage.');
    ids.add(id);
    writes.push(putTask({
      id, title: d.title, titleId, kind: nextKind, label: d.label, deliverableId: d.id, stage: e.stage,
      scope: 'production', estimatedMinutes: e.minutes, baselineMinutes: e.minutes, actualMinutes: null, due: d.due, sheetDue: '', trackerDue: '', dueReason: '',
      assetsReady: nextKind !== 'trailer' || e.stage !== 'creative', version: 1, handoffVersion: 0, genreTags: tasks[0]?.genreTags ?? [], ...(category ? { category } : {}),
    }));
  }
  return writes;
};

// Delivered and cancelled work leaves the backlog. Hours not needed any more are released, locked ones too:
// from today when cancelled, from tomorrow when delivered (today's may be what delivered it). The past stays.
export const closeDeliverable = (board: Board, item: Item, patch: Partial<Deliverable>, today: string): Write[] => {
  const next = { ...doc(item), ...patch };
  const closed = !!next.delivered || next.cancelled;
  if (closed && next.paused) next.paused = false;
  const blocked = next.delivered && !item.delivered ? deliveryBlock(board, item.id) : '';
  if (blocked) throw new PlanError(blocked);
  // A trailer's tasks are completed by its process steps, so sending or reopening leaves them alone.
  const keepTasks = isTrailer(board, item.id) && next.cancelled === item.cancelled;
  const from = next.cancelled && !item.cancelled ? today : next.delivered && !item.delivered ? addDays(today, 1) : '';
  const ids = new Set(item.tasks.map(t => t.id));
  return [
    ...(from ? live(board, ids).filter(b => b.date >= from).map(release) : []),
    { col: 'plannerDeliverables', id: item.id, data: next },
    ...(keepTasks ? [] : board.tasks).filter(t => t.deliverableId === item.id && t.stage !== 'internal' && !!t.completedAt !== closed)
      .map(t => putTask({ ...t, completedAt: closed ? today : '' })),
  ];
};
export const toDoc = doc;
// The deliverable as stored now, with only what this person changed in their dialog.
export const latest = (board: Board, opened: Deliverable, mine: Deliverable): Deliverable => {
  const now = listDeliverables(board).find(i => i.id === opened.id);
  if (!now || now.cancelled) throw new PlanError('This deliverable was cancelled or removed.');
  return { ...doc(now), ...edited(opened, mine) };
};

// Bookings worth highlighting for a deliverable: its own, and its prerequisite's.
export const relatedBookings = (board: Board, item: Item, all: Item[]): { own: Booking[]; before: Booking[] } => ({
  own: live(board, new Set(item.tasks.map(t => t.id))),
  before: live(board, new Set((all.find(x => x.id === item.prerequisiteId)?.tasks ?? []).map(t => t.id))),
});
