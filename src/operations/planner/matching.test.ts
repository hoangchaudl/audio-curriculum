import { describe, expect, it } from 'vitest';
import { MASTERY_CRITERIA, OpsEvaluation, OpsMember, emptyEvaluation } from '../model';
import { Credit, Library, blankTitle } from './library';
import { Board, Booking, Day, NewTask, addDays, allocateDays, checkDays, makeTask, planningPeople } from './model';
import { MatchRequest, SKILL_PRESETS, STRATEGY_WEIGHTS, match, normalize, presetsFor, skillWeightsFor, taskSkillWeights } from './matching';

const TODAY = '2026-12-28'; // Monday
const FRI = '2027-01-01';
const member = (id: string, title: OpsMember['title'] = 'sound_designer', name = id): OpsMember => ({ id, email: id, name, role: 'member', title, active: true });
const day = (memberId: string, date: string, extra: Partial<Day> = {}): Day => ({ id: `${memberId}_${date}`, memberId, date, capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 0, wfh: false, ...extra });
const week = (ids: string[]) => ids.flatMap(id => [0, 1, 2, 3, 4].map(i => day(id, addDays(TODAY, i))));
const newTask = (extra: Partial<NewTask> & { hours?: number; assetsReady?: boolean } = {}) => {
  const { hours = 6, assetsReady = true, ...rest } = extra;
  return { ...makeTask({ title: 'Saga', kind: 'trailer', label: 'T1', stage: 'creative', estimatedMinutes: hours * 60, due: FRI, ...rest }), assetsReady };
};
const booking = (id: string, memberId: string, date: string, hours: number, extra: Partial<Booking> = {}): Booking => ({
  id, taskId: 'other', title: 'Other', label: '', stage: 'creative', scope: 'production', memberId, date, minutes: hours * 60,
  role: 'primary', source: 'hub', state: 'draft', removal: '', locked: false, visible: false, externalId: '', ...extra,
});
const boardOf = (members: OpsMember[], extra: Partial<Board> = {}): Board => ({
  tasks: [newTask()], bookings: [], days: week(members.map(m => m.id)), people: planningPeople(members, []), ...extra,
});
const credit = (memberId: string, titleId: string, extra: Partial<Credit> = {}): Credit => ({
  id: `${memberId}.${titleId}.${Math.random()}`, memberId, memberName: memberId, titleId, role: 'creative', status: 'done', formats: ['trailer'],
  scope: '', note: '', archived: false, edited: false, src: null, v: 1, ...extra,
});
const title = (id: string, genreTags: string[], extra = {}) => ({ ...blankTitle(id, id === 'saga' ? 'Saga' : id), genreTags, ...extra });
const lib = (credits: Credit[] = [], titles = [title('saga', ['Action'])]): Library => ({ titles, credits, mapping: { members: {}, titles: {} } });
const rated = (id: string, tier: 'B' | 'A' | 'S' | 'C', only?: string[]): OpsEvaluation => ({
  ...emptyEvaluation(id),
  mastery: Object.fromEntries(MASTERY_CRITERIA.map(c => [c.id, !only || only.includes(c.id) ? tier : 'not_observed'])),
});
const run = (board: Board, extra: Partial<MatchRequest> = {}) => match({
  board, taskId: board.tasks[0].id, today: TODAY, library: lib(), evaluations: [], strategy: STRATEGY_WEIGHTS.balanced,
  skillWeights: SKILL_PRESETS.general, ...extra,
});
const of = (r: ReturnType<typeof match>, id: string) => r.candidates.find(c => c.person.id === id)!;
const text = (c: ReturnType<typeof of>) => [...c.problems, ...c.warnings].map(m => m[0]).join(' | ');

describe('score', () => {
  const titles = [title('saga', ['Action', 'Comedy']), ...['a', 'b', 'c'].map(x => title(x, ['Action']))];
  const credits = ['saga', 'a', 'b', 'c'].map(t => credit('an', t));
  it('Balanced S80 G50 T100 W40 = 66.0', () => {
    const board = boardOf([member('an')], { tasks: [newTask({ hours: 24 })] });
    const c = of(run(board, { library: lib(credits, titles), evaluations: [rated('an', 'A')] }), 'an');
    expect(c.values).toEqual({ S: 80, G: 50, T: 100, W: 40 });
    expect(c.score!.toFixed(1)).toBe('66.0');
  });
  it('counts a title once, never the current one, and ignores aliases, unreviewed credits and other names', () => {
    const many = [
      ...credits, credit('an', 'a'), credit('an', 'a', { formats: ['episode'] }),
      credit('an', 'b', { src: { needsReview: true } as Credit['src'] }),
      credit('', 'c', { memberName: 'an' }),
    ];
    const c = of(run(boardOf([member('an')]), { library: lib(many, titles) }), 'an');
    expect(c.genreTitles).toEqual([{ genre: 'Action', titles: ['a', 'b', 'c'] }, { genre: 'Comedy', titles: [] }]);
  });
  it('same role in another format is 60; a different role is 0; unknown role alone is unknown; no history is unknown', () => {
    const value = (c: Credit[]) => of(run(boardOf([member('an')]), { library: lib(c) }), 'an').values.T;
    expect(value([credit('an', 'saga', { formats: ['episode'] })])).toBe(60);
    expect(value([credit('an', 'saga', { role: 'mix' })])).toBe(0);
    expect(value([credit('an', 'saga', { role: '' })])).toBe(null);
    expect(value([])).toBe(null);
  });
  it('treats not_observed and absent as unknown and drops S when everyone is sparse', () => {
    const r = run(boardOf([member('an'), member('binh')]), { evaluations: [rated('an', 'A', ['A1'])] });
    expect(of(r, 'an').skill!.coverage).toBeCloseTo(0.15);
    expect(of(r, 'binh').skill!.coverage).toBe(0);
    expect(r.candidates.every(c => c.group === 'suggested' && c.values.S === null)).toBe(true);
    expect(r.omitted.editor[0][0]).toContain('Skills not measured');
  });
  it('moves low coverage to review when others have enough, and compares on shared criteria only', () => {
    const ids = ['A1', 'A2', 'B1', 'B2', 'B3'];
    const r = run(boardOf([member('an'), member('binh'), member('cuong')]), { evaluations: [rated('an', 'A'), rated('binh', 'B', ids), rated('cuong', 'S', ['A1'])] });
    expect(of(r, 'cuong').group).toBe('review');
    expect(of(r, 'cuong').score).toBe(null);
    expect([of(r, 'an').values.S, of(r, 'binh').values.S]).toEqual([80, 60]);
  });
  it('omits history for the whole comparison when one person has none', () => {
    const r = run(boardOf([member('an'), member('binh')]), { library: lib([credit('an', 'saga')]) });
    expect(of(r, 'an').used).toEqual(['W']);
  });
  it('shows ties and orders them by finish then id', () => {
    const r = run(boardOf([member('binh'), member('an')]));
    expect(r.candidates.map(c => [c.person.id, c.tied])).toEqual([['an', true], ['binh', true]]);
  });
  it('changes order with the strategy and with a custom weight', () => {
    const board = boardOf([member('an'), member('binh')], { bookings: [booking('x', 'an', TODAY, 8), booking('y', 'an', addDays(TODAY, 1), 8)] });
    const evaluations = [rated('an', 'S'), rated('binh', 'C')];
    const first = (strategy = STRATEGY_WEIGHTS.creative) => run(board, { evaluations, strategy }).candidates[0].person.id;
    expect(first()).toBe('an');
    expect(first({ S: 0, G: 0, T: 0, W: 1 })).toBe('binh');
    expect(run(board, { evaluations, strategy: { S: 0, G: 0, T: 0, W: 0 } }).candidates.every(c => c.score === null)).toBe(true);
  });
  it('changes order when the deadline moves', () => {
    const next = [0, 1, 2, 3, 4].map(i => addDays('2027-01-04', i));
    const days = [...week(['an', 'binh']), ...['an', 'binh'].flatMap(id => next.map(d => day(id, d)))];
    const bookings = [booking('x', 'an', TODAY, 4), ...next.map((d, i) => booking(`n${i}`, 'binh', d, 8))];
    const order = (due: string) => run(boardOf([member('an'), member('binh')], { tasks: [newTask({ due })], days, bookings })).candidates[0].person.id;
    expect(order(FRI)).toBe('binh');
    expect(order('2027-01-08')).toBe('an');
  });
});

describe('feasibility', () => {
  it('keeps an exact fit feasible with W = 0', () => {
    const c = of(run(boardOf([member('an')], { tasks: [newTask({ hours: 40 })] })), 'an');
    expect([c.group, c.values.W, c.covered]).toEqual(['suggested', 0, 2400]);
  });
  it('asks only for what is still unbooked, and excludes the edited booking once', () => {
    const t = newTask();
    const board = boardOf([member('an')], { tasks: [t], bookings: [booking('m', 'an', TODAY, 4, { taskId: t.id })] });
    expect(run(board).need).toBe(120);
    const edit = run(board, { ignoreBooking: 'm' });
    expect([edit.need, of(edit, 'an').confirmedFree]).toEqual([360, 2400]);
  });
  it('counts a mix reservation, meetings, partial PTO and WFH once each', () => {
    const board = boardOf([member('an')], {
      days: [day('an', TODAY, { wfh: true }), day('an', addDays(TODAY, 1), { ptoMinutes: 240, meetingMinutes: 60 })],
      bookings: [booking('mix', 'an', TODAY, 5, { stage: 'mix', locked: true })],
      tasks: [newTask({ due: addDays(TODAY, 1) })],
    });
    const c = of(run(board), 'an');
    expect(c.slots.map(s => s.minutes)).toEqual([180, 180]);
    expect(c.capacity).toBe(480 + 180);
  });
  it('never plans on PTO', () => {
    const board = boardOf([member('an')], { days: week(['an']).map(d => (d.date === TODAY ? { ...d, ptoMinutes: 480 } : d)) });
    expect(of(run(board), 'an').slots[0].date).toBe(addDays(TODAY, 1));
  });
  it('sends an unconfirmed day with a booking to review, not to confirmed free time', () => {
    const board = boardOf([member('an')], { days: [], bookings: [booking('x', 'an', TODAY, 2)] });
    const c = of(run(board), 'an');
    expect([c.group, c.confirmedFree, c.score]).toEqual(['review', 0, null]);
    expect(text(c)).toContain('unconfirmed days');
  });
  it('reports the shortfall and no score when nobody fits', () => {
    const c = of(run(boardOf([member('an')], { tasks: [newTask({ hours: 48 })] })), 'an');
    expect([c.group, c.covered, c.score, c.finish]).toEqual(['unavailable', 2400, null, '']);
    expect(c.problems[0]).toEqual(['Short {hours} before {date}: needs a second person (split support)', { hours: '8h', date: FRI }]);
  });
  it('gives no suggestion when overdue, undated, unestimated or fully booked, and simulates only with a horizon', () => {
    const b = (t: ReturnType<typeof newTask>, extra: Partial<Board> = {}) => boardOf([member('an')], { tasks: [t], ...extra });
    expect(run(b(newTask({ due: '2026-12-01' }))).blocker![0]).toContain('passed');
    expect(run(b(newTask({ due: '' }))).blocker![0]).toContain('no due date');
    expect(run(b(newTask({ hours: 0 }))).blocker![0]).toContain('no estimate');
    const t = newTask();
    expect(run(b(t, { bookings: [booking('m', 'an', TODAY, 6, { taskId: t.id })] })).blocker![0]).toContain('No remaining work');
    const sim = run(b(newTask({ due: '' })), { horizon: FRI });
    expect([sim.blocker, sim.conditions[0][0].startsWith('Manual simulation')]).toEqual([null, true]);
  });
  it('respects a Tracker override of the due date', () => {
    expect(run(boardOf([member('an')], { tasks: [{ ...newTask(), trackerDue: TODAY }] })).end).toBe(TODAY);
  });
  it('flags a Tracker conflict and stale data', () => {
    const board = boardOf([member('an')], { bookings: [booking('x', 'an', TODAY, 1)] });
    const r = run(board, { conflictIds: new Set(['x']), staleData: true });
    expect(of(r, 'an').group).toBe('review');
    expect(r.conditions[0][0]).toContain('Tracker data');
  });
  it('holds a late handoff as tentative and starts after the last Creative day', () => {
    const creative = newTask();
    const mix = newTask({ stage: 'mix', hours: 3 });
    const board = boardOf([member('e', 'audio_engineer')], { tasks: [mix, creative], bookings: [booking('c', 'x', addDays(TODAY, 1), 2, { taskId: creative.id })] });
    const r = run(board);
    expect(r.start).toBe(addDays(TODAY, 2));
    expect(r.conditions.map(c => c[0]).join()).toContain('tentative');
    expect(of(r, 'e').values.S).toBe(null);
  });
});

describe('engineers', () => {
  const team = [member('an'), member('tu', 'audio_engineer'), member('duy', 'audio_engineer')];
  it('only engineers take Mix, on workload alone', () => {
    const r = run(boardOf(team, { tasks: [newTask({ stage: 'mix' })] }));
    expect(of(r, 'an').group).toBe('unavailable');
    expect(of(r, 'tu').used).toEqual(['W']);
    expect(of(r, 'tu').tradeoff).toBe(null);
  });
  it('both engineers appear for Creative without history, with no genre score', () => {
    const r = run(boardOf(team), { library: lib([credit('an', 'saga')]), evaluations: ['an', 'tu', 'duy'].map(id => rated(id, 'A')) });
    for (const id of ['tu', 'duy']) expect([of(r, id).pool, of(r, id).group, of(r, id).values.G]).toEqual(['engineer', 'suggested', null]);
    expect(of(r, 'an').used).toContain('G');
  });
  it('moves Creative to review when it would starve unbooked Mix, without counting booked mix twice', () => {
    const mix = newTask({ title: 'Other', stage: 'mix', hours: 76, due: FRI });
    const tasks = [newTask(), mix];
    const short = run(boardOf(team, { tasks }));
    expect(of(short, 'tu').group).toBe('review');
    expect(of(short, 'an').group).toBe('suggested');
    // 40h of it booked: 36h left against 40h of free engineer time, minus 6h of Creative.
    const half = [0, 1, 2, 3, 4].map(i => booking(`m${i}`, 'duy', addDays(TODAY, i), 8, { taskId: mix.id, stage: 'mix' }));
    expect(of(run(boardOf(team, { tasks, bookings: half })), 'tu').group).toBe('review');
    const small = [newTask(), newTask({ title: 'Other', stage: 'mix', hours: 60 })];
    expect(of(run(boardOf(team, { tasks: small, bookings: half.map(b => ({ ...b, taskId: small[1].id })) })), 'tu').group).toBe('suggested');
  });
  it('never merges similar names', () => {
    const board = boardOf([member('le', 'audio_engineer', 'Lê Anh Tú')]);
    const c = of(run(board, { library: lib([credit('', 'saga', { memberName: 'Trịnh Anh Tú' })]) }), 'le');
    expect(c.sameTitle).toEqual([]);
  });
});

describe('drafting a suggested plan', () => {
  const t = newTask();
  const board = boardOf([member('an')], { tasks: [t] });
  const slot = (date: string, hours: number) => ({ taskId: t.id, memberId: 'an', date, minutes: hours * 60, role: 'primary' as const });
  it('writes every day in one batch', () => {
    expect(allocateDays(board, [slot(TODAY, 4), slot(addDays(TODAY, 1), 2)]).length).toBe(2);
  });
  it('writes nothing when a later day is over the estimate or the day is full', () => {
    expect(() => allocateDays(board, [slot(TODAY, 4), slot(addDays(TODAY, 1), 4)])).toThrow('More than the task estimate.');
    expect(checkDays(board, [slot(TODAY, 4), slot(TODAY, 2)]).errors).toEqual([]);
    expect(checkDays({ ...board, days: [day('an', TODAY, { meetingMinutes: 180 })] }, [slot(TODAY, 4), slot(TODAY, 2)]).errors).toContain('Not enough free hours that day.');
  });
});

describe('genres and weights', () => {
  it('asks for a revision scope and compares on workload until there is one', () => {
    const revise = newTask({ stage: 'revise' });
    expect(taskSkillWeights(revise, ['Action'], { preset: '', custom: null, scope: '' })).toBe(null);
    expect(taskSkillWeights(revise, [], { preset: '', custom: null, scope: 'music' })!.C1).toBe(50);
    const r = run(boardOf([member('an')], { tasks: [revise] }), { skillWeights: null, library: lib([credit('an', 'saga')]) });
    expect(of(r, 'an').used).toEqual(['W']);
  });
  it('keeps a stale handoff version conditional', () => {
    const creative = { ...newTask(), version: 2, handoffVersion: 1 };
    const board = boardOf([member('e', 'audio_engineer')], { tasks: [newTask({ stage: 'mix', hours: 3 }), creative] });
    expect(run(board).conditions[0]).toEqual(['Creative v{n} is not handed off: hours are a tentative reservation, the final mix cannot start.', { n: 2 }]);
  });
  it('averages unique presets and falls back to General', () => {
    expect(presetsFor(['Thriller', 'Horror'])).toEqual(['thriller']);
    expect(presetsFor(['Slice of life'])).toEqual(['general']);
    expect(skillWeightsFor(presetsFor(['Action', 'Romance'])).A1).toBe(17.5);
  });
  it('rejects negative or empty weights', () => {
    expect(normalize({ a: -1, b: 2 })).toBe(null);
    expect(normalize({ a: 0, b: 0 })).toBe(null);
    expect(normalize({ a: 1, b: 3 })).toEqual({ a: 25, b: 75 });
  });
  it('says the library is unavailable by leaving history unknown', () => {
    const c = of(run(boardOf([member('an')]), { library: null }), 'an');
    expect([c.values.G, c.values.T]).toEqual([null, null]);
  });
});
