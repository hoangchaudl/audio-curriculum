import { describe, expect, it } from 'vitest';
import { Board, Deliverable, allocate, dayLoad, effectiveDue, makeTask, planningPeople, withFinalDue } from './model';
import { needsPlan } from './allocation';
import { forecast } from './forecast';
import { closeDeliverable, createsCycle, health, latest, listDeliverables, saveDeliverable, suggest } from './deliverables';

const TODAY = '2026-12-28';
const people = planningPeople(['an', 'lan'].map(n => ({ id: n, email: n, name: n, role: 'member' as const, title: n === 'lan' ? 'audio_engineer' as const : 'sound_designer' as const, active: true })), []);
const doc = (id: string, extra: Partial<Deliverable> = {}): Deliverable => ({
  id, titleId: 'fog', title: 'Fog', label: 'E68', milestone: 'C R1', due: '2026-12-31', dueTime: '', ownerId: '', priority: '', delivered: '', cancelled: false,
  prerequisiteId: '', blocker: '', notes: '', link: '', ...extra,
});
const task = (deliverableId: string, hours: number, category = 'SFX', stage: 'creative' | 'mix' = 'creative', due = '2026-12-31') =>
  makeTask({ title: 'Fog', kind: 'episode', label: 'E68', stage, estimatedMinutes: hours * 60, due, deliverableId, category });
const book = (b: Board, taskId: string, memberId: string, date: string, hours: number) => {
  const [w] = allocate(b, { taskId, memberId, date, minutes: hours * 60, role: 'primary' }, 'test');
  return { ...b, bookings: [...b.bookings, w.data as Board['bookings'][number]] };
};
const board = (p: Partial<Board> = {}): Board => ({ tasks: [], bookings: [], days: [], people, ...p });
const only = (b: Board) => health(b, listDeliverables(b)[0], TODAY);

describe('deliverables', () => {
  it('shows legacy tasks as a deliverable without any document', () => {
    const [item] = listDeliverables(board({ tasks: [task('d', 4), task('d', 2, '', 'mix', '2027-01-04')] }));
    expect(item).toMatchObject({ id: 'd', due: '2027-01-04', stored: false });
    expect(item.tasks).toHaveLength(2);
  });
  it('reports a 2 hour shortfall, suggests the same person, and clears once applied', () => {
    let b = board({ tasks: [task('d', 6)] });
    b = book(b, b.tasks[0].id, 'an', '2026-12-30', 4);
    expect(only(b)).toMatchObject({ key: 'allocate', missing: 120 });
    const s = suggest(b, listDeliverables(b)[0], TODAY)!;
    expect(s).toMatchObject({ memberId: 'an', minutes: 120 });
    expect(only(book(b, s.taskId, s.memberId, s.date, 2))).toMatchObject({ key: 'ontrack', missing: 0 });
  });
  it('counts past bookings as done, the same on the board, Forecast and Auto Allocate', () => {
    let b = board({ tasks: [task('d', 8)] });
    b = book(b, b.tasks[0].id, 'an', '2026-12-24', 4); // worked, never logged in the Hub
    b = book(b, b.tasks[0].id, 'an', '2026-12-30', 4);
    expect(only(b)).toMatchObject({ key: 'ontrack', missing: 0 });
    expect(forecast(b, [], TODAY, { weeks: 1, calibrate: false, reservePercent: 0 }).demand[0]).toMatchObject({ remaining: 240, extra: 0 });
    expect(needsPlan(b, b.tasks[0])).toBe(false);
    // Logged and past-booked are the same work, so only the larger one counts.
    const logged = { ...b, tasks: [{ ...b.tasks[0], actualMinutes: 180 }] };
    expect(only(logged).missing).toBe(0);
    // A Lead's "Hours still needed" still wins over the assumption.
    expect(only({ ...b, tasks: [{ ...b.tasks[0], etcMinutes: 360 }] }).missing).toBe(120);
  });
  it('judges each task by its own deadline, so a Mix due on [F] is not late at the review date', () => {
    let b = board({ tasks: [task('d', 4), { ...task('d', 2, '', 'mix'), finalDue: '2027-01-12' }], deliverables: [doc('d', { due: '2027-01-05' })] });
    b = book(b, b.tasks[0].id, 'an', '2026-12-30', 4);
    // Still to book: the Mix has until the [F] date.
    expect(only(b)).toMatchObject({ key: 'allocate', missing: 120 });
    expect(only(book(b, b.tasks[1].id, 'lan', '2027-01-08', 2))).toMatchObject({ key: 'ontrack', missing: 0, reasons: [] });
    expect(only(book(b, b.tasks[1].id, 'lan', '2027-01-13', 2))).toMatchObject({ key: 'risk', missing: 120 });
    // A task whose own deadline has passed with hours missing is a risk, though the deliverable is not yet due.
    const early = board({ tasks: [{ ...task('d', 4), trackerDue: '2026-12-24' }, task('d', 2, 'QC')], deliverables: [doc('d')] });
    expect(only(early).key).toBe('risk');
  });
  it('does not count hours after the deadline, and keeps bookings when the deadline moves', () => {
    let b = board({ tasks: [task('d', 4)], deliverables: [doc('d')] });
    b = book(b, b.tasks[0].id, 'an', '2026-12-30', 4);
    const writes = saveDeliverable(b, doc('d', { due: '2026-12-29' }));
    expect(writes.map(w => w.col)).toEqual(['plannerDeliverables', 'plannerTasks']);
    const moved = board({ tasks: [writes[1].data as Board['tasks'][number]], bookings: b.bookings, deliverables: [writes[0].data as Deliverable] });
    expect(only(moved)).toMatchObject({ key: 'risk', missing: 240 });
  });
  it('saving an old dialog keeps what others changed meanwhile', () => {
    const opened = doc('d');
    const now = board({ tasks: [task('d', 4)], deliverables: [doc('d', { blocker: 'No picture', delivered: TODAY })] });
    expect(latest(now, opened, { ...opened, notes: 'mine' })).toMatchObject({ blocker: 'No picture', delivered: TODAY, notes: 'mine' });
    expect(() => latest(board(), opened, opened)).toThrow('removed');
  });
  it('gives a hand-made deliverable the title id its tasks get', () => {
    const d = doc('n', { titleId: '', title: 'New One' });
    expect((saveDeliverable(board(), d)[0].data as Deliverable).titleId).toBe('new-one');
    expect(listDeliverables(board({ deliverables: [d] }))[0].titleId).toBe('new-one');
  });
  it('separates blocked from short of capacity, and refuses loops', () => {
    const b = board({ tasks: [task('a', 4), task('b', 2, 'QC')], deliverables: [doc('a'), doc('b', { prerequisiteId: 'a', milestone: 'F' })] });
    const all = listDeliverables(b);
    expect(health(b, all.find(x => x.id === 'b')!, TODAY, all).key).toBe('blocked');
    expect(only(board({ tasks: [task('a', 4)], deliverables: [doc('a', { blocker: 'Waiting for framelock' })] })).key).toBe('blocked');
    expect(createsCycle(all, 'a', 'b')).toBe(true);
    expect(() => saveDeliverable(b, doc('a', { prerequisiteId: 'b' }))).toThrow('loop');
  });
  it('handles unestimated, overdue and delivered; a holiday removes the day', () => {
    expect(only(board({ deliverables: [doc('x')] })).key).toBe('unestimated');
    expect(only(board({ deliverables: [doc('x', { due: '2026-12-24' })] })).key).toBe('overdue');
    const b = board({ tasks: [task('d', 4)], deliverables: [doc('d')] });
    const writes = closeDeliverable(b, listDeliverables(b)[0], { delivered: TODAY }, TODAY);
    expect((writes[1].data as Board['tasks'][number]).completedAt).toBe(TODAY);
    const holiday = board({ days: [{ id: 'an_2027-01-01', memberId: 'an', date: '2027-01-01', capacityMinutes: 0, ptoMinutes: 0, meetingMinutes: 0, wfh: false }] });
    expect(dayLoad(holiday, people.find(p => p.id === 'an')!, '2027-01-01').capacity).toBe(0);
  });
});

describe('mix due date from [F]', () => {
  const mix = makeTask({ title: 'Fog', kind: 'trailer', label: '10', stage: 'mix', estimatedMinutes: 120, deliverableId: 'm' });
  const final = doc('cal.f', { title: 'Fog', label: 'E10', milestone: 'F', due: '2027-01-08' });
  const due = (t: typeof mix, d: Deliverable[]) => effectiveDue(withFinalDue([t], d)[0]);
  it('takes the [F] date of the same title and episode', () => {
    expect(due(mix, [final])).toBe('2027-01-08');
    expect(due({ ...mix, due: '2026-12-30' }, [final])).toBe('2027-01-08');
    expect(due(mix, [{ ...final, label: 'E11' }])).toBe('');
    expect(due({ ...mix, stage: 'creative' }, [final])).toBe('');
  });
  it('covers each episode of a combined [F], earliest first', () => {
    const at = (label: string, d: Deliverable[]) => due({ ...mix, label }, d);
    for (const label of ['4-5-6', 'E4 -6', '4&5, 6']) for (const e of ['4', '5', '6']) expect(at(e, [{ ...final, label }])).toBe('2027-01-08');
    expect(at('7', [{ ...final, label: '4-5-6' }])).toBe('');
    expect(at('5', [{ ...final, label: '4-5-6' }, { ...final, label: '5', due: '2027-01-05' }])).toBe('2027-01-05');
  });
  it('accepts the shortened title the calendar writes, unless it fits two titles', () => {
    const at = (title: string, finals: string[]) => due({ ...mix, title }, finals.map((f, i) => ({ ...final, id: `cal.${i}`, title: f, due: `2027-01-0${i + 1}` })));
    expect(at('Teenage Mercenary', ['Teenage Mer'])).toBe('2027-01-01');
    expect(at('Scale Hunters', ['Scale Hunter'])).toBe('2027-01-01');
    expect(at('Teenage Mercenary', ['Teenage Mer', 'Teenage Mercenary'])).toBe('2027-01-02');
    expect(at('Teenage Mercenary', ['Teenage Mer', 'Teenage Merc'])).toBe('');
    expect(at('Teenage Mercenary', ['Teenage Me', 'Teen'])).toBe('');
    expect(at('Fogland', ['Fog'])).toBe('');
  });
  it('keeps a hand-set or Tracker date, and drops a stale [F] date', () => {
    expect(due({ ...mix, due: '2027-01-02', dueReason: 'moved' }, [final])).toBe('2027-01-02');
    expect(due({ ...mix, trackerDue: '2027-01-03' }, [final])).toBe('2027-01-03');
    expect(due({ ...mix, finalDue: '2027-01-08' }, [{ ...final, cancelled: true }])).toBe('');
  });
});

describe('paused deliverables', () => {
  it('shows Paused instead of Overdue, gets no suggestion, resumes, and delivering clears it', () => {
    const b = board({ tasks: [task('d', 4)], deliverables: [doc('d', { due: '2026-12-24', paused: true })] });
    expect(only(b).key).toBe('paused');
    expect(suggest(b, listDeliverables(b)[0], TODAY)).toBeNull();
    expect(only({ ...b, deliverables: [doc('d', { due: '2026-12-24', paused: false })] }).key).toBe('overdue');
    const [w] = closeDeliverable(b, listDeliverables(b)[0], { delivered: TODAY }, TODAY);
    expect(w.data).toMatchObject({ delivered: TODAY, paused: false });
  });
});
