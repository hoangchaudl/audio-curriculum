// Resource Planner: types, capacity and booking rules. Pure (no Firebase).
// Every change is a function (state -> writes); data.ts applies the writes
// under a board version check, so two tabs can't both use the same hours.
import type { OpsMember } from '../model';

export type Stage = 'creative' | 'mix' | 'revise' | 'internal';
export const STAGES: Stage[] = ['creative', 'mix', 'revise', 'internal'];
export const STAGE_LABEL: Record<Stage, string> = { creative: 'Creative', mix: 'Mix / Master', revise: 'Revise', internal: 'Internal' };

export type Kind = 'episode' | 'trailer' | 'pilot' | 'sfx' | 'other';
export const KINDS: Kind[] = ['episode', 'trailer', 'pilot', 'sfx', 'other'];
export const KIND_LABEL: Record<Kind, string> = { episode: 'Episode', trailer: 'Trailer', pilot: 'Pilot', sfx: 'SFX', other: 'Other' };

// draft -> approved (needs booking on the Tracker) -> entered (typed in by hand) -> verified (seen in a snapshot).
// Internal work goes draft -> confirmed, entirely in the Hub.
export type BookingState = 'draft' | 'approved' | 'entered' | 'verified' | 'confirmed';
export const STATE_LABEL: Record<BookingState, string> = {
  draft: 'Draft', approved: 'Needs Tracker booking', entered: 'Entered, not verified', verified: 'Verified', confirmed: 'Confirmed',
};

export interface Task {
  id: string;
  title: string;
  titleId: string;
  kind: Kind;
  label: string; // "T4B", "E68": kept exactly as written, never merged
  deliverableId: string; // shared by the Creative and Mix/Master tasks of one deliverable
  stage: Stage;
  scope: 'production' | 'internal';
  estimatedMinutes: number;
  actualMinutes: number | null;
  due: string; // YYYY-MM-DD, '' = unknown
  sheetDue: string; // what the deadline sheet says
  trackerDue: string; // a Tracker override seen in a snapshot wins over `due`
  finalDue?: string; // Mix/Master only: the "[F]" date of the same name, set again on every read (withFinalDue)
  dueReason: string;
  assetsReady: boolean;
  version: number; // Creative delivery version
  handoffVersion: number; // version whose handoff was confirmed; 0 = none
  genreTags: string[];
  sheet?: SheetInfo; // shown beside the task; none of it sets a deadline
  baselineMinutes?: number; // the estimate as first planned; absent on older tasks
  etcMinutes?: number | null; // a planner's current estimate to complete
  completedAt?: string; // YYYY-MM-DD a lead confirmed both the work and its time logs are complete
  category?: string; // "Dialogue", "SFX", "QC": one task per category when a stage is split between people
}

// plannerDeliverables/{deliverableId}: the milestone facts of a deliverable. Its effort lives in the
// tasks that share the id; a deliverable with tasks and no document is still shown, from the tasks.
export interface Deliverable {
  id: string; titleId: string; title: string; label: string;
  milestone: string; // the team's own wording: "C R1", "Int CR1", "F"
  due: string; dueTime: string; ownerId: string; priority: '' | 'high' | 'low';
  delivered: string; // YYYY-MM-DD, '' = not yet
  cancelled: boolean; // kept for history, hidden from the schedule
  paused?: boolean; // on hold: not overdue, not planned; bookings stay
  prerequisiteId: string; blocker: string; notes: string; link: string;
  block?: Block; // details of `blocker`
}
// What a blocker holds up ('' = the whole deliverable), who it waits on, and when that is expected.
export interface Block { taskId: string; source: string; at: string; by: string; eta: string; status: 'open' | 'chasing' }

// plannerTrailers/{deliverableId}: where a trailer is in its process. Each number is the Creative
// version that step happened for (0 = never), so a newer version cancels it without clearing it.
export interface TrailerFlow {
  id: string; version: number; sent: number; approved: number; mixDone: number;
  // Written by an earlier build only: kept so those records still read and save.
  assets?: { received: string; syncCut: string; voice: string; framelock: string };
  history: { action: string; version: number; by: string; at: string; note: string }[];
}

export interface SheetInfo { pod: string; voiceReady: string; externalCr1: string; final: string; batch: string }

export interface Booking {
  id: string;
  taskId: string;
  title: string;
  label: string;
  stage: Stage;
  scope: 'production' | 'internal';
  memberId: string; // operationsMembers id (email)
  date: string;
  minutes: number;
  role: 'primary' | 'support';
  source: 'hub' | 'tracker';
  state: BookingState;
  // Set when an already approved booking is being taken off; it stays until the removal is done.
  removal: '' | 'draft' | 'approved';
  locked: boolean;
  visible: boolean; // the assigned member may read it
  externalId: string;
  // Copied from the task and its deadline on every write, because members cannot read those (stampBookings).
  category?: string; due?: string; link?: string;
}

// plannerDays/{memberId}_{date}. No leave reasons, ever.
export interface Day {
  id: string;
  memberId: string;
  date: string;
  capacityMinutes: number | null; // null = the person's usual day
  ptoMinutes: number;
  meetingMinutes: number;
  wfh: boolean; // never reduces capacity
  office?: boolean; // only ever set by hand: no record does not mean office
  confirmed?: boolean; // false = written by an import that does not vouch for the whole day
  spock?: SpockDay; // the calendar's own contribution, kept apart from the hand-entered fields
  spockOff?: boolean; // a planner overruled the calendar for this day
}
// Morning and afternoon, as registered. keys are opaque event ids.
export interface SpockDay { ptoAm: boolean; ptoPm: boolean; wfhAm: boolean; wfhPm: boolean; offAm?: boolean; offPm?: boolean; keys: string[] } // off = studio holiday

export const calendarOf = (day?: Day) => (day && !day.spockOff ? day.spock : undefined);
// A day counts as known when a person confirmed it, or the calendar accounts for both halves.
export const isConfirmed = (day?: Day) => {
  if (!day) return false;
  const c = calendarOf(day);
  return day.confirmed !== false || (!!c && !!(c.ptoAm || c.wfhAm || c.offAm) && !!(c.ptoPm || c.wfhPm || c.offPm));
};

// plannerPeople/{memberId}: overrides of the defaults taken from the Hub title.
export interface PersonSettings { id: string; capacityMinutes?: number; eligibleStages?: Stage[]; excluded?: boolean }

export interface Person {
  id: string;
  name: string;
  title: string;
  capacityMinutes: number;
  primaryStage: Stage;
  eligibleStages: Stage[];
  genrePolicy: 'use' | 'skip';
  excluded?: boolean; // left out of capacity totals and forecasts; access is unaffected
}

export interface Board { tasks: Task[]; bookings: Booking[]; days: Day[]; people: Person[]; deliverables?: Deliverable[]; trailers?: TrailerFlow[] }

export const planningPeople = (members: OpsMember[], settings: PersonSettings[], bookings: Booking[] = []): Person[] =>
  members
    .filter(m => m.active && ((m.title !== 'story_producer' && m.title !== 'leadership') || bookings.some(b => b.memberId === m.id)))
    .map(m => {
      const s = settings.find(x => x.id === m.id);
      const engineer = m.title === 'audio_engineer';
      return {
        id: m.id, name: m.name || m.email, title: m.title ?? '',
        capacityMinutes: s?.capacityMinutes ?? 480,
        primaryStage: (engineer ? 'mix' : 'creative') as Stage,
        eligibleStages: s?.eligibleStages ?? (engineer ? [...STAGES] : STAGES.filter(x => x !== 'mix')),
        genrePolicy: (engineer ? 'skip' : 'use') as Person['genrePolicy'],
        ...(s?.excluded ? { excluded: true } : {}),
      };
    })
    .sort((a, b) => Number(a.primaryStage === 'mix') - Number(b.primaryStage === 'mix') || a.name.localeCompare(b.name, 'vi'));

// ----- text and dates -----
export const deaccent = (s: string) => s.replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const slug = (s: string) => deaccent(s).replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = Sunday
export const mondayOf = (iso: string) => addDays(iso, -((weekday(iso) + 6) % 7));
export const todayInVietnam = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
export const isWeekend = (iso: string) => weekday(iso) === 0 || weekday(iso) === 6;
export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && addDays(s, 0) === s;
export const hours = (minutes: number) => `${Math.round(minutes / 6) / 10 === minutes / 60 ? minutes / 60 : (minutes / 60).toFixed(2)}h`;

// ----- capacity -----
export const dayId = (memberId: string, date: string) => `${memberId}_${date}`;
const active = (b: Booking) => !b.removal;

export interface DayLoad {
  capacity: number; // after PTO and meetings
  booked: number;
  free: number; // never negative
  over: number;
  // Unknown: nobody has recorded availability, so the free time is only assumed.
  status: 'pto' | 'off' | 'unknown' | 'free' | 'booked';
  wfh: boolean;
  pto: number;
  holiday: boolean; // the studio is closed for at least part of the day
}

export const dayLoad = (board: Board, person: Person, date: string, ignore?: string): DayLoad => {
  const day = board.days.find(d => d.memberId === person.id && d.date === date);
  const base = day?.capacityMinutes ?? (isWeekend(date) ? 0 : person.capacityMinutes);
  const cal = calendarOf(day);
  // Hand-entered and calendar leave describe the same absence: the larger one counts, they are never added.
  const calendarPto = cal ? Math.round(base * (Number(cal.ptoAm) + Number(cal.ptoPm)) / 2) : 0;
  const pto = Math.max(day?.ptoMinutes ?? 0, calendarPto);
  // shortcut: meetings carry no time of day, so one inside a half day of leave is subtracted too; add times if that matters.
  const closed = cal ? Math.round(base * (Number(!!cal.offAm) + Number(!!cal.offPm)) / 2) : 0;
  const capacity = Math.max(0, base - closed - pto - (day?.meetingMinutes ?? 0));
  const booked = board.bookings.filter(b => b.memberId === person.id && b.date === date && active(b) && b.id !== ignore)
    .reduce((s, b) => s + b.minutes, 0);
  const status = pto > 0 && pto >= base ? 'pto' : booked > 0 ? 'booked' : base === closed ? 'off' : isConfirmed(day) ? 'free' : 'unknown';
  return { capacity, booked, free: Math.max(0, capacity - booked), over: Math.max(0, booked - capacity), holiday: closed > 0, status, wfh: !!(day?.wfh || cal?.wfhAm || cal?.wfhPm), pto };
};

// A studio-wide day off entered by hand, for holidays the team calendar does not carry:
// working hours 0 for everyone, so it needs no field or rule of its own.
// shortcut: reopening returns everyone to their usual hours; custom hours for that date are lost.
export const studioClosed = (board: Board, date: string) =>
  board.people.length > 0 && board.people.every(p => board.days.find(d => d.id === dayId(p.id, date))?.capacityMinutes === 0);
export const studioDays = (board: Board, date: string, closed: boolean): Day[] => board.people.map(p => {
  const id = dayId(p.id, date);
  // A new record vouches for nothing else about the day.
  const day = board.days.find(d => d.id === id) ?? { id, memberId: p.id, date, capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 0, wfh: false, confirmed: false };
  return { ...day, capacityMinutes: closed ? 0 : null };
});

// Closed for the whole studio, by hand or by the calendar: drawn as a holiday.
export const holidayOn = (board: Board, date: string) => studioClosed(board, date)
  || (!isWeekend(date) && board.people.length > 0 && board.people.every(p => { const l = dayLoad(board, p, date); return l.holiday && !l.capacity; }));
export const workdays = (from: string, to: string) => {
  const out: string[] = [];
  // shortcut: stops after 100 days, far past any holiday; a longer range is a typo.
  for (let d = from, i = 0; d <= to && i < 100; d = addDays(d, 1), i++) if (!isWeekend(d)) out.push(d);
  return out;
};

// Which half to print beside a badge: '', 'AM' or 'PM'. A full day or a hand-entered amount has none.
export const halfLabel = (day: Day | undefined, what: 'pto' | 'wfh') => {
  const c = calendarOf(day);
  if (!c) return '';
  const am = c[`${what}Am`], pm = c[`${what}Pm`];
  return am && !pm ? 'AM' : pm && !am ? 'PM' : '';
};

export const allocated = (board: Board, taskId: string, ignore?: string) =>
  board.bookings.filter(b => b.taskId === taskId && active(b) && b.id !== ignore).reduce((s, b) => s + b.minutes, 0);
export const remaining = (board: Board, task: Task) => Math.max(0, task.estimatedMinutes - allocated(board, task.id));
// A booking whose day has passed counts as worked, logged or not: members report on the Tracker, not here.
// shortcut: the larger of logs and past bookings, so a part-logged task trusts the bookings; match them by bookingId if that hides work.
export const doneMinutes = (board: Board, taskId: string, today: string, logged: number) =>
  Math.max(logged, board.bookings.filter(b => b.taskId === taskId && !b.removal && b.date < today).reduce((s, b) => s + b.minutes, 0));
// What a form changed since it was opened. Writing only this onto a fresh read keeps what others saved meanwhile.
export const edited = <T extends object>(opened: T, now: T) =>
  Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((opened as Record<string, unknown>)[k]))) as Partial<T>;
export const effectiveDue = (task: Task) => task.trackerDue || (task.dueReason ? task.due : task.finalDue || task.due);

export const dueSource = (task: Task) =>
  task.trackerDue ? 'Tracker override' : !effectiveDue(task) ? 'Unknown'
  : !task.dueReason && task.finalDue ? 'Launch Calendar [F]' : task.due === task.sheetDue ? 'Deadline sheet' : 'Set by hand';

// "E10" is ["10"]; "4-6" is ["4","5","6"]; "4&5" is ["4","5"]. Anything else ("T4B") is compared whole.
const episodes = (label: string): string[] => {
  if (!/^\s*E?\d+(\s*[-&,]\s*E?\d+)*\s*$/i.test(label)) return [slug(label)];
  return label.split(/[&,]/).flatMap(part => {
    const n = part.match(/\d+/g)!.map(Number), from = Math.min(...n), to = Math.max(...n);
    // A span this wide is a typo, not a batch: keep only the numbers written.
    return (to - from > 100 ? n : Array.from({ length: to - from + 1 }, (_, i) => from + i)).map(String);
  });
};

// The calendar shortens titles ("Teenage Mer" for "Teenage Mercenary", "Scale Hunter" for "Scale
// Hunters"): same number of words, at least two, each the start of the other (3 letters or more).
export const shortens = (a: string, b: string) => {
  const x = a.split('-'), y = b.split('-');
  return x.length > 1 && x.length === y.length
    && x.every((w, i) => w === y[i] || (Math.min(w.length, y[i].length) >= 3 && (w.startsWith(y[i]) || y[i].startsWith(w))));
};

// A Mix/Master task is due on the "[F]" delivery of the same title that covers its episode;
// where several do, the earliest. The full title wins over a shortened one, and a shortened one
// that fits two titles gives no date. Any stored finalDue is dropped first, so none goes stale.
export const withFinalDue = (tasks: Task[], deliverables: Deliverable[]): Task[] => {
  const finals = new Map<string, { title: string; due: string }[]>();
  for (const d of deliverables) {
    if (d.cancelled || !d.due || d.milestone?.trim().toUpperCase() !== 'F') continue;
    for (const e of episodes(d.label)) finals.set(e, [...(finals.get(e) ?? []), { title: slug(d.title), due: d.due }]);
  }
  const dueOf = (title: string, episode: string) => {
    const all = finals.get(episode) ?? [];
    let hits = all.filter(f => f.title === title);
    if (!hits.length) hits = all.filter(f => shortens(f.title, title));
    return new Set(hits.map(f => f.title)).size === 1 ? hits.map(f => f.due).sort()[0] : undefined;
  };
  return tasks.map(({ finalDue: _old, ...t }) => {
    const due = t.stage === 'mix' ? episodes(t.label).map(e => dueOf(slug(t.title), e)).filter(Boolean).sort()[0] : undefined;
    return due ? { ...t, finalDue: due } : t;
  });
};

export const creativeOf = (board: Board, task: Task) =>
  board.tasks.find(t => t.deliverableId === task.deliverableId && t.stage === 'creative');
export const mixOf = (board: Board, task: Task) =>
  board.tasks.find(t => t.deliverableId === task.deliverableId && t.stage === 'mix');
export const creativeTasks = (board: Board, deliverableId: string) => board.tasks.filter(t => t.deliverableId === deliverableId && t.stage === 'creative');
export const isTrailer = (board: Board, deliverableId: string) => board.tasks.some(t => t.deliverableId === deliverableId && t.stage !== 'internal' && t.kind === 'trailer');
export const trailerFlow = (board: Board, id: string): TrailerFlow => board.trailers?.find(f => f.id === id)
  ?? { id, version: Math.max(1, ...creativeTasks(board, id).map(c => c.version)), sent: 0, approved: 0, mixDone: 0, history: [] };
// A trailer is approved only by a Producer answer recorded for the version every Creative task is on.
const producerApproved = (board: Board, id: string) => {
  const flow = trailerFlow(board, id), creative = creativeTasks(board, id);
  return creative.length > 0 && flow.approved === flow.version && creative.every(c => c.version === flow.version);
};
export type TrailerStage = 'creative' | 'qc' | 'mix' | 'delivered';
export const trailerStage = (board: Board, id: string): TrailerStage => {
  const flow = trailerFlow(board, id);
  if (producerApproved(board, id)) return flow.mixDone === flow.version && board.deliverables?.find(d => d.id === id)?.delivered ? 'delivered' : 'mix';
  return flow.sent === flow.version ? 'qc' : 'creative';
};
// A missing tick means "not checked", so a trailer is never held by it; its problems are reported as a blocker.
export const assetsHold = (t: Task) => t.stage === 'creative' && t.kind !== 'trailer' && !t.assetsReady;
// Older trailers that only carry handoffVersion are not proof of a Producer review.
export const handoffReady = (board: Board, mix: Task) => (mix.kind === 'trailer' ? producerApproved(board, mix.deliverableId)
  : creativeTasks(board, mix.deliverableId).every(c => c.handoffVersion === c.version));
// '' = this trailer may be marked sent to the client.
export const deliveryBlock = (board: Board, id: string) => {
  if (!isTrailer(board, id)) return '';
  if (!producerApproved(board, id)) return 'The Producer has not approved this version.';
  return trailerFlow(board, id).mixDone === trailerFlow(board, id).version ? '' : 'The mix for this version is not done.';
};

// Warnings that need a person to look, per task. Nothing is ever moved automatically.
export const taskWarnings = (board: Board, task: Task): string[] => {
  const out: string[] = [];
  const mine = board.bookings.filter(b => b.taskId === task.id && active(b));
  const due = effectiveDue(task);
  if (!due && task.stage !== 'internal') out.push('No Due Date');
  if (due && mine.some(b => b.date > due)) out.push('Booked after the due date');
  if (task.trackerDue && task.sheetDue && task.trackerDue !== task.sheetDue) out.push('Tracker deadline differs from the sheet');
  if (mine.reduce((s, b) => s + b.minutes, 0) > task.estimatedMinutes) out.push('Booked more than the estimate');
  if (task.stage === 'mix' && mine.length) {
    const c = creativeOf(board, task);
    if (c) {
      const first = mine.map(b => b.date).sort()[0];
      const lastCreative = board.bookings.filter(b => b.taskId === c.id && active(b)).map(b => b.date).sort().pop();
      if (lastCreative && lastCreative >= first) out.push('Creative finishes on or after the first mix day');
      if (c.handoffVersion && c.handoffVersion !== c.version) out.push('Creative version changed after handoff');
    }
  }
  return out;
};

export type BacklogGroup = 'unallocated' | 'partial' | 'review';
export const backlogGroup = (board: Board, task: Task): BacklogGroup | null => {
  const done = allocated(board, task.id);
  if (done === 0) return 'unallocated';
  if (done < task.estimatedMinutes) return 'partial';
  return taskWarnings(board, task).length ? 'review' : null;
};

// Mix hours held on a date range, and mix hours still unbooked whose deadline falls before `to`.
export const mixDemand = (board: Board, from: string, to: string) => ({
  booked: board.bookings.filter(b => b.stage === 'mix' && active(b) && b.date >= from && b.date <= to).reduce((s, b) => s + b.minutes, 0),
  unbooked: board.tasks.filter(t => t.stage === 'mix' && !t.completedAt && (!effectiveDue(t) || effectiveDue(t) <= to)).reduce((s, t) => s + remaining(board, t), 0),
});

// ----- allocation -----
export interface Allocation { bookingId?: string; taskId: string; memberId: string; date: string; minutes: number; role: 'primary' | 'support' }

// The one place a booking issue is classed, for every way of booking:
// errors block; soft issues (exceptions to the schedule) need a written reason; notes only inform.
// Planning ahead with no due date, assets or availability yet is normal, so those are notes.
export const checkAllocation = (board: Board, a: Allocation) => {
  const errors: string[] = [], soft: string[] = [], notes: string[] = [];
  const task = board.tasks.find(t => t.id === a.taskId);
  const person = board.people.find(p => p.id === a.memberId);
  if (!task) errors.push('This task no longer exists.');
  if (!person) errors.push('This person is not active.');
  if (!isDate(a.date)) errors.push('Choose a date.');
  if (!Number.isInteger(a.minutes) || a.minutes <= 0 || a.minutes % 15) errors.push('Hours must be positive, in 15 minute steps.');
  if (!task || !person || errors.length) return { errors, soft, notes };
  const old = board.bookings.find(b => b.id === a.bookingId);
  if (old?.locked) errors.push('This booking is locked. Unlock it first.');
  if (!person.eligibleStages.includes(task.stage)) errors.push('This person is not set up for this stage.');
  const load = dayLoad(board, person, a.date, a.bookingId);
  if (load.status === 'pto') errors.push('This person is on PTO that day.');
  else if (load.booked + a.minutes > load.capacity) errors.push('Not enough free hours that day.');
  if (allocated(board, task.id, a.bookingId) + a.minutes > task.estimatedMinutes) errors.push('More than the task estimate.');

  const due = effectiveDue(task);
  if (!due) { if (task.stage !== 'internal') notes.push('The due date is unknown.'); }
  else if (a.date > due) soft.push('After the due date.');
  else if (a.date === due && task.scope === 'production') soft.push('No day left for review before the due date.');
  if (assetsHold(task)) notes.push('Assets are not ready yet.');
  if (task.kind === 'trailer' && task.stage === 'creative' && a.role === 'primary'
    && board.bookings.some(b => b.taskId === task.id && b.id !== a.bookingId && active(b) && b.role === 'primary' && b.memberId !== a.memberId))
    soft.push('This trailer already has another Audio Creative in charge.');

  if (load.status === 'unknown') notes.push('Availability for that day is not recorded.');
  if (task.stage === 'mix' && !handoffReady(board, task)) notes.push('Reserved: waiting for the Creative handoff.');
  if (task.stage !== 'mix' && person.primaryStage === 'mix') {
    const d = mixDemand(board, a.date, addDays(mondayOf(a.date), 6));
    if (d.unbooked) notes.push('Mix hours are still unbooked this week. Keep engineers free for them first.');
  }
  return { errors, soft, notes };
};

// ----- actual time -----
// plannerTimeLogs/{id}: one work session, written only by the person who did it.
export type LogType = 'production' | 'revision';
export interface TimeLog {
  id: string; bookingId: string; taskId: string; memberId: string;
  title: string; label: string; stage: Stage; // as booked when the time was logged
  workDate: string; minutes: number; type: LogType; reason: string; blocker: string;
}
// null = nothing logged, which is not the same as 0.
export const loggedMinutes = (logs: TimeLog[]) => (logs.length ? logs.reduce((s, l) => s + l.minutes, 0) : null);
export const withActuals = (tasks: Task[], logs: TimeLog[]): Task[] =>
  tasks.map(t => ({ ...t, actualMinutes: loggedMinutes(logs.filter(l => l.taskId === t.id)) }));

export type LogGroup = 'task' | 'member' | 'stage' | 'week';
export interface LogTotal { key: string; label: string; minutes: number; revision: number; estimate: number | null }
export const summariseLogs = (logs: TimeLog[], by: LogGroup, tasks: Task[], people: Person[]): LogTotal[] => {
  const out = new Map<string, LogTotal>();
  for (const l of logs) {
    const key = by === 'task' ? l.taskId : by === 'member' ? l.memberId : by === 'stage' ? l.stage : mondayOf(l.workDate);
    const label = by === 'task' ? `${l.title} ${l.label} · ${STAGE_LABEL[l.stage]}` : by === 'member' ? people.find(p => p.id === key)?.name ?? key : by === 'stage' ? STAGE_LABEL[l.stage] : key;
    const row = out.get(key) ?? { key, label, minutes: 0, revision: 0, estimate: by === 'task' ? tasks.find(t => t.id === key)?.estimatedMinutes ?? null : null };
    row.minutes += l.minutes;
    if (l.type === 'revision') row.revision += l.minutes;
    out.set(key, row);
  }
  return [...out.values()].sort((a, b) => (by === 'week' ? b.key.localeCompare(a.key) : a.label.localeCompare(b.label, 'vi')));
};

// ----- writes -----
export type Col = 'plannerTasks' | 'plannerBookings' | 'plannerDays' | 'plannerPeople' | 'plannerSnapshots' | 'plannerDeliverables' | 'plannerTrailers';
export interface Write { col: Col; id: string; data: object | null }
export class PlanError extends Error {}

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const put = (b: Booking): Write => ({ col: 'plannerBookings', id: b.id, data: { ...b, visible: b.state === 'verified' || b.state === 'confirmed' } });
const del = (id: string): Write => ({ col: 'plannerBookings', id, data: null });
export const putTask = (t: Task): Write => ({ col: 'plannerTasks', id: t.id, data: t });
const booking = (board: Board, id: string) => {
  const b = board.bookings.find(x => x.id === id);
  if (!b) throw new PlanError('This booking no longer exists.');
  return b;
};

// Create a booking, or change one. A booking others already rely on (approved or later)
// is not edited in place: it is marked for removal and a new draft takes its place.
export const allocate = (board: Board, a: Allocation, reason = ''): Write[] => {
  const { errors, soft } = checkAllocation(board, a);
  if (errors.length) throw new PlanError(errors[0]);
  if (soft.length && !reason.trim()) throw new PlanError('Write a reason for the exception.');
  const task = board.tasks.find(t => t.id === a.taskId)!;
  const old = a.bookingId ? booking(board, a.bookingId) : undefined;
  const next: Booking = {
    id: old && old.state === 'draft' ? old.id : newId(),
    taskId: task.id, title: task.title, label: task.label, stage: task.stage, scope: task.scope,
    memberId: a.memberId, date: a.date, minutes: a.minutes, role: a.role,
    source: 'hub', state: 'draft', removal: '', locked: false, visible: false, externalId: '',
  };
  return old && old.state !== 'draft' ? [put({ ...old, removal: 'draft' }), put(next)] : [put(next)];
};

// The days a booking repeated up to `to` lands on: the chosen day itself, then each later
// weekday the person has working time on (PTO, studio holidays and meetings can leave none).
export const bookingDays = (board: Board, person: Person, from: string, to: string) =>
  [from, ...workdays(addDays(from, 1), to).filter(d => dayLoad(board, person, d).capacity > 0)];

// Shares `total` minutes over days as evenly as their free time allows, in 15 minute steps,
// earlier days taking the remainder. null = it does not all fit; the total is never cut.
export const spread = (total: number, free: number[]): number[] | null => {
  const room = free.map(f => f - (f % 15));
  if (total % 15 || total > room.reduce((s, f) => s + f, 0)) return null;
  const out = room.map(() => 0);
  for (let left = total; left > 0; left -= 15) {
    let next = -1;
    out.forEach((m, i) => { if (m < room[i] && (next < 0 || m < out[next])) next = i; });
    out[next] += 15;
  }
  return out;
};

// Several new days of one task, each checked on top of the ones before, so they are saved together or not at all.
export const planned = (board: Board, a: Allocation, i: number): Board => ({
  ...board,
  bookings: [...board.bookings, { ...a, id: `planned-${i}`, stage: board.tasks.find(t => t.id === a.taskId)?.stage, removal: '' } as Booking],
});
export const checkDays = (board: Board, list: Allocation[]) => {
  const all = list.reduce((s, a, i) => {
    const c = checkAllocation(s.board, a);
    return { board: planned(s.board, a, i), errors: [...s.errors, ...c.errors], soft: [...s.soft, ...c.soft], notes: [...s.notes, ...c.notes] };
  }, { board, errors: [] as string[], soft: [] as string[], notes: [] as string[] });
  return { errors: [...new Set(all.errors)], soft: [...new Set(all.soft)], notes: [...new Set(all.notes)] };
};
export const allocateDays = (board: Board, list: Allocation[], reason = ''): Write[] =>
  list.flatMap((a, i) => allocate(list.slice(0, i).reduce(planned, board), a, reason));

export const unallocate = (board: Board, id: string): Write[] => {
  const b = booking(board, id);
  if (b.locked) throw new PlanError('This booking is locked. Unlock it first.');
  return [release(b)];
};
// A draft just goes; anything others rely on waits in Review changes. A lock stays on it, so keeping it restores it as it was.
export const release = (b: Booking): Write => (b.state === 'draft' ? del(b.id) : put({ ...b, removal: 'draft' }));

export const setLocked = (board: Board, id: string, locked: boolean): Write[] => [put({ ...booking(board, id), locked })];
export const keepBooking = (board: Board, id: string): Write[] => [put({ ...booking(board, id), removal: '' })];

// Everything waiting for Review changes: new drafts and pending removals.
export const pendingChanges = (board: Board) => board.bookings.filter(b => (b.state === 'draft' && !b.removal) || b.removal === 'draft');
export const trackerQueue = (board: Board) =>
  board.bookings.filter(b => b.scope === 'production' && (b.removal === 'approved' || (!b.removal && b.state === 'approved')));

// A second press, or a second tab, finds nothing left to do: never a second request, never a step back.
export const approve = (board: Board, ids: string[]): Write[] => pendingChanges(board).filter(b => ids.includes(b.id)).map(b => {
  if (b.removal === 'draft') return b.scope === 'internal' ? del(b.id) : put({ ...b, removal: 'approved' });
  return put({ ...b, state: b.scope === 'internal' ? 'confirmed' : 'approved' });
});

// Manual "I typed this into the Tracker". Not the same as verified.
export const markEntered = (board: Board, ids: string[]): Write[] => trackerQueue(board).filter(b => ids.includes(b.id))
  .map(b => (b.removal === 'approved' ? del(b.id) : put({ ...b, state: 'entered' })));

export const formatChanges = (board: Board, bookings: Booking[]) => bookings
  .map(b => ({ b, name: board.people.find(p => p.id === b.memberId)?.name ?? b.memberId, task: board.tasks.find(t => t.id === b.taskId) }))
  .sort((x, y) => x.name.localeCompare(y.name, 'vi') || x.b.date.localeCompare(y.b.date))
  .map(({ b, name, task }) => [b.removal ? 'REMOVE' : 'BOOK', name, b.date, b.title, b.label, STAGE_LABEL[b.stage], task?.category ?? '', hours(b.minutes), (task && effectiveDue(task)) || ''].join('\t'))
  .join('\n');

// ----- what a member sees about their booking -----
const apply = <T extends { id: string }>(list: T[], writes: Write[], col: Col) => {
  const out = new Map(list.map(x => [x.id, x]));
  for (const w of writes) if (w.col === col) { if (w.data) out.set(w.id, w.data as T); else out.delete(w.id); }
  return [...out.values()];
};
export const applyWrites = (board: Board, writes: Write[]): Board => ({
  ...board, bookings: apply(board.bookings, writes, 'plannerBookings'), tasks: apply(board.tasks, writes, 'plannerTasks'),
  deliverables: apply(board.deliverables ?? [], writes, 'plannerDeliverables'),
});

// Adds category, deadline and link to the writes, for every booking written or whose task facts change.
// Bookings made before these fields existed are filled in by the next write, a batch at a time.
export const stampBookings = (board: Board, writes: Write[]): Write[] => {
  if (!writes.length) return writes;
  const deliverables = apply(board.deliverables ?? [], writes, 'plannerDeliverables');
  const facts = (tasks: Task[], docs: Deliverable[]) => new Map(tasks.map(t => [t.id, {
    category: t.category ?? '', due: effectiveDue(t), link: docs.find(d => d.id === t.deliverableId)?.link ?? '',
  }]));
  const before = facts(board.tasks, board.deliverables ?? []);
  const after = facts(withFinalDue(apply(board.tasks, writes, 'plannerTasks'), deliverables), deliverables);
  const written = new Set(writes.filter(w => w.col === 'plannerBookings').map(w => w.id));
  const out = new Map(writes.map(w => [`${w.col}/${w.id}`, w]));
  for (const b of apply(board.bookings, writes, 'plannerBookings')) {
    const now = after.get(b.taskId), old = before.get(b.taskId);
    const changed = !!now && !!old && JSON.stringify(now) !== JSON.stringify(old);
    if (now && (written.has(b.id) || changed || (b.due === undefined && out.size < 400))) out.set(`plannerBookings/${b.id}`, { col: 'plannerBookings', id: b.id, data: { ...b, ...now } });
  }
  return [...out.values()];
};

// ----- tasks -----
export interface NewTask {
  title: string; titleId?: string; kind: Kind; label: string; stage: Stage; estimatedMinutes: number;
  due?: string; sheetDue?: string; dueReason?: string; scope?: Task['scope']; genreTags?: string[]; sheet?: SheetInfo;
  deliverableId?: string; category?: string;
}
export const deliverableIdOf = (titleId: string, kind: Kind, label: string) => [titleId, kind, slug(label) || 'all'].join('.');
export const taskIdOf = (titleId: string, kind: Kind, label: string, stage: Stage) => `${deliverableIdOf(titleId, kind, label)}.${stage}`;

export const makeTask = (n: NewTask): Task => {
  const titleId = n.titleId || slug(n.title);
  const deliverableId = n.deliverableId || deliverableIdOf(titleId, n.kind, n.label);
  const category = n.category?.trim() ?? '';
  return {
    id: [deliverableId, n.stage, ...(category ? [slug(category)] : [])].join('.'),
    title: n.title.trim(), titleId, kind: n.kind, label: n.label.trim(), deliverableId, ...(category ? { category } : {}),
    stage: n.stage, scope: n.scope ?? (n.stage === 'internal' ? 'internal' : 'production'),
    estimatedMinutes: n.estimatedMinutes, baselineMinutes: n.estimatedMinutes, actualMinutes: null,
    due: n.due ?? '', sheetDue: n.sheetDue ?? '', trackerDue: '', dueReason: n.dueReason ?? '',
    assetsReady: n.stage !== 'creative', version: 1, handoffVersion: 0, genreTags: n.genreTags ?? [], ...(n.sheet ? { sheet: n.sheet } : {}),
  };
};

// Never creates a second task for the same deliverable and stage.
export const addTasks = (board: Board, tasks: NewTask[], mixMinutes = 0): Write[] => {
  const ids = new Set(board.tasks.map(t => t.id));
  const out: Task[] = [];
  const add = (t: Task) => { if (!ids.has(t.id)) { ids.add(t.id); out.push(t); } };
  for (const n of tasks) {
    if (!slug(n.title)) throw new PlanError('Add a title.');
    if (!(n.estimatedMinutes > 0) || n.estimatedMinutes % 15) throw new PlanError('Hours must be positive, in 15 minute steps.');
    add(makeTask(n));
    if (mixMinutes > 0 && n.stage === 'creative') add(makeTask({ ...n, stage: 'mix', estimatedMinutes: mixMinutes, due: '', sheetDue: '', dueReason: '', sheet: undefined }));
  }
  if (!out.length) throw new PlanError('These tasks already exist.');
  return out.map(putTask);
};
