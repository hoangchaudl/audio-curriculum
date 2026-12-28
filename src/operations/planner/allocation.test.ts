import { describe, expect, it } from 'vitest';
import { MASTERY_CRITERIA, OpsEvaluation, OpsMember, emptyEvaluation } from '../model';
import { Input, Policy, autoAllocate, defaultPolicy, draftWrites, exceptions, preflight, saveable, solve } from './allocation';
import { undoWrites } from './data';
import { Credit, Library, blankTitle } from './library';
import { Board, Booking, Day, Deliverable, NewTask, Task, addDays, isWeekend, makeTask, planningPeople, remaining } from './model';

const MON = '2026-12-28';
const day_ = (n: number) => addDays(MON, n);
const FRI = day_(4);
const workdays = (n: number) => Array.from({ length: n * 2 }, (_, i) => day_(i)).filter(d => !isWeekend(d)).slice(0, n);
const member = (id: string, title: OpsMember['title'] = 'sound_designer'): OpsMember => ({ id, email: id, name: id, role: 'member', title, active: true });
const day = (memberId: string, date: string, extra: Partial<Day> = {}): Day => ({ id: `${memberId}_${date}`, memberId, date, capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 0, wfh: false, ...extra });
const task = (title: string, hours: number, extra: Partial<NewTask> & Partial<Task> = {}): Task => {
  const { stage = 'creative', due = FRI, ...rest } = extra;
  return { ...makeTask({ title, kind: 'trailer', label: 'T1', stage, estimatedMinutes: hours * 60, due }), assetsReady: true, ...rest };
};
const booking = (id: string, memberId: string, date: string, hours: number, extra: Partial<Booking> = {}): Booking => ({
  id, taskId: 'other', title: 'Other', label: '', stage: 'creative', scope: 'production', memberId, date, minutes: hours * 60,
  role: 'primary', source: 'hub', state: 'draft', removal: '', locked: false, visible: false, externalId: '', ...extra,
});
const boardOf = (members: OpsMember[], tasks: Task[], dates = [MON], extra: Partial<Board> = {}): Board => ({
  tasks, bookings: [], days: members.flatMap(m => dates.map(d => day(m.id, d))), people: planningPeople(members, []), ...extra,
});
const input = (board: Board, extra: Partial<Input> = {}, policy: Partial<Policy> = {}): Input => ({
  board, today: MON, policy: { ...defaultPolicy(MON), to: day_(18), leadDays: 0, ...policy },
  taskIds: board.tasks.map(t => t.id), library: null, evaluations: null, ...extra,
});
const statusOf = (p: ReturnType<typeof autoAllocate>, t: Task) => p.tasks.find(x => x.taskId === t.id)!;
const of = (p: ReturnType<typeof autoAllocate>, t: Task) => p.blocks.filter(b => b.taskId === t.id);
const minutesOn = (p: ReturnType<typeof autoAllocate>, id: string) => p.blocks.filter(b => b.memberId === id).reduce((s, b) => s + b.minutes, 0);

const credit = (memberId: string, titleId: string): Credit => ({
  id: `${memberId}.${titleId}`, memberId, memberName: memberId, titleId, role: 'creative', status: 'done', formats: ['trailer'],
  scope: '', note: '', archived: false, edited: false, src: null, v: 1,
});
const library = (credits: Credit[], ids: string[]): Library => ({
  titles: ids.map(id => ({ ...blankTitle(id, id), genreTags: ['Action'] })), credits, mapping: { members: {}, titles: {} },
});
const rated = (id: string, tier: 'B' | 'A' | 'S'): OpsEvaluation => ({ ...emptyEvaluation(id), mastery: Object.fromEntries(MASTERY_CRITERIA.map(c => [c.id, tier])) });

describe('batch, not greedy', () => {
  it('covers both when the flexible task would take the only PIC of the urgent one', () => {
    const a = task('Flex', 4), b = task('Urgent', 4, { stage: 'revise' });
    const board = boardOf([member('an'), member('binh')], [a, b]);
    board.people = board.people.map(p => (p.id === 'binh' ? { ...p, eligibleStages: ['creative'] } : p));
    board.days = board.days.map(d => ({ ...d, capacityMinutes: 240 }));
    // an is the better match for Flex, and the only one who can do Urgent.
    const plan = autoAllocate(input(board, { library: library([credit('an', 'flex')], ['flex', 'urgent']), evaluations: [rated('an', 'S'), rated('binh', 'B')] }));
    expect(of(plan, b).map(x => x.memberId)).toEqual(['an']);
    expect(of(plan, a).map(x => x.memberId)).toEqual(['binh']);
    expect(statusOf(plan, a).choice![0]).toContain('scores higher');
  });
});

describe('who and what may be planned', () => {
  it('leaves out an excluded person', () => {
    const board = boardOf([member('an')], [task('One', 4)]);
    board.people = board.people.map(p => ({ ...p, excluded: true }));
    expect(autoAllocate(input(board)).blocks).toEqual([]);
  });
  it('does not plan blocked work, or work waiting on blocked work', () => {
    const a = task('One', 2, { deliverableId: 'a' }), b = task('Two', 2, { deliverableId: 'b' });
    const doc = (id: string, extra: object): Deliverable => ({ id, titleId: id, title: id, label: '', milestone: '', due: FRI, dueTime: '', ownerId: '', priority: '', delivered: '', cancelled: false, prerequisiteId: '', blocker: '', notes: '', link: '', ...extra });
    const plan = autoAllocate(input(boardOf([member('an')], [a, b], [MON], { deliverables: [doc('a', { blocker: 'Waiting for picture' }), doc('b', { prerequisiteId: 'a' })] })));
    expect(plan.blocks).toEqual([]);
    for (const t of [a, b]) expect(statusOf(plan, t).blockers[0]).toEqual(['Blocked: {reason}. Clear the blocker to plan it.', { reason: 'Waiting for picture' }]);
  });
});

describe('capacity', () => {
  it('never books 10h into 8h, and never a partial task', () => {
    const tasks = [task('One', 5), task('Two', 5)];
    const plan = autoAllocate(input(boardOf([member('an')], tasks)));
    expect(minutesOn(plan, 'an')).toBe(300);
    expect(plan.metrics).toMatchObject({ covered: 1, uncovered: 1, remainingMinutes: 300 });
    expect(plan.tasks.find(t => t.status === 'unscheduled')!.why).toBe('not_found');
  });
  it('plans only the 2h left of a 6h task with 4h booked', () => {
    const t = task('One', 6);
    const plan = autoAllocate(input(boardOf([member('an')], [t], [MON, day_(1)], { bookings: [booking('b', 'an', MON, 4, { taskId: t.id })] })));
    expect(of(plan, t).map(b => b.minutes)).toEqual([120]);
  });
  it('protects ceil15(15% of 8h)=75m for revisions, less what is already booked', () => {
    const revision = booking('r', 'an', MON, 1, { stage: 'revise' });
    const fits = (hours: number, stage: 'creative' | 'revise') => {
      const t = task('One', hours, { stage });
      return autoAllocate(input(boardOf([member('an')], [t], [MON], { bookings: [revision] }), {}, { reservePercent: 15 })).metrics.covered;
    };
    expect(fits(6.75, 'creative')).toBe(1); // 8 − 1 booked − 0.25 still protected
    expect(fits(7, 'creative')).toBe(0);
    expect(fits(7, 'revise')).toBe(1);
  });
  it('subtracts PTO and meetings once, ignores WFH, and never uses holidays or unrecorded days', () => {
    const t = task('One', 4);
    const one = (days: Day[]) => autoAllocate(input({ ...boardOf([member('an')], [t]), days }));
    expect(one([day('an', MON, { ptoMinutes: 240, wfh: true })]).metrics.covered).toBe(1);
    expect(one([day('an', MON, { ptoMinutes: 240, meetingMinutes: 15 })]).metrics.covered).toBe(0);
    expect(one([day('an', MON, { capacityMinutes: 0 })]).metrics.covered).toBe(0);
    const unknown = one([]);
    expect(unknown.blocks).toEqual([]);
    expect(statusOf(unknown, t).why).toBe('missing');
  });
  it('honours the daily production limit including existing production', () => {
    const t = task('One', 2);
    const board = boardOf([member('an')], [t], [MON], { bookings: [booking('b', 'an', MON, 5)] });
    expect(autoAllocate(input(board, {}, { dailyLimitMinutes: 360 })).metrics.covered).toBe(0);
    expect(autoAllocate(input(board, {}, { dailyLimitMinutes: 420 })).metrics.covered).toBe(1);
  });
  it('reports missing estimates and deadlines, out-of-window and past deadlines, and uses the Tracker date', () => {
    const none = task('A', 0), noDue = task('B', 2, { due: '' }), past = task('C', 2, { due: day_(-3) });
    const far = task('D', 2, { due: day_(1), trackerDue: MON });
    const plan = autoAllocate(input(boardOf([member('an')], [none, noDue, past, far], [MON, day_(1)])));
    expect(statusOf(plan, none).why).toBe('missing');
    expect(statusOf(plan, noDue).why).toBe('missing');
    expect(statusOf(plan, past).why).toBe('constraint');
    expect(of(plan, far).map(b => b.date)).toEqual([MON]);
  });
  it('keeps review days free before a production deadline', () => {
    const t = task('One', 2);
    const plan = autoAllocate(input(boardOf([member('an')], [t], [day_(3), FRI]), {}, { leadDays: 1 }));
    expect(of(plan, t).map(b => b.date)).toEqual([day_(3)]);
  });
  it('asks for a reason for the due date itself, and keeps unready assets out of saving', () => {
    const due = task('One', 2), late = task('Two', 2, { assetsReady: false, label: 'T2', kind: 'episode' });
    const board = boardOf([member('an')], [due, late], [FRI]);
    const plan = autoAllocate(input(board));
    const ids = saveable(board, plan, [due.id, late.id]);
    expect([...ids]).toEqual([due.id]);
    expect(exceptions(board, plan, ids).get(due.id)).toEqual(['No day left for review before the due date.']);
    expect(() => draftWrites(board, plan, ids, 'p', {})).toThrow('Write a reason');
    expect(draftWrites(board, plan, ids, 'p', { [due.id]: 'agreed' })).toHaveLength(1);
  });
});

describe('Creative → Mix and engineers', () => {
  const team = [member('an'), member('eng', 'audio_engineer')];
  const pair = (mixHours = 3) => [task('Saga', 6), task('Saga', mixHours, { stage: 'mix' })];
  it('places the mix late, Creative before it, and marks the mix tentative', () => {
    const [c, m] = pair();
    const board = boardOf(team, [c, m], workdays(5));
    const plan = autoAllocate(input(board));
    expect(of(plan, m)).toMatchObject([{ memberId: 'eng', date: FRI, tentative: true }]);
    expect(of(plan, c).every(b => b.memberId === 'an' && b.date < FRI)).toBe(true);
    expect([...saveable(board, plan, [m.id])]).toEqual([]); // needs its Creative
    expect(saveable(board, plan, [m.id, c.id]).size).toBe(2);
  });
  it('cannot use more than 3h of an engineer with 5h of reserved mix', () => {
    const fits = (hours: number) => {
      const t = task('One', hours);
      const board = boardOf([member('eng', 'audio_engineer')], [t], [MON], { bookings: [booking('b', 'eng', MON, 5, { stage: 'mix' })] });
      return autoAllocate(input(board, {}, { engineersOnCreative: true })).metrics.covered;
    };
    expect([fits(3), fits(3.25)]).toEqual([1, 0]);
  });
  it('protects unbooked mix outside the selection from Creative', () => {
    const creative = task('One', 4), mix = task('Other', 5, { stage: 'mix', due: MON });
    const board = boardOf([member('eng', 'audio_engineer')], [creative, mix]);
    const run = (due: string) => autoAllocate(input({ ...board, tasks: [creative, { ...mix, due }] }, { taskIds: [creative.id] }, { engineersOnCreative: true }));
    expect(run(MON).metrics.covered).toBe(0);
    expect(run(MON).blocks).toEqual([]);
    expect(run('').metrics.covered).toBe(0);
  });
  it('keeps engineers off Creative by default, and schedules simultaneous mixes within one day each', () => {
    const c = task('One', 2), m1 = task('X', 5, { stage: 'mix' }), m2 = task('Y', 5, { stage: 'mix' });
    const plan = autoAllocate(input(boardOf(team, [c, m1, m2], workdays(5))));
    expect(of(plan, c)[0].memberId).toBe('an');
    expect(plan.blocks.filter(b => b.memberId === 'eng').every(b => b.minutes <= 480)).toBe(true);
    expect(plan.metrics.covered).toBe(3);
  });
  it('will not plan a mix whose Creative is neither booked, selected, nor handed off', () => {
    const [c, m] = pair();
    const board = boardOf(team, [c, m], workdays(5));
    const plan = autoAllocate(input(board, { taskIds: [m.id] }));
    expect(plan.blocks).toEqual([]);
    expect(statusOf(plan, m).blockers[0][0]).toContain('Creative is not fully planned');
    const handed = { ...board, tasks: [{ ...c, handoffVersion: 1 }, m], trailers: [{ id: c.deliverableId, version: 1, sent: 1, approved: 1, mixDone: 0, history: [] }] };
    expect(autoAllocate(input(handed, { taskIds: [m.id] })).blocks[0].tentative).toBe(false);
    // A new Creative version after handoff makes it tentative again.
    const changed = { ...board, tasks: [{ ...c, handoffVersion: 1, version: 2 }, m], bookings: [booking('b', 'an', MON, 6, { taskId: c.id })] };
    expect(autoAllocate(input(changed, { taskIds: [m.id] })).blocks[0]).toMatchObject({ tentative: true });
  });
  it('a delayed Creative pushes the mix after it, and a missing mix task is only warned', () => {
    const [c, m] = pair();
    const board = boardOf(team, [c, m], workdays(5), { bookings: [booking('b', 'an', day_(3), 6, { taskId: c.id })] });
    expect(autoAllocate(input(board)).blocks).toMatchObject([{ taskId: m.id, date: FRI }]);
    const lone = autoAllocate(input(boardOf(team, [c], workdays(5))));
    expect(statusOf(lone, c).warnings.map(w => w[0]).join()).toContain('No Mix/Master task');
    expect(lone.blocks.every(b => b.taskId === c.id)).toBe(true);
  });
});

describe('pins, splits, choices', () => {
  const team = [member('an'), member('binh')];
  it('gives the same plan every time, whatever order the data arrives in', () => {
    const board = boardOf(team, [task('A', 5), task('B', 5), task('C', 5)], workdays(5));
    const shuffled = { ...board, tasks: [...board.tasks].reverse(), people: [...board.people].reverse(), days: [...board.days].reverse() };
    expect(autoAllocate(input(shuffled))).toEqual(autoAllocate(input(board)));
  });
  it('keeps a valid pin once, and reports an invalid one without moving it', () => {
    const t = task('A', 6);
    const board = boardOf(team, [t], workdays(5));
    const pin = { taskId: t.id, memberId: 'binh', date: day_(2), minutes: 120, role: 'primary' as const };
    const plan = autoAllocate(input(board, { pins: [pin] }));
    expect(of(plan, t).reduce((s, b) => s + b.minutes, 0)).toBe(360);
    expect(of(plan, t).every(b => b.memberId === 'binh')).toBe(true);
    expect(of(plan, t).filter(b => b.pinned)).toMatchObject([pin]);
    const busy = { ...board, bookings: [booking('x', 'binh', day_(2), 7)] };
    const broken = autoAllocate(input(busy, { pins: [pin] }));
    expect(broken.blocks).toEqual([]);
    expect(broken.pinConflicts[0]).toMatchObject({ pin, reason: ['{name} has only {hours} free on {date}', { hours: '1h' }] });
    expect(statusOf(broken, t).status).toBe('conflict');
  });
  it('splits only when enabled and the task is marked splittable', () => {
    const t = task('A', 12);
    const board = boardOf(team, [t]);
    expect(autoAllocate(input(board)).blocks).toEqual([]);
    expect(autoAllocate(input(board, {}, { split: true })).blocks).toEqual([]);
    const plan = autoAllocate(input(board, { splittable: [t.id] }, { split: true }));
    expect(of(plan, t).map(b => b.role).sort()).toEqual(['primary', 'support']);
  });
  it('one PIC across days unless multi-day is off', () => {
    const t = task('A', 12);
    const board = boardOf(team, [t], workdays(5));
    expect(new Set(autoAllocate(input(board)).blocks.map(b => b.memberId)).size).toBe(1);
    expect(autoAllocate(input(board, {}, { multiDay: false })).blocks).toEqual([]);
  });
  it('the strategy changes who is picked, and priority decides what is left out', () => {
    const t = task('a', 2);
    const board = boardOf(team, [t], [MON], { bookings: [booking('b', 'an', MON, 5)] });
    const data = { library: library([credit('an', 'a'), credit('binh', 'z')], ['a', 'z']), evaluations: [rated('an', 'S'), rated('binh', 'B')] };
    expect(autoAllocate(input(board, data, { strategy: 'continuity' })).blocks[0].memberId).toBe('an');
    expect(autoAllocate(input(board, data, { strategy: 'load' })).blocks[0].memberId).toBe('binh');
    const two = boardOf([member('an')], [task('A', 5), task('B', 5)]);
    expect(autoAllocate(input(two, { priority: [two.tasks[1].id] })).blocks[0].taskId).toBe(two.tasks[1].id);
  });
  it('gives production its hours before two smaller internal jobs, unless those are prioritised', () => {
    const prod = task('Prod', 8), x = task('X', 4, { stage: 'internal' }), y = task('Y', 4, { stage: 'internal' });
    const board = boardOf([member('an')], [prod, x, y]);
    expect(autoAllocate(input(board)).blocks.map(b => b.taskId)).toEqual([prod.id]);
    expect(autoAllocate(input(board, { priority: [x.id, y.id] })).blocks.map(b => b.taskId).sort()).toEqual([x.id, y.id].sort());
  });
  it('rejects invalid weights and windows, and explains an empty team', () => {
    const board = boardOf(team, [task('A', 2)]);
    expect(autoAllocate(input(board, {}, { weights: { S: 0, G: 0, T: 0, W: 0 } })).error).toBeTruthy();
    expect(autoAllocate(input(board, {}, { to: day_(-1) })).error).toBeTruthy();
    const nobody = autoAllocate(input(board, { excludedMembers: ['an', 'binh'] }));
    expect(nobody.tasks[0]).toMatchObject({ status: 'unscheduled', why: 'constraint' });
  });
});

describe('saving', () => {
  const a = task('A', 5), b = task('B', 5);
  const board = boardOf([member('an')], [a, b], [MON, day_(1)]);
  const plan = autoAllocate(input(board));
  const ids = saveable(board, plan, [a.id, b.id]);
  const writes = draftWrites(board, plan, ids, 'p1', {});
  const saved = { ...board, bookings: writes.map(w => w.data as Booking) };
  it('writes new private drafts with plan ids, and refuses a second save', () => {
    expect(writes.every(w => w.col === 'plannerBookings' && w.id.startsWith('auto-p1-'))).toBe(true);
    expect(saved.bookings.every(x => x.state === 'draft' && !x.visible)).toBe(true);
    expect(() => draftWrites(saved, plan, ids, 'p1', {})).toThrow('already saved');
  });
  it('checks each block on top of the earlier ones, so nothing is overbooked', () => {
    const taken = { ...board, bookings: [booking('x', 'an', MON, 8), booking('y', 'an', day_(1), 4)] };
    expect(() => draftWrites(taken, plan, ids, 'p2', {})).toThrow();
  });
  it('undo removes only the drafts nobody has touched', () => {
    const undo = { label: 'auto', partial: true, expect: writes, writes: writes.map(w => ({ ...w, data: null })) };
    const touched = { ...saved, bookings: saved.bookings.map((x, i) => (i ? x : { ...x, state: 'approved' as const })) };
    expect(undoWrites(undo)(touched).map(w => w.id)).toEqual(writes.slice(1).map(w => w.id));
    expect(() => undoWrites({ ...undo, partial: false })(touched)).toThrow('Nothing was undone');
  });
  it('a preflight counts engineer hours once and lists what is missing', () => {
    const c = task('Saga', 6), m = task('Saga', 3, { stage: 'mix' });
    const p = preflight(boardOf([member('eng', 'audio_engineer')], [c, m]), [c.id], MON, defaultPolicy(MON));
    expect(p).toMatchObject({ demand: 360, free: 480, unselectedMix: [m.id], unlinkedMix: 0 });
  });
});

// 30 Creative + 30 Mix, 9 people (2 engineers), 15 working days. Fictional.
export const batch = () => {
  const dates = workdays(15);
  const members = [...Array.from({ length: 7 }, (_, i) => member(`editor${i + 1}`)), member('eng1', 'audio_engineer'), member('eng2', 'audio_engineer')];
  const tasks = Array.from({ length: 30 }, (_, i) => {
    const due = dates[4 + (i % 11)];
    return [task(`Show ${i + 1}`, 4 + (i % 4) * 2, { due }), task(`Show ${i + 1}`, 2 + (i % 2), { stage: 'mix', due })];
  }).flat();
  const board = boardOf(members, tasks, dates, { bookings: [booking('b1', 'editor1', MON, 6), booking('b2', 'eng1', day_(1), 4, { stage: 'mix', state: 'verified', locked: true })] });
  const titles = tasks.filter(t => t.stage === 'creative').map(t => t.titleId);
  const lib = library(members.flatMap((m, i) => titles.filter((_, j) => j % 9 === i).map(t => credit(m.id, t))), titles);
  return { board, lib, evals: members.map((m, i) => rated(m.id, (['B', 'A', 'S'] as const)[i % 3])), end: dates[14] };
};

describe('benchmark', () => {
  it('30 Creative + 30 Mix, 9 people, 15 working days', () => {
    const { board, lib, evals, end } = batch();
    const started = performance.now();
    const run = solve(input(board, { library: lib, evaluations: evals }, { to: end, leadDays: 1 }));
    let step = run.next(), progress = 0;
    while (!step.done) { progress++; step = run.next(); }
    const plan = step.value, ms = performance.now() - started;
    console.log(`benchmark: ${ms.toFixed(0)}ms · beam ${plan.bounds.beam} · ${plan.bounds.units} units · ${plan.bounds.states} states · ${plan.metrics.covered}/${plan.metrics.tasks} tasks · ${plan.metrics.remainingMinutes / 60}h unplaced · ${plan.blocks.length} blocks`);
    expect(progress).toBe(plan.bounds.units);
    expect(plan.metrics.tasks).toBe(60);
    // No double booking, nothing past a deadline, nothing beyond the estimate, locked work untouched.
    for (const p of board.people) for (const d of board.days.map(x => x.date)) {
      const load = [...board.bookings, ...plan.blocks].filter(x => x.memberId === p.id && x.date === d).reduce((s, x) => s + x.minutes, 0);
      expect(load).toBeLessThanOrEqual(480);
    }
    for (const b of plan.blocks) expect(b.date < board.tasks.find(t => t.id === b.taskId)!.due).toBe(true);
    for (const t of board.tasks) expect(plan.blocks.filter(b => b.taskId === t.id).reduce((s, b) => s + b.minutes, 0)).toBeLessThanOrEqual(remaining(board, t));
    for (const m of board.tasks.filter(t => t.stage === 'mix')) {
      const mixDays = plan.blocks.filter(b => b.taskId === m.id).map(b => b.date).sort();
      const creative = plan.blocks.filter(b => b.taskId === m.id.replace(/mix$/, 'creative')).map(b => b.date).sort();
      if (mixDays.length) expect(creative[creative.length - 1] < mixDays[0]).toBe(true);
    }
    const chosen = saveable(board, plan, board.tasks.map(t => t.id));
    expect(draftWrites(board, plan, chosen, 'bench', {}).length).toBeLessThanOrEqual(450);
  });

  it('same batch with 3h working days: leaves a visible shortfall, in bounded time', () => {
    const { board, lib, evals, end } = batch();
    const tight = { ...board, days: board.days.map(d => ({ ...d, capacityMinutes: 180 })), bookings: [] };
    const started = performance.now();
    const plan = autoAllocate(input(tight, { library: lib, evaluations: evals }, { to: end, leadDays: 1 }));
    console.log(`benchmark tight: ${(performance.now() - started).toFixed(0)}ms · ${plan.bounds.states} states · ${plan.metrics.covered}/${plan.metrics.tasks} tasks · ${plan.metrics.remainingMinutes / 60}h unplaced (mix ${plan.metrics.mixShortfall / 60}h)`);
    expect(plan.metrics.covered).toBeLessThan(60);
    expect(plan.tasks.filter(t => t.status !== 'covered').every(t => t.why && t.blockers.length)).toBe(true);
  });
});
