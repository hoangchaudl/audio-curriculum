// Auto Allocate: a proposed schedule for a batch of tasks. Pure (no Firebase, no clock,
// no random) and read-only: nothing here saves. Scores come from matching.ts.
// Order of goals: hard limits, then priority work covered, production covered, all work covered, minutes placed,
// task fit, keeping the current PIC, spreading load, fewer blocks.
import type { OpsEvaluation } from '../model';
import type { Library } from './library';
import {
  Candidate, Component, Msg, STRATEGY_WEIGHTS, Strategy, Weights, compare, fitIndex, match, normalize, requestedGenres,
  taskSkillWeights, workloadRoom,
} from './matching';
import { stuck } from './blocker';
import { listDeliverables } from './deliverables';
import {
  Allocation, Board, PlanError, Person, Task, Write, addDays, allocate, checkAllocation, creativeOf, dayLoad, dueSource, effectiveDue,
  handoffReady, hours, isWeekend, isConfirmed, mixOf, planned, remaining, assetsHold
} from './model';

export interface Policy {
  from: string; to: string; // planning window, Vietnam dates
  strategy: Strategy;
  weights: Weights | null; // null = the strategy's own
  dailyLimitMinutes: number | null; // production work per person per day
  reservePercent: number; // share of each day held for revisions
  leadDays: number; // working days kept free for review before a production due date
  engineersOnCreative: boolean;
  multiDay: boolean;
  split: boolean; // support splitting, only for tasks also listed in `splittable`
}
export const defaultPolicy = (today: string): Policy => ({
  from: today, to: addDays(today, 20), strategy: 'balanced', weights: null, dailyLimitMinutes: null,
  reservePercent: 0, leadDays: 1, engineersOnCreative: false, multiDay: true, split: false,
});

export interface Pin { taskId: string; memberId: string; date: string; minutes: number; role: 'primary' | 'support' }
export interface Input {
  board: Board; today: string; policy: Policy;
  taskIds: string[]; priority?: string[]; splittable?: string[];
  excludedMembers?: string[]; pins?: Pin[];
  library: Library | null; evaluations: OpsEvaluation[] | null; // both null = capacity only
}

export interface Block extends Pin { pinned: boolean; tentative: boolean; previewOnly: boolean }
export type Why = 'missing' | 'constraint' | 'not_found';
export interface CandidateView { memberId: string; score: number | null; values: Candidate['values']; used: Component[]; reasons: Msg[]; note: Msg | null; coverage: number | null }
export interface TaskPlan {
  taskId: string; status: 'covered' | 'unscheduled' | 'conflict';
  need: number; placed: number; shortfall: number; due: string; dueSource: string;
  why: Why | null; blockers: Msg[]; warnings: Msg[]; choice: Msg | null;
  notes: Msg[]; // what the comparison had to leave out
  candidates: CandidateView[];
}
export interface Metrics {
  tasks: number; covered: number; uncovered: number; blocks: number; placedMinutes: number; remainingMinutes: number;
  deadlineRisks: number; mixShortfall: number; tentativeMinutes: number; reservedMinutes: number; fit: number;
  people: { memberId: string; before: number; after: number; capacity: number }[];
}
export interface Plan {
  blocks: Block[]; tasks: TaskPlan[]; metrics: Metrics; pinConflicts: { pin: Pin; reason: Msg }[];
  fingerprint: string; error: Msg | null; bounds: { beam: number; units: number; states: number };
}

export const BEAM = 24;
const floor15 = (m: number) => m - (m % 15);
const ceil15 = (m: number) => Math.ceil(m / 15) * 15;
const nextWorkday = (d: string) => { do d = addDays(d, 1); while (isWeekend(d)); return d; };
const prevWorkday = (d: string) => { do d = addDays(d, -1); while (isWeekend(d)); return d; };
const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Anything with hours left, plus tasks with no estimate so they can be reported.
export const needsPlan = (board: Board, t: Task) => !t.completedAt && (remaining(board, t) > 0 || !(t.estimatedMinutes > 0));

// ----- fingerprint: what the plan was computed from -----
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x);
export const fingerprint = (board: Board, library: Library | null, evaluations: OpsEvaluation[] | null) => {
  const text = stable({
    // actualMinutes is derived from time logs and never changes capacity.
    tasks: board.tasks.map(({ actualMinutes: _, ...t }) => t).sort(byId),
    bookings: [...board.bookings].sort(byId), days: [...board.days].sort(byId), people: [...board.people].sort(byId),
    skills: evaluations?.map(e => ({ id: e.email, mastery: e.mastery ?? {} })).sort(byId) ?? null,
    titles: library?.titles.map(t => ({ id: t.id, name: t.name, aliases: t.aliases, genreTags: t.genreTags, category: t.category, namingCode: t.namingCode })).sort(byId) ?? null,
    credits: library?.credits.map(c => ({ id: c.id, m: c.memberId, t: c.titleId, r: c.role, f: c.formats, s: c.status, a: c.archived, n: c.src?.needsReview ?? false })).sort(byId) ?? null,
  });
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return `${(h >>> 0).toString(36)}-${text.length}`;
};

interface Cell { confirmed: boolean; capacity: number; booked: number; production: number; revision: number; reserve: number }
interface State {
  used: Int32Array; revision: Int32Array; production: Int32Array; // person × day
  blocks: Block[]; done: Set<string>; rank: number[]; key: string;
}
interface Slot { m: number; d: number; minutes: number }
interface Info {
  task: Task; need: number; priority: boolean; split: boolean; from: number; to: number; // day indexes, inclusive
  primary: string; // already booked or pinned PIC
  allowed: number[]; // person indexes, best base fit first
  cands: Map<number, Candidate>;
}

export function* solve(input: Input): Generator<{ done: number; total: number }, Plan> {
  const { board, today, policy, library, evaluations } = input;
  const weights = normalize(policy.weights ?? STRATEGY_WEIGHTS[policy.strategy]);
  const print = fingerprint(board, library, evaluations);
  const fail = (error: Msg): Plan => ({
    blocks: [], tasks: [], pinConflicts: [], fingerprint: print, error, bounds: { beam: BEAM, units: 0, states: 0 },
    metrics: { tasks: 0, covered: 0, uncovered: 0, blocks: 0, placedMinutes: 0, remainingMinutes: 0, deadlineRisks: 0, mixShortfall: 0, tentativeMinutes: 0, reservedMinutes: 0, fit: 0, people: [] },
  });
  if (!weights) return fail(['Weights must be 0 or more, with a total above 0.']);
  const from = policy.from > today ? policy.from : today;
  if (!policy.to || policy.to < from) return fail(['The planning window ends before it starts.']);
  if (policy.reservePercent < 0 || policy.reservePercent > 100 || (policy.dailyLimitMinutes !== null && policy.dailyLimitMinutes < 0)) return fail(['Planning limits must be 0 or more.']);

  // ----- calendar and capacity, from the frozen board -----
  const dates: string[] = [];
  // shortcut: a window is capped at 120 days.
  for (let d = from; d <= policy.to && dates.length < 120; d = addDays(d, 1)) dates.push(d);
  const excluded = new Set(input.excludedMembers ?? []);
  const people: Person[] = [...board.people].sort(byId);
  const personIndex = new Map(people.map((p, i) => [p.id, i]));
  const D = dates.length, engineers = people.map((p, i) => (p.eligibleStages.includes('mix') ? i : -1)).filter(i => i >= 0);
  const recorded = new Set(board.days.filter(isConfirmed).map(d => `${d.memberId}_${d.date}`));
  const cells: Cell[] = people.flatMap(p => dates.map(date => {
    const load = dayLoad(board, p, date);
    const mine = board.bookings.filter(b => b.memberId === p.id && b.date === date && !b.removal);
    const sum = (test: (b: (typeof mine)[number]) => boolean) => mine.filter(test).reduce((s, b) => s + b.minutes, 0);
    return {
      // Only a recorded day counts: an unconfirmed day is never filled.
      confirmed: recorded.has(`${p.id}_${date}`), capacity: load.capacity, booked: load.booked,
      production: sum(b => b.scope === 'production'), revision: sum(b => b.stage === 'revise'),
      reserve: Math.min(load.capacity, ceil15((load.capacity * policy.reservePercent) / 100)),
    };
  }));
  // Index of the last day on or before `date`; -1 when the window starts after it.
  const upTo = (date: string) => { let i = D - 1; while (i >= 0 && dates[i] > date) i--; return i; };
  const after = (date: string) => { const i = dates.findIndex(d => d > date); return i < 0 ? D : i; };

  const free = (s: State, m: number, d: number, task: Task) => {
    const c = cells[m * D + d], k = m * D + d;
    if (!c.confirmed) return 0;
    let v = c.capacity - c.booked - s.used[k];
    if (task.stage !== 'revise') v -= Math.max(0, c.reserve - c.revision - s.revision[k]);
    if (policy.dailyLimitMinutes !== null && task.scope === 'production') v = Math.min(v, policy.dailyLimitMinutes - c.production - s.production[k]);
    return v > 0 ? floor15(v) : 0;
  };
  const book = (s: State, task: Task, slots: Slot[], role: Pin['role'], pinned = false) => {
    for (const x of slots) {
      const k = x.m * D + x.d;
      s.used[k] += x.minutes;
      if (task.stage === 'revise') s.revision[k] += x.minutes;
      if (task.scope === 'production') s.production[k] += x.minutes;
      s.blocks.push({
        taskId: task.id, memberId: people[x.m].id, date: dates[x.d], minutes: x.minutes, role, pinned,
        tentative: task.stage === 'mix' && !handoffReady(board, task), previewOnly: false,
      });
    }
  };
  const clone = (s: State): State => ({ ...s, used: s.used.slice(), revision: s.revision.slice(), production: s.production.slice(), blocks: [...s.blocks], done: new Set(s.done) });

  // ----- what was asked for -----
  const selected = [...new Set(input.taskIds)].sort().map(id => board.tasks.find(t => t.id === id)).filter((t): t is Task => !!t && needsPlan(board, t));
  const results = new Map<string, TaskPlan>();
  const info = new Map<string, Info>();
  const capacityOnly = !library && !evaluations;
  let usableWeights: Weights = weights;
  if (capacityOnly) usableWeights = { S: 0, G: 0, T: 0, W: 100 };

  // A reported blocker on this deliverable, or on one it waits for, keeps its work off the plan.
  const items = listDeliverables(board);
  const blockerOf = (task: Task) => {
    const seen = new Set<string>();
    for (let item = items.find(i => i.id === task.deliverableId), own = true; item && !seen.has(item.id); item = items.find(i => i.id === item!.prerequisiteId), own = false) {
      seen.add(item.id);
      if (item.delivered || item.cancelled) return '';
      if (item.paused) return 'This deliverable is paused.';
      const why = stuck(board, item);
      if (why.what.length && (!own || why.tasks.some(x => x.id === task.id))) return why.what[0];
    }
    return '';
  };

  for (const task of selected) {
    const due = effectiveDue(task);
    const result: TaskPlan = {
      taskId: task.id, status: 'unscheduled', need: remaining(board, task), placed: 0, shortfall: 0, due,
      dueSource: dueSource(task),
      why: null, blockers: [], warnings: [], notes: [], choice: null, candidates: [],
    };
    results.set(task.id, result);
    const need = floor15(result.need);
    result.shortfall = result.need;
    const stop = (why: Why, msg: Msg) => { result.why = why; result.blockers.push(msg); };
    if (result.need !== need) result.warnings.push(['{minutes} minutes under a 15 minute step cannot be scheduled', { minutes: result.need - need }]);
    if (!(task.estimatedMinutes > 0) || !need) { stop('missing', ['Missing information: no estimate of at least 15 minutes']); continue; }
    const blocker = blockerOf(task);
    if (blocker) { stop('constraint', ['Blocked: {reason}. Clear the blocker to plan it.', { reason: blocker }]); continue; }
    if (!due && task.stage !== 'internal') { stop('missing', ['Missing information: no due date']); continue; }
    let end = due || policy.to;
    if (due && task.scope === 'production') for (let i = 0; i < policy.leadDays; i++) end = prevWorkday(end);
    const mix = task.stage === 'creative' ? mixOf(board, task) : undefined;
    if (mix) {
      const first = board.bookings.filter(b => b.taskId === mix.id && !b.removal).map(b => b.date).sort()[0];
      if (first && prevWorkday(first) < end && !handoffReady(board, mix)) end = prevWorkday(first);
    } else if (task.stage === 'creative') result.warnings.push(['No Mix/Master task for this deliverable: engineer time is not protected for it']);
    if (end < from) { stop('constraint', ['No working day left before {date} (with review time). Change the deadline to plan it.', { date: due }]); continue; }
    if (dates[0] && upTo(end) < 0) { stop('constraint', ['The deadline is outside the planning window']); continue; }
    if (due && due > policy.to) result.warnings.push(['The deadline is after the planning window: only days up to {date} are used', { date: policy.to }]);
    if (assetsHold(task)) result.warnings.push(['Assets are not ready: preview only, not saved']);
    if (task.stage === 'mix' && !handoffReady(board, task)) result.warnings.push(['Tentative hold: the Creative handoff is not confirmed']);

    // Evidence from Smart Matching, then one comparison over everyone who may take this task.
    const found = match({
      board, taskId: task.id, today, start: from, horizon: policy.to, library, evaluations, strategy: usableWeights,
      skillWeights: evaluations ? taskSkillWeights(task, requestedGenres(library, task), { preset: '', custom: null, scope: '' }) : null,
    });
    const allowed = found.candidates.filter(c =>
      c.person.eligibleStages.includes(task.stage) && !excluded.has(c.person.id)
      && (task.stage === 'mix' || policy.engineersOnCreative || c.person.primaryStage !== 'mix'));
    // Editors and engineers only share skill and workload.
    const mixedPools = new Set(allowed.map(c => c.pool)).size > 1;
    const skillWeights = evaluations && task.stage !== 'mix' ? taskSkillWeights(task, found.genres, { preset: '', custom: null, scope: '' }) : null;
    for (const c of allowed) { c.group = 'suggested'; c.problems = []; c.values = { ...c.values, S: null, W: 0 }; c.used = []; c.score = null; }
    const picked = mixedPools ? { ...usableWeights, G: 0, T: 0 } : usableWeights;
    const workloadOnly = capacityOnly || task.stage === 'mix' || (!skillWeights && (task.stage === 'internal' || task.stage === 'revise'));
    result.notes.push(...compare(allowed, skillWeights, picked, task.stage === 'mix', workloadOnly));

    const primary = [...board.bookings.filter(b => b.taskId === task.id && !b.removal && b.role === 'primary').map(b => b.memberId),
      ...(input.pins ?? []).filter(p => p.taskId === task.id && p.role === 'primary').map(p => p.memberId)].sort()[0] ?? '';
    const split = policy.split && (input.splittable ?? []).includes(task.id);
    const order = allowed
      .filter(c => !primary || split || c.person.id === primary)
      .sort((a, b) => Number(b.person.id === primary) - Number(a.person.id === primary) || (b.score ?? -1) - (a.score ?? -1) || byId(a.person, b.person));
    if (!order.length) {
      stop('constraint', primary ? ['{name} already holds this task and cannot take the rest; allow splitting or choose by hand', { name: people[personIndex.get(primary) ?? -1]?.name ?? primary }] : ['Nobody who may take this stage is selected']);
    }
    info.set(task.id, {
      task, need, priority: false, split, from: 0, to: upTo(end), primary,
      allowed: order.map(c => personIndex.get(c.person.id)!), cands: new Map(allowed.map(c => [personIndex.get(c.person.id)!, c])),
    });
  }

  // A priority deliverable includes its linked Creative and Mix.
  const urgent = new Set(selected.filter(t => input.priority?.includes(t.id)).map(t => t.deliverableId));
  for (const x of info.values()) x.priority = urgent.has(x.task.deliverableId);

  // ----- pins: kept exactly, or reported. Never moved. -----
  const root: State = { used: new Int32Array(people.length * D), revision: new Int32Array(people.length * D), production: new Int32Array(people.length * D), blocks: [], done: new Set(), rank: [], key: '' };
  const pinConflicts: Plan['pinConflicts'] = [];
  const pinned = new Map<string, number>(); // minutes per task
  const bad = new Set<string>();
  for (const pin of [...(input.pins ?? [])].sort((a, b) => (a.date + a.memberId + a.taskId < b.date + b.memberId + b.taskId ? -1 : 1))) {
    const x = info.get(pin.taskId);
    if (!input.taskIds.includes(pin.taskId)) continue;
    const m = personIndex.get(pin.memberId), d = dates.indexOf(pin.date);
    let reason: Msg | null = null;
    if (!x) reason = ['This task cannot be planned right now'];
    else if (m === undefined || excluded.has(pin.memberId)) reason = ['This person is not available to the plan'];
    else if (!x.task.stage || !people[m].eligibleStages.includes(x.task.stage)) reason = ['This person is not set up for this stage.'];
    else if (d < 0) reason = ['{date} is outside the planning window', { date: pin.date }];
    else if (effectiveDue(x.task) && pin.date > effectiveDue(x.task)) reason = ['{date} is after the deadline', { date: pin.date }];
    else if (!(pin.minutes > 0) || pin.minutes % 15) reason = ['Hours must be positive, in 15 minute steps.'];
    else if ((pinned.get(pin.taskId) ?? 0) + pin.minutes > x.need) reason = ['Pinned hours are more than the {hours} left', { hours: hours(x.need) }];
    else if (!cells[m * D + d].confirmed) reason = ['Availability on {date} is not confirmed', { date: pin.date }];
    else if (free(root, m, d, x.task) < pin.minutes) reason = ['{name} has only {hours} free on {date}', { name: people[m].name, hours: hours(free(root, m, d, x.task)), date: pin.date }];
    if (reason) { pinConflicts.push({ pin, reason }); bad.add(pin.taskId); continue; }
    book(root, x!.task, [{ m: m!, d, minutes: pin.minutes }], pin.role, true);
    pinned.set(pin.taskId, (pinned.get(pin.taskId) ?? 0) + pin.minutes);
  }
  for (const id of bad) { const r = results.get(id); if (r) { r.status = 'conflict'; r.why = 'constraint'; r.blockers.push(['A pinned block no longer fits. Unpin or change it.']); } }

  // ----- engineers: unbooked Mix/Master work, selected or not, comes first -----
  const openMix = board.tasks.filter(t => t.stage === 'mix' && remaining(board, t) > 0 && (!effectiveDue(t) || effectiveDue(t) >= today));
  const deadlines = [...new Set(openMix.map(t => effectiveDue(t) || policy.to))].sort();
  const anyMix = { stage: 'mix', scope: 'production' } as Task;
  const leavesMixShort = (s: State, earliest: string) => deadlines.some(date => {
    if (earliest > date) return false;
    let demand = 0;
    for (const t of openMix) if ((effectiveDue(t) || policy.to) <= date) demand += Math.max(0, remaining(board, t) - s.blocks.reduce((a, b) => a + (b.taskId === t.id ? b.minutes : 0), 0));
    if (!demand) return false;
    let room = 0;
    for (const m of engineers) for (let d = 0; d <= upTo(date); d++) room += free(s, m, d, anyMix);
    return room < demand;
  });

  // ----- placing one task -----
  const fill = (s: State, x: Info, m: number, need: number, lo: number, hi: number, late: boolean): Slot[] => {
    const out: Slot[] = [];
    let left = need;
    for (let i = 0; i <= hi - lo && left > 0; i++) {
      const d = late ? hi - i : lo + i;
      const minutes = Math.min(left, free(s, m, d, x.task));
      if (minutes <= 0 || (!policy.multiDay && minutes < need)) continue;
      out.push({ m, d, minutes });
      left -= minutes;
    }
    return out.sort((a, b) => a.d - b.d);
  };
  const total = (xs: Slot[]) => xs.reduce((a, b) => a + b.minutes, 0);
  const score = (s: State, x: Info, m: number, need: number) => {
    const c = x.cands.get(m)!;
    if (c.score === null) return null;
    let room = 0, capacity = 0;
    for (let d = x.from; d <= x.to; d++) if (cells[m * D + d].confirmed) { capacity += cells[m * D + d].capacity; room += free(s, m, d, x.task); }
    return fitIndex({ ...c.values, W: workloadRoom(room, need, capacity) ?? 0 }, c.used, usableWeights);
  };
  // Adds one whole task to a copy of the state, or nothing: no partial tasks.
  const options = (s: State, x: Info, lo: number, hi: number, late: boolean): State[] => {
    const need = x.need - (pinned.get(x.task.id) ?? 0);
    if (!need) { const n = clone(s); n.done.add(x.task.id); return [n]; }
    if (hi < lo) return [];
    const guard = x.task.stage !== 'mix';
    const finish = (parts: { slots: Slot[]; role: Pin['role'] }[]) => {
      const n = clone(s);
      let fit = 0;
      for (const p of parts) {
        const m = p.slots[0].m;
        if (p.role === 'primary' || parts.length === 1) fit = score(s, x, m, total(p.slots)) ?? 0;
        book(n, x.task, p.slots, p.role);
        if (guard && people[m].eligibleStages.includes('mix') && leavesMixShort(n, dates[p.slots[0].d])) return null;
      }
      n.done.add(x.task.id);
      n.rank = [...s.rank];
      n.rank[4] += fit;
      return n;
    };
    const out: State[] = [];
    for (const m of x.allowed) {
      const slots = fill(s, x, m, need, lo, hi, late);
      if (total(slots) === need) { const n = finish([{ slots, role: x.primary && people[m].id !== x.primary ? 'support' : 'primary' }]); if (n) out.push(n); }
    }
    if (!out.length && x.split) {
      const parts: { slots: Slot[]; role: Pin['role'] }[] = [];
      let left = need;
      const trial = clone(s);
      for (const m of x.allowed) {
        const slots = fill(trial, x, m, left, lo, hi, late);
        if (!slots.length) continue;
        const role = parts.length || (x.primary && people[m].id !== x.primary) ? 'support' as const : 'primary' as const;
        parts.push({ slots, role });
        book(trial, x.task, slots, role);
        left -= total(slots);
        if (!left) break;
      }
      if (!left) { const n = finish(parts); if (n) out.push(n); }
    }
    return out;
  };

  // ----- a unit is one task, or a Creative and its Mix/Master -----
  const planable = [...info.values()].filter(x => !bad.has(x.task.id) && x.allowed.length);
  const linkedMix = (x: Info) => x.task.stage === 'creative' ? planable.find(y => y.task.stage === 'mix' && y.task.deliverableId === x.task.deliverableId) : undefined;
  const paired = new Set(planable.map(linkedMix).filter(Boolean).map(x => x!.task.id));
  const units = planable.filter(x => !paired.has(x.task.id)).map(x => ({ head: x, mix: linkedMix(x) }));
  const room = (x: Info) => x.allowed.reduce((s, m) => { for (let d = x.from; d <= x.to; d++) s += free(root, m, d, x.task); return s; }, 0);
  const key = (u: (typeof units)[number]) => {
    const all = [u.head, ...(u.mix ? [u.mix] : [])];
    const priority = all.some(x => x.priority);
    return [
      priority ? 0 : 1, !priority && u.head.task.scope === 'internal' ? 1 : 0, dates[Math.min(...all.map(x => x.to))] ?? '',
      String(u.head.allowed.length).padStart(3, '0'), String(Math.max(0, room(u.head) - u.head.need)).padStart(7, '0'), u.head.task.id,
    ].join('|');
  };
  const keyed = units.map(u => ({ u, k: key(u) })).sort((a, b) => (a.k < b.k ? -1 : 1)).map(x => x.u);

  // Where a Mix may start when its Creative is not handed off: after the last Creative day.
  const mixFrom = (s: State, mix: Task): number | null => {
    const creative = creativeOf(board, mix);
    if (!creative || handoffReady(board, mix)) return 0;
    const pinnedMinutes = s.blocks.filter(b => b.taskId === creative.id).reduce((a, b) => a + b.minutes, 0);
    if (remaining(board, creative) - pinnedMinutes >= 15) return null;
    const last = [...board.bookings.filter(b => b.taskId === creative.id && !b.removal), ...s.blocks.filter(b => b.taskId === creative.id)].map(b => b.date).sort().pop();
    return last ? after(addDays(nextWorkday(last), -1)) : 0;
  };
  // Creative must end the working day before the first Mix block.
  const creativeTo = (s: State, head: Info, mix: Task) => {
    const first = s.blocks.filter(b => b.taskId === mix.id).map(b => b.date).sort()[0];
    return first && !handoffReady(board, mix) ? Math.min(head.to, upTo(prevWorkday(first))) : head.to;
  };

  const expand = (s: State, u: (typeof units)[number]): State[] => {
    const { head, mix } = u;
    if (!mix) {
      const lo = head.task.stage === 'mix' ? mixFrom(s, head.task) : head.from;
      if (lo === null) return [s];
      const linked = head.task.stage === 'creative' ? mixOf(board, head.task) : undefined;
      return [...options(s, head, lo, linked ? creativeTo(s, head, linked) : head.to, false), s];
    }
    const out: State[] = [];
    // Backwards from the mix deadline, then fit Creative before it.
    const booked = board.bookings.filter(b => b.taskId === head.task.id && !b.removal).map(b => b.date).sort().pop();
    const earliest = handoffReady(board, mix.task) ? 0 : Math.max(1, booked ? after(addDays(nextWorkday(booked), -1)) : 0);
    for (const withMix of options(s, mix, earliest, mix.to, true)) out.push(...options(withMix, head, head.from, creativeTo(withMix, head, mix.task), false));
    if (!out.length) out.push(...options(s, head, head.from, creativeTo(s, head, mix.task), false));
    out.push(s);
    return out;
  };

  const rank = (s: State, base: State) => {
    let priority = 0, production = 0, continuity = 0, placed = 0, squares = 0;
    for (const id of s.done) { const x = info.get(id)!; if (x.priority) priority++; if (x.task.scope === 'production') production++; placed += x.need; if (x.primary && s.blocks.some(b => b.taskId === id && b.memberId === x.primary)) continuity++; }
    for (let m = 0; m < people.length; m++) { let load = 0; for (let d = 0; d < D; d++) load += cells[m * D + d].booked + s.used[m * D + d]; squares += (load / 60) ** 2; }
    s.rank = [priority, production, s.done.size, placed, base.rank[4], continuity, -squares, -s.blocks.length];
    s.key = s.blocks.map(b => `${b.taskId}|${b.memberId}|${b.date}|${b.minutes}`).join(';');
  };
  const better = (a: State, b: State) => {
    for (let i = 0; i < a.rank.length; i++) if (Math.abs(a.rank[i] - b.rank[i]) > 1e-6) return b.rank[i] - a.rank[i];
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  };

  root.rank = [0, 0, 0, 0, 0, 0, 0, 0];
  let beam: State[] = [root], states = 0;
  for (let i = 0; i < keyed.length; i++) {
    const next: State[] = [];
    for (const s of beam) {
      for (const n of expand(s, keyed[i])) {
        const copy = n === s ? { ...s } : n;
        rank(copy, copy);
        next.push(copy);
        states++;
      }
    }
    next.sort(better);
    beam = next.filter((s, j) => !j || s.key !== next[j - 1].key).slice(0, BEAM);
    yield { done: i + 1, total: keyed.length };
  }
  const best = beam[0];

  // ----- explain -----
  const name = (m: number) => people[m].name;
  for (const x of info.values()) {
    const result = results.get(x.task.id)!;
    const mine = best.blocks.filter(b => b.taskId === x.task.id);
    result.placed = mine.reduce((s, b) => s + b.minutes, 0);
    result.shortfall = Math.max(0, result.need - result.placed);
    result.candidates = [...x.cands].map(([m, c]): CandidateView => ({
      memberId: people[m].id, score: c.score === null ? null : score(root, x, m, x.need), values: c.values, used: c.used,
      reasons: c.genreTitles.filter(g => g.titles.length).map(g => ['{count} other {genre} titles recorded', { count: g.titles.length, genre: g.genre }] as Msg),
      note: c.problems[0] ?? null, coverage: c.skill ? c.skill.coverage : null,
    })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (a.memberId < b.memberId ? -1 : 1));
    if (result.status === 'conflict') continue;
    if (best.done.has(x.task.id)) {
      result.status = 'covered';
      const chosen = personIndex.get(mine.find(b => b.role === 'primary')?.memberId ?? mine[0].memberId)!;
      const mineScore = result.candidates.find(c => c.memberId === people[chosen].id)!;
      const higher = result.candidates.find(c => c.score !== null && mineScore.score !== null && c.score > mineScore.score + 0.05);
      if (mineScore.score === null) result.choice = ['{name} has no comparable index for this task: review before saving', { name: name(chosen) }];
      else if (higher) {
        const h = personIndex.get(higher.memberId)!;
        const without = clone(best);
        const fits = total(fill(without, x, h, x.need, x.from, x.to, false)) === x.need;
        result.choice = mine.every(b => b.pinned) ? ['Pinned by you']
          : x.primary ? ['{name} already holds part of this task', { name: name(chosen) }]
            : fits ? ['{other} scores higher, but this choice covers the batch or spreads load better', { other: name(h) }]
              : ['{other} scores higher but has no room left before the deadline in this plan', { other: name(h) }];
      }
      continue;
    }
    if (result.why) continue; // already explained
    const mixLo = x.task.stage === 'mix' ? mixFrom(best, x.task) : x.from;
    if (mixLo === null) { result.why = 'constraint'; result.blockers.push(['Creative is not fully planned or booked, so this mix cannot be scheduled yet']); continue; }
    // Could it fit with the rest of the batch out of the way?
    const alone = options(root, x, x.task.stage === 'mix' ? mixLo : x.from, x.to, false);
    const most = Math.max(0, ...x.allowed.map(m => total(fill(root, x, m, x.need, x.from, x.to, false))));
    const unknown = x.allowed.some(m => { for (let d = x.from; d <= x.to; d++) if (!cells[m * D + d].confirmed && cells[m * D + d].capacity > 0) return true; return false; });
    if (alone.length) {
      result.why = 'not_found';
      result.blockers.push(['No plan found in the search budget: it fits alone, but not together with higher ranked work']);
    } else {
      result.why = unknown ? 'missing' : 'constraint';
      if (most < x.need) result.blockers.push(['At least {hours} more confirmed capacity is needed before {date}', { hours: hours(x.need - most), date: dates[x.to] }]);
      else result.blockers.push(['It would use engineer time that unbooked Mix/Master work needs']);
      if (unknown) result.blockers.push(['Some days have no recorded availability; confirming them may help']);
    }
    // What if the deadline moved: the first date one person could finish it.
    const later = x.allowed.map(m => fill(best, x, m, x.need, x.from, D - 1, false)).filter(s => total(s) === x.need).map(s => dates[s[s.length - 1].d]).sort()[0];
    if (later && later > dates[x.to]) result.blockers.push(['What if: a deadline after {date} would fit (not applied)', { date: later }]);
  }

  // Preview-only work, and the mixes that depend on it, are never saved.
  const unsafe = new Set(board.tasks.filter(assetsHold).map(t => t.deliverableId));
  const blocks = best.blocks.map(b => {
    const t = board.tasks.find(x => x.id === b.taskId)!;
    return { ...b, previewOnly: unsafe.has(t.deliverableId) && (t.stage === 'creative' || (t.stage === 'mix' && !handoffReady(board, t))) };
  }).sort((a, b) => (a.date + a.memberId + a.taskId < b.date + b.memberId + b.taskId ? -1 : 1));

  const tasks = [...results.values()];
  const add = (f: (t: TaskPlan) => number) => tasks.reduce((s, t) => s + f(t), 0);
  const stageOf = (id: string) => board.tasks.find(t => t.id === id)!.stage;
  const metrics: Metrics = {
    tasks: tasks.length, covered: tasks.filter(t => t.status === 'covered').length, uncovered: tasks.filter(t => t.status !== 'covered').length,
    blocks: blocks.length, placedMinutes: blocks.reduce((s, b) => s + b.minutes, 0), remainingMinutes: add(t => t.shortfall),
    deadlineRisks: tasks.filter(t => t.status !== 'covered' && t.due).length,
    mixShortfall: add(t => (stageOf(t.taskId) === 'mix' ? t.shortfall : 0)),
    tentativeMinutes: blocks.filter(b => b.tentative).reduce((s, b) => s + b.minutes, 0),
    reservedMinutes: cells.reduce((s, c) => s + (c.confirmed ? Math.max(0, c.reserve - c.revision) : 0), 0),
    fit: tasks.filter(t => t.status === 'covered').length ? best.rank[4] / Math.max(1, best.done.size) : 0,
    people: people.map((p, m) => {
      const row = Array.from({ length: D }, (_, d) => cells[m * D + d]);
      const before = row.reduce((s, c) => s + c.booked, 0);
      return { memberId: p.id, before, after: before + blocks.filter(b => b.memberId === p.id).reduce((s, b) => s + b.minutes, 0), capacity: row.reduce((s, c) => s + (c.confirmed ? c.capacity : 0), 0) };
    }),
  };
  return { blocks, tasks, metrics, pinConflicts, fingerprint: print, error: null, bounds: { beam: BEAM, units: keyed.length, states } };
}

export const autoAllocate = (input: Input): Plan => {
  const run = solve(input);
  for (;;) { const step = run.next(); if (step.done) return step.value; }
};

// ----- before generating -----
export const preflight = (board: Board, taskIds: string[], today: string, policy: Policy) => {
  const tasks = board.tasks.filter(t => taskIds.includes(t.id) && needsPlan(board, t));
  const from = policy.from > today ? policy.from : today;
  const dates: string[] = [];
  for (let d = from; d <= policy.to && dates.length < 120; d = addDays(d, 1)) dates.push(d);
  const loads = board.people.flatMap(p => dates.map(date => ({ p, date, load: dayLoad(board, p, date), known: isConfirmed(board.days.find(x => x.memberId === p.id && x.date === date)) })));
  // Each person counted once, so shared engineer hours never appear twice.
  const freeFor = (test: (p: Person) => boolean, until: string) => loads.filter(l => l.known && !l.p.excluded && l.date <= until && test(l.p)).reduce((s, l) => s + floor15(l.load.free), 0);
  const stages = [...new Set(tasks.map(t => t.stage))].sort();
  const dues = [...new Set(tasks.map(effectiveDue).filter(Boolean))].sort();
  return {
    demand: tasks.reduce((s, t) => s + remaining(board, t), 0),
    free: freeFor(() => true, policy.to),
    stages: stages.map(stage => ({ stage, demand: tasks.filter(t => t.stage === stage).reduce((s, t) => s + remaining(board, t), 0), free: freeFor(p => p.eligibleStages.includes(stage), policy.to) })),
    dates: dues.map(date => ({ date, demand: tasks.filter(t => effectiveDue(t) && effectiveDue(t) <= date).reduce((s, t) => s + remaining(board, t), 0), free: freeFor(() => true, date) })),
    unknownDays: loads.filter(l => !l.known && l.load.capacity > 0).length,
    missingEstimate: tasks.filter(t => !(t.estimatedMinutes > 0)).length,
    missingDue: tasks.filter(t => !effectiveDue(t) && t.stage !== 'internal').length,
    blocked: tasks.filter(assetsHold).length,
    unlinkedMix: tasks.filter(t => t.stage === 'creative' && !mixOf(board, t)).length,
    unselectedMix: tasks.flatMap(t => { const m = t.stage === 'creative' ? mixOf(board, t) : undefined; return m && remaining(board, m) > 0 && !taskIds.includes(m.id) ? [m.id] : []; }),
    booked: loads.reduce((s, l) => s + l.load.booked, 0),
    overloaded: loads.filter(l => l.load.over > 0).map(l => ({ name: l.p.name, date: l.date, over: l.load.over })),
  };
};

// ----- saving the reviewed part as drafts -----
// A mix that leans on proposed Creative blocks cannot be saved without them.
export const saveable = (board: Board, plan: Plan, chosen: string[]): Set<string> => {
  const ok = new Set(chosen.filter(id => plan.tasks.some(t => t.taskId === id && t.status === 'covered') && plan.blocks.some(b => b.taskId === id && !b.previewOnly)));
  for (const id of [...ok]) {
    const task = board.tasks.find(t => t.id === id);
    const creative = task?.stage === 'mix' && !handoffReady(board, task) ? creativeOf(board, task) : undefined;
    if (creative && plan.blocks.some(b => b.taskId === creative.id) && !ok.has(creative.id)) ok.delete(id);
  }
  return ok;
};

const toAllocations = (plan: Plan, ids: Set<string>): Allocation[] =>
  plan.blocks.filter(b => ids.has(b.taskId) && !b.previewOnly).map(({ taskId, memberId, date, minutes, role }) => ({ taskId, memberId, date, minutes, role }));

// Exceptions per task, each needing its own written reason.
export const exceptions = (board: Board, plan: Plan, ids: Set<string>) => {
  const out = new Map<string, string[]>();
  toAllocations(plan, ids).reduce((shadow, a, i) => {
    const { soft, errors } = checkAllocation(shadow, a);
    if (soft.length || errors.length) out.set(a.taskId, [...new Set([...(out.get(a.taskId) ?? []), ...errors, ...soft])]);
    return planned(shadow, a, i);
  }, board);
  return out;
};

// Every block is checked on top of the ones before it, and all are written or none.
export const draftWrites = (board: Board, plan: Plan, ids: Set<string>, planId: string, reasons: Record<string, string>): Write[] => {
  if (board.bookings.some(b => b.id.startsWith(`auto-${planId}-`))) throw new PlanError('This plan was already saved.');
  let shadow = board;
  const writes = toAllocations(plan, ids).flatMap((a, i) => {
    const made = allocate(shadow, a, reasons[a.taskId] ?? '').map(w => {
      const id = `auto-${planId}-${i}`;
      return { ...w, id, data: { ...w.data, id } };
    });
    shadow = planned(shadow, a, i);
    return made;
  });
  if (!writes.length) throw new PlanError('Nothing selected can be saved.');
  return writes;
};
