// Fictional people and titles only. Week of Monday 2026-12-28.
import { describe, expect, it } from 'vitest';
import { Board, Booking, Day, Stage, Task, TimeLog, addDays, makeTask, planningPeople } from './model';
import { applyScenario, calibration, emptyScenario, forecast } from './forecast';

const MON = '2026-12-28', TUE = '2026-12-29', FRI = '2027-01-01';
const member = (id: string, title: 'sound_designer' | 'audio_engineer') => ({ id, email: id, name: id, role: 'member' as const, title, active: true });
const PEOPLE = planningPeople([member('sd', 'sound_designer'), member('eng', 'audio_engineer')], []);
const day = (memberId: string, date: string, p: Partial<Day> = {}): Day => ({ id: `${memberId}_${date}`, memberId, date, capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 0, wfh: false, ...p });
const weekDays = (memberId: string) => [0, 1, 2, 3, 4].map(i => day(memberId, addDays(MON, i)));
const task = (title: string, stage: Stage, hours: number, due: string, p: Partial<Task> = {}): Task => ({ ...makeTask({ title, kind: 'trailer', label: 'T1', stage, estimatedMinutes: hours * 60, due }), ...p });
const booking = (t: Task, memberId: string, date: string, hours: number, p: Partial<Booking> = {}): Booking => ({
  id: `${t.id}-${memberId}-${date}`, taskId: t.id, title: t.title, label: t.label, stage: t.stage, scope: t.scope, memberId, date, minutes: hours * 60,
  role: 'primary', source: 'hub', state: 'confirmed', removal: '', locked: false, visible: true, externalId: '', ...p,
});
const log = (t: Task, hours: number, p: Partial<TimeLog> = {}): TimeLog => ({ id: `l${t.id}${hours}`, bookingId: 'b', taskId: t.id, memberId: 'sd', title: t.title, label: t.label, stage: t.stage, workDate: MON, minutes: hours * 60, type: 'production', reason: '', blocker: '', ...p });
const board = (p: Partial<Board> = {}): Board => ({ tasks: [], bookings: [], days: [...weekDays('sd'), ...weekDays('eng')], people: PEOPLE, ...p });
const run = (b: Board, logs: TimeLog[] = [], weeks = 1) => forecast(b, logs, MON, { weeks, calibrate: true, reservePercent: 0 });

describe('supply and demand', () => {
  it('does not count booked demand twice: 40h supply, 24h booked, 30h demand gives 6h more and 10h headroom', () => {
    const t = task('Saga', 'creative', 30, FRI);
    const b = board({ people: [PEOPLE[0]], days: weekDays('sd'), tasks: [t], bookings: [0, 1, 2].map(i => booking(t, 'sd', addDays(MON, i), 8)) });
    const f = run(b);
    expect(f.totals).toMatchObject({ capacity: 2400, booked: 1440, extra: 360, short: 0 });
    expect(f.totals.headroom - f.totals.extra).toBe(600);
  });
  it('subtracts logged time once and future reservations once', () => {
    const t = task('Saga', 'creative', 10, FRI);
    const f = run(board({ tasks: [t], bookings: [booking(t, 'sd', TUE, 3)] }), [log(t, 4)]);
    expect(f.demand[0]).toMatchObject({ remaining: 360, reserved: 180, extra: 180 });
  });
  it('counts revision sessions on a Revise task, and only there', () => {
    const r = task('Saga', 'revise', 4, FRI), c = task('Saga', 'creative', 4, FRI);
    const f = run(board({ tasks: [r, c] }), [log(r, 1, { type: 'revision' }), log(c, 1, { type: 'revision' })]);
    expect(f.demand.map(d => d.remaining)).toEqual([180, 240]);
  });
  it('asks for a new estimate instead of assuming completion, and keeps undated work out of the plan', () => {
    const over = task('Over', 'creative', 2, FRI), undated = task('Undated', 'creative', 2, '');
    const f = run(board({ tasks: [over, undated] }), [log(over, 3)]);
    expect(f.demand.map(d => d.bucket)).toEqual(['estimate', 'undated']);
    expect(run(board({ tasks: [{ ...over, etcMinutes: 60 }] }), [log(over, 3)]).demand[0]).toMatchObject({ remaining: 60, bucket: 'window' });
  });
  it('shows a Monday overload even when Friday is free', () => {
    const t = task('Saga', 'creative', 12, MON);
    const f = run(board({ tasks: [t], people: [PEOPLE[0]], days: weekDays('sd') }));
    expect(f.shortages[0]).toMatchObject({ date: MON, minutes: 240 });
    expect(f.risks[0]).toMatchObject({ verdict: 'shortage', missing: 240, fitsBy: TUE });
  });
  it('protects engineers for Mix/Master and starts it after Creative', () => {
    const c = task('Saga', 'creative', 8, FRI), m = task('Saga', 'mix', 8, TUE);
    const f = run(board({ tasks: [c, m] }));
    expect(f.risks).toEqual([]);
    expect(f.stages[0]).toMatchObject({ demand: 480, free: 2400 });
    // Creative and mix due the same day: the mix cannot precede it.
    const late = run(board({ tasks: [task('Saga', 'creative', 8, MON), task('Saga', 'mix', 2, MON)] }));
    expect(late.risks.map(r => [r.demand.task.stage, r.verdict])).toEqual([['mix', 'not-found']]);
  });
  it('separates unknown days and unconfirmed handoffs from shortages', () => {
    const t = task('Saga', 'creative', 4, TUE);
    expect(run(board({ tasks: [t], days: [] })).risks[0].verdict).toBe('unknown');
    const c = task('Saga', 'creative', 4, TUE, { completedAt: MON }), m = task('Saga', 'mix', 2, FRI);
    expect(run(board({ tasks: [c, m] })).risks[0].verdict).toBe('readiness');
  });
  it('leaves excluded people out of totals', () => {
    const people = PEOPLE.map(p => (p.id === 'eng' ? { ...p, excluded: true } : p));
    expect(run(board({ people })).totals.capacity).toBe(2400);
  });
  it('starts at the coming week when asked on a weekend', () => {
    const f = forecast(board(), [], '2026-12-26', { weeks: 1, calibrate: true, reservePercent: 0 });
    expect([f.weeks[0].monday, f.to, f.totals.capacity]).toEqual([MON, '2027-01-03', 4800]);
  });
  it('rolls over the year and carries overdue work in', () => {
    const t = task('Late', 'creative', 2, '2026-12-21');
    const f = run(board({ tasks: [t] }), [], 2);
    expect(f.to).toBe('2027-01-10');
    expect(f.demand[0].bucket).toBe('overdue');
    expect(f.totals.extra).toBe(120);
  });
});

describe('calibration', () => {
  const done = (n: number, actual: number, completedAt = '2026-12-01') => Array.from({ length: n }, (_, i) => {
    const t = task(`Done ${i} ${completedAt}`, 'creative', 4, '', { completedAt });
    return { t, l: log(t, actual, { workDate: completedAt }) };
  });
  it('needs five comparable samples and uses only what was known then', () => {
    const four = done(4, 6), five = done(5, 6), later = done(5, 12, '2027-01-05');
    const ratio = (set: ReturnType<typeof done>, asOf: string) => calibration(set.map(x => x.t), set.map(x => x.l), asOf).ratioFor('creative', 'trailer').ratio;
    expect(ratio(four, MON)).toBe(1);
    expect(ratio(five, MON)).toBe(1.5);
    expect(ratio([...five, ...later], MON)).toBe(1.5);
    const open = task('Next', 'creative', 4, FRI);
    expect(run(board({ tasks: [...five.map(x => x.t), open] }), five.map(x => x.l)).totals.extra).toBe(360);
  });
});

describe('what-if', () => {
  it('adds work, absence and reserve on a copy without touching the board', () => {
    const b = board({ tasks: [task('Saga', 'creative', 4, FRI)] });
    const frozen = JSON.stringify(b);
    const s = { ...emptyScenario(MON), trailers: 15, creativeHours: 6, mixHours: 2, due: FRI, absentId: 'sd', absentFrom: MON, absentDays: 2 };
    const next = run(applyScenario(b, s, MON, '2027-01-03'));
    expect(next.totals.capacity).toBe(run(b).totals.capacity - 960);
    expect(next.totals.extra).toBe(240 + 15 * 480);
    expect(next.shortages.length).toBeGreaterThan(0);
    expect(run(applyScenario(b, { ...emptyScenario(MON), helpers: 2 }, MON, '2027-01-03')).totals.capacity).toBe(run(b).totals.capacity + 4800);
    expect(forecast(b, [], MON, { weeks: 1, calibrate: true, reservePercent: 25 }).totals.headroom).toBe(3600);
    expect(JSON.stringify(b)).toBe(frozen);
  });
});
