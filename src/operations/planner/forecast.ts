// Capacity forecast and What-if. Pure and deterministic: no Firebase, no clock,
// no random. Everything is whole minutes. Nothing here saves.
import { doneMinutes,
  Board, Person, Stage, Task, TimeLog, addDays, allocated, dayId, dayLoad, effectiveDue, handoffReady, isConfirmed, isWeekend, makeTask, mondayOf,
} from './model';

const ceil15 = (m: number) => Math.ceil(m / 15) * 15;
const floor15 = (m: number) => m - (m % 15);
const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);
// On a Revise task the revision sessions are the work itself; elsewhere they are extra.
const worked = (task: Task, l: TimeLog) => l.taskId === task.id && (l.type === 'production' || task.stage === 'revise');
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ----- calibration: completed work only, as known on `asOf` -----
export const MIN_SAMPLES = 5;
export interface Sample { taskId: string; stage: Stage; kind: string; completedAt: string; estimate: number; actual: number; legacy: boolean }
export const calibration = (tasks: Task[], logs: TimeLog[], asOf: string, lookbackDays = 90) => {
  const since = addDays(asOf, -lookbackDays);
  const samples: Sample[] = [];
  let noLogs = 0;
  for (const t of tasks) {
    if (!t.completedAt || t.completedAt > asOf || t.completedAt < since) continue;
    const estimate = t.baselineMinutes ?? t.estimatedMinutes;
    const actual = sum(logs.filter(l => worked(t, l) && l.workDate <= asOf), l => l.minutes);
    if (!actual || !(estimate > 0)) { noLogs++; continue; }
    samples.push({ taskId: t.id, stage: t.stage, kind: t.kind, completedAt: t.completedAt, estimate, actual, legacy: t.baselineMinutes === undefined });
  }
  const ratioFor = (stage: Stage, kind: string) => {
    for (const [basis, set] of [['stage and kind', samples.filter(s => s.stage === stage && s.kind === kind)], ['stage', samples.filter(s => s.stage === stage)]] as const) {
      if (set.length >= MIN_SAMPLES) return { ratio: median(set.map(s => s.actual / s.estimate)), count: set.length, basis };
    }
    return { ratio: 1, count: samples.filter(s => s.stage === stage).length, basis: 'raw estimate' as const };
  };
  return { samples, noLogs, lookbackDays, ratioFor };
};

export interface Options { weeks: number; reservePercent: number; calibrate: boolean }
export type Bucket = 'overdue' | 'window' | 'later' | 'undated' | 'estimate';
export interface Demand {
  task: Task; bucket: Bucket; due: string; logged: number; basis: string; ratio: number;
  remaining: number; reserved: number; extra: number; placed: number; flags: string[];
}
export type Verdict = 'shortage' | 'not-found' | 'unknown' | 'readiness';
export interface Risk { date: string; demand: Demand; missing: number; verdict: Verdict; fitsBy: string; support: string[]; internalMinutes: number }
export interface Week {
  monday: string; confirmed: number; provisional: number; booked: number; bookedConfirmed: number; draft: number;
  demand: number; headroom: number; over: number; utilisation: number | null; unknownDays: number;
}
export interface DayRow { date: string; capacity: number; booked: number; free: number; over: number; unknown: number; overPeople: string[] }
export interface Forecast {
  from: string; to: string; weeks: Week[]; days: DayRow[]; demand: Demand[]; risks: Risk[];
  totals: { capacity: number; provisional: number; booked: number; extra: number; headroom: number; over: number; short: number };
  stages: { stage: 'Mix / Master' | 'All stages'; demand: number; free: number }[];
  shortages: { pool: 'Mix / Master' | 'All stages'; date: string; minutes: number }[];
  calibration: ReturnType<typeof calibration>;
}

export const demandFor = (board: Board, logs: TimeLog[], today: string, to: string, cal: ReturnType<typeof calibration>, calibrate: boolean): Demand[] =>
  board.tasks.filter(t => !t.completedAt).map(task => {
    const due = effectiveDue(task);
    const logged = sum(logs.filter(l => worked(task, l)), l => l.minutes);
    const c = calibrate ? cal.ratioFor(task.stage, task.kind) : { ratio: 1, basis: 'raw estimate', count: 0 };
    const flags: string[] = [];
    let remaining = 0, unestimated = false, basis: string = c.basis;
    if (task.etcMinutes != null) { remaining = task.etcMinutes; basis = 'planner estimate to complete'; }
    else if (!(task.estimatedMinutes > 0)) unestimated = true;
    else {
      const done = doneMinutes(board, task.id, today, logged);
      remaining = Math.max(0, ceil15(task.estimatedMinutes * c.ratio) - done);
      // At or past the forecast but not marked complete: ask, don't assume finished.
      if (!remaining && logged) { unestimated = true; flags.push('Logged time reached the estimate: update the estimate or mark complete'); }
    }
    const live = board.bookings.filter(b => b.taskId === task.id && !b.removal);
    const future = live.filter(b => b.date >= today);
    const reserved = sum(future.filter(b => !due || due < today || b.date <= due), b => b.minutes);
    if (due && due >= today && future.some(b => b.date > due)) flags.push('Booked after the due date');
    if (task.etcMinutes == null && doneMinutes(board, task.id, today, logged) > logged) flags.push('Past bookings without logged time are counted as done');
    const bucket: Bucket = unestimated ? 'estimate' : !due ? 'undated' : due < today ? 'overdue' : due <= to ? 'window' : 'later';
    return { task, bucket, due, logged, basis, ratio: c.ratio, remaining, reserved, extra: Math.max(0, remaining - reserved), placed: 0, flags };
  });

export const forecast = (board: Board, logs: TimeLog[], today: string, options: Options): Forecast => {
  // On a weekend the first week ahead is the coming one, not the one just finished.
  const first = mondayOf(isWeekend(today) ? addDays(today, 2) : today);
  const to = addDays(first, options.weeks * 7 - 1);
  const cal = calibration(board.tasks, logs, today);
  const demand = demandFor(board, logs, today, to, cal, options.calibrate);
  const people = board.people.filter(p => !p.excluded);
  const dates: string[] = [];
  for (let d = today; d <= to; d = addDays(d, 1)) dates.push(d);

  const cells = people.map(p => dates.map(date => {
    const load = dayLoad(board, p, date);
    const mine = board.bookings.filter(b => b.memberId === p.id && b.date === date && !b.removal);
    const revising = sum(mine.filter(b => b.stage === 'revise'), b => b.minutes);
    const reserve = Math.max(0, ceil15((load.capacity * options.reservePercent) / 100) - revising);
    const confirmed = isConfirmed(board.days.find(d => d.id === dayId(p.id, date)));
    return {
      load, confirmed, draft: sum(mine.filter(b => b.state === 'draft'), b => b.minutes),
      free: floor15(Math.max(0, load.free - reserve)),
    };
  }));
  const left = cells.map(row => row.map(c => c.free));

  // Index of the last day on or before `date`.
  const upTo = (date: string) => { let i = dates.length - 1; while (i >= 0 && dates[i] > date) i--; return i; };
  const open = demand.filter(d => (d.bucket === 'overdue' || d.bucket === 'window'))
    .sort((a, b) => a.due.localeCompare(b.due) || a.task.id.localeCompare(b.task.id));
  // Last day each task occupies, so Mix/Master starts only after its Creative is done.
  const lastDay = new Map<string, number>(), firstDay = new Map<string, number>();
  const usedUnknown = new Set<string>();
  for (const d of demand) {
    const at = board.bookings.filter(b => b.taskId === d.task.id && !b.removal && b.date >= today).map(b => b.date).sort().pop();
    if (at) lastDay.set(d.task.id, upTo(at));
  }
  const creativeFor = (mix: Demand) => demand.find(x => x.task.deliverableId === mix.task.deliverableId && x.task.stage === 'creative');
  const place = (d: Demand, allowed: (p: Person) => boolean, from: number, until: number) => {
    for (let i = from; i <= until && d.placed < d.extra; i++) {
      people.forEach((p, m) => {
        const take = Math.min(left[m][i], ceil15(d.extra - d.placed));
        if (!take || !allowed(p) || !p.eligibleStages.includes(d.task.stage)) return;
        left[m][i] -= take;
        d.placed = Math.min(d.extra, d.placed + take);
        lastDay.set(d.task.id, Math.max(lastDay.get(d.task.id) ?? -1, i));
        firstDay.set(d.task.id, Math.min(firstDay.get(d.task.id) ?? i, i));
        if (!cells[m][i].confirmed) usedUnknown.add(d.task.id);
      });
    }
  };
  // Work already late can use the whole window; it is reported as late either way.
  const until = (d: Demand) => (d.bucket === 'overdue' ? dates.length - 1 : upTo(d.due));
  const placeMix = () => open.filter(d => d.task.stage === 'mix').forEach(d => {
    const c = creativeFor(d);
    if (c && c.placed < c.extra) return;
    place(d, () => true, c && c.remaining ? (lastDay.get(c.task.id) ?? -1) + 1 : 0, until(d));
  });
  const others = open.filter(d => d.task.stage !== 'mix');
  // Engineers are held for Mix/Master; only what they have spare goes to other work.
  others.forEach(d => place(d, p => p.primaryStage !== 'mix', 0, until(d)));
  placeMix();
  others.forEach(d => {
    const mix = open.find(x => x.task.stage === 'mix' && x.task.deliverableId === d.task.deliverableId);
    const mixStarts = mix ? firstDay.get(mix.task.id) : undefined;
    place(d, p => p.primaryStage === 'mix', 0, mixStarts === undefined ? until(d) : Math.min(until(d), mixStarts - 1));
  });
  placeMix();

  // Proof of shortage: even counting every free minute, assumed days included,
  // the work due by a date does not fit before it.
  const shortages: Forecast['shortages'] = [];
  const dueDates = [...new Set(open.map(d => (d.due < today ? today : d.due)))].sort();
  for (const pool of ['Mix / Master', 'All stages'] as const) {
    for (const date of dueDates) {
      const need = sum(open.filter(d => (d.due < today ? today : d.due) <= date && (pool === 'All stages' || d.task.stage === 'mix')), d => d.extra);
      const have = sum(people.map((p, m) => ({ p, m })).filter(x => pool === 'All stages' || x.p.eligibleStages.includes('mix')),
        x => sum(cells[x.m].slice(0, upTo(date) + 1), c => c.free));
      if (need > have) shortages.push({ pool, date, minutes: need - have });
    }
  }
  const proven = (d: Demand) => shortages.some(s => s.date >= (d.due < today ? today : d.due) && (s.pool === 'All stages' || d.task.stage === 'mix'));

  const risks: Risk[] = [];
  for (const d of open) {
    const missing = d.extra - d.placed;
    const c = d.task.stage === 'mix' ? creativeFor(d) : undefined;
    const waiting = d.task.stage === 'mix' && !handoffReady(board, d.task) && !(c && c.remaining > 0);
    const verdict: Verdict | null = missing ? (proven(d) ? 'shortage' : 'not-found') : usedUnknown.has(d.task.id) ? 'unknown' : waiting && d.remaining ? 'readiness' : null;
    if (!verdict) continue;
    // Where the hours would fit if the date moved, using only what nobody else took.
    let fitsBy = '', need = missing;
    for (let i = Math.max(0, upTo(d.due) + 1); need > 0 && i < dates.length; i++) {
      need -= sum(people.map((p, m) => ({ p, m })).filter(x => x.p.eligibleStages.includes(d.task.stage)), x => left[x.m][i]);
      if (need <= 0) fitsBy = dates[i];
    }
    const end = Math.max(0, until(d));
    risks.push({
      date: d.due < today ? today : d.due, demand: d, missing, verdict, fitsBy,
      support: people.filter((p, m) => p.eligibleStages.includes(d.task.stage) && left[m].slice(0, end + 1).some(x => x > 0)).map(p => p.name),
      internalMinutes: sum(board.bookings.filter(b => b.scope === 'internal' && !b.removal && b.date >= today && b.date <= (dates[end] ?? today)), b => b.minutes),
    });
  }

  const severity: Record<Verdict, number> = { shortage: 0, 'not-found': 1, readiness: 2, unknown: 3 };
  risks.sort((a, b) => a.date.localeCompare(b.date) || severity[a.verdict] - severity[b.verdict]);

  const days: DayRow[] = dates.map((date, i) => ({
    date,
    capacity: sum(cells, r => r[i].load.capacity), booked: sum(cells, r => r[i].load.booked),
    free: sum(cells, r => r[i].free), over: sum(cells, r => r[i].load.over),
    unknown: cells.filter(r => !r[i].confirmed && r[i].load.capacity > 0).length,
    overPeople: people.filter((_, m) => cells[m][i].load.over > 0).map(p => p.name),
  }));
  const weeks: Week[] = Array.from({ length: options.weeks }, (_, w) => {
    const monday = addDays(first, w * 7), sunday = addDays(monday, 6);
    const idx = dates.map((d, i) => (d >= monday && d <= sunday ? i : -1)).filter(i => i >= 0);
    const all = cells.flatMap(r => idx.map(i => r[i]));
    const known = all.filter(c => c.confirmed);
    const confirmed = sum(known, c => c.load.capacity), bookedConfirmed = sum(known, c => c.load.booked);
    return {
      monday, confirmed, provisional: sum(all.filter(c => !c.confirmed), c => c.load.capacity),
      booked: sum(all, c => c.load.booked), bookedConfirmed, draft: sum(all, c => c.draft),
      demand: sum(open.filter(d => (d.due < today ? first : mondayOf(d.due < first ? first : d.due)) === monday), d => d.extra),
      headroom: sum(all, c => c.free), over: sum(all, c => c.load.over),
      utilisation: confirmed ? bookedConfirmed / confirmed : null,
      unknownDays: all.filter(c => !c.confirmed && c.load.capacity > 0).length,
    };
  });
  const free = sum(weeks, w => w.headroom);
  const extra = sum(open, d => d.extra);
  return {
    from: today, to, weeks, days, demand, risks, shortages, calibration: cal,
    totals: {
      capacity: sum(weeks, w => w.confirmed), provisional: sum(weeks, w => w.provisional), booked: sum(weeks, w => w.booked),
      extra, headroom: free, over: sum(weeks, w => w.over), short: sum(risks, r => r.missing),
    },
    stages: [
      { stage: 'Mix / Master', demand: sum(open.filter(d => d.task.stage === 'mix'), d => d.extra), free: sum(people.map((p, m) => ({ p, m })).filter(x => x.p.eligibleStages.includes('mix')), x => sum(cells[x.m], c => c.free)) },
      { stage: 'All stages', demand: extra, free },
    ],
  };
};

// ----- history, team totals only (no individual figures) -----
export const history = (tasks: Task[], logs: TimeLog[], today: string) => {
  const cal = calibration(tasks, logs, today, 180);
  const months = new Map<string, { month: string; estimate: number; actual: number; count: number }>();
  for (const s of cal.samples) {
    const month = s.completedAt.slice(0, 7);
    const row = months.get(month) ?? { month, estimate: 0, actual: 0, count: 0 };
    row.estimate += s.estimate; row.actual += s.actual; row.count++;
    months.set(month, row);
  }
  const recent = logs.filter(l => l.workDate >= addDays(today, -90) && l.workDate <= today);
  const total = sum(recent, l => l.minutes);
  return {
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    revisionShare: total ? sum(recent.filter(l => l.type === 'revision'), l => l.minutes) / total : null,
    legacy: cal.samples.filter(s => s.legacy).length, samples: cal.samples.length, noLogs: cal.noLogs,
  };
};

// ----- What-if: a changed copy of the board -----
export interface Scenario {
  trailers: number; creativeHours: number; mixHours: number; due: string;
  creativePercent: number; mixPercent: number;
  shiftDays: number; shiftTitleId: string;
  absentId: string; absentFrom: string; absentDays: number;
  reservePercent: number; helpers: number; dropInternal: boolean; engineersOffCreative: boolean;
}
export const emptyScenario = (today: string): Scenario => ({
  trailers: 0, creativeHours: 6, mixHours: 2, due: addDays(today, 14), creativePercent: 100, mixPercent: 100,
  shiftDays: 0, shiftTitleId: '', absentId: '', absentFrom: today, absentDays: 0,
  reservePercent: 0, helpers: 0, dropInternal: false, engineersOffCreative: false,
});

export const applyScenario = (board: Board, s: Scenario, today: string, to: string): Board => {
  const scale = (m: number, stage: Stage) => ceil15((m * (stage === 'creative' ? s.creativePercent : stage === 'mix' ? s.mixPercent : 100)) / 100);
  let tasks = board.tasks.map(t => {
    const due = effectiveDue(t);
    const shift = s.shiftDays && due && (!s.shiftTitleId || t.titleId === s.shiftTitleId);
    return {
      ...t,
      estimatedMinutes: scale(t.estimatedMinutes, t.stage),
      ...(t.etcMinutes != null ? { etcMinutes: scale(t.etcMinutes, t.stage) } : {}),
      ...(shift ? { due: addDays(due, s.shiftDays), trackerDue: '' } : {}),
    };
  });
  for (let i = 1; i <= Math.min(100, Math.floor(s.trailers)); i++) {
    const make = (stage: Stage, hrs: number) => makeTask({ title: `What-if trailer ${i}`, kind: 'trailer', label: `W${i}`, stage, estimatedMinutes: ceil15(hrs * 60), due: s.due });
    if (s.creativeHours > 0) tasks.push({ ...make('creative', s.creativeHours), assetsReady: true });
    if (s.mixHours > 0) tasks.push({ ...make('mix', s.mixHours), handoffVersion: 1 });
  }
  let bookings = board.bookings;
  if (s.dropInternal) {
    bookings = bookings.filter(b => b.scope !== 'internal' || b.date < today);
    tasks = tasks.filter(t => t.scope !== 'internal');
  }
  let days = board.days;
  if (s.absentId && s.absentDays > 0) {
    let date = s.absentFrom, n = 0;
    while (n < Math.min(60, s.absentDays)) {
      if (!isWeekend(date)) {
        const id = dayId(s.absentId, date);
        const day = days.find(d => d.id === id) ?? { id, memberId: s.absentId, date, ptoMinutes: 0, meetingMinutes: 0, wfh: false, capacityMinutes: null };
        days = [...days.filter(d => d.id !== id), { ...day, capacityMinutes: 0, confirmed: true }];
        n++;
      }
      date = addDays(date, 1);
    }
  }
  let people = s.engineersOffCreative
    ? board.people.map(p => (p.primaryStage === 'mix' ? { ...p, eligibleStages: p.eligibleStages.filter(x => x !== 'creative') } : p))
    : board.people;
  for (let i = 1; i <= Math.min(10, Math.floor(s.helpers)); i++) {
    const id = `what-if-helper-${i}`;
    people = [...people, { id, name: `Temporary helper ${i}`, title: '', capacityMinutes: 480, primaryStage: 'creative', eligibleStages: ['creative', 'revise', 'internal'], genrePolicy: 'skip' }];
    for (let d = today; d <= to; d = addDays(d, 1)) {
      if (!isWeekend(d)) days = [...days, { id: dayId(id, d), memberId: id, date: d, ptoMinutes: 0, meetingMinutes: 0, wfh: false, capacityMinutes: null }];
    }
  }
  return { tasks, bookings, days, people };
};

// Hours a task still needs on the board itself, for callers that hand tasks to Auto Allocate.
export const openTaskIds = (board: Board) => board.tasks.filter(t => !t.completedAt && t.estimatedMinutes > allocated(board, t.id)).map(t => t.id);
