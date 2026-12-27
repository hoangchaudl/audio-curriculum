import { describe, expect, it, vi } from 'vitest';
import { Board, Booking, Write, allocate, approve, checkAllocation, makeTask, markEntered, planningPeople, stampBookings } from './model';
vi.mock('../../firebase', () => ({ auth: {}, db: {} }));
const { myTasks } = await import('./MyTasks');

const TODAY = '2026-12-28';
const people = planningPeople([{ id: 'an', email: 'an', name: 'An', role: 'member', title: 'sound_designer', active: true }], []);
const task = { ...makeTask({ title: 'Fog', kind: 'trailer', label: 'T1', stage: 'creative', estimatedMinutes: 480, due: '2026-12-31', category: 'SFX' }), assetsReady: true };
const booking = (id: string, date: string, extra: Partial<Booking> = {}): Booking => ({
  id, taskId: task.id, title: 'Fog', label: 'T1', stage: 'creative', scope: 'production', memberId: 'an', date, minutes: 120,
  role: 'primary', source: 'hub', state: 'verified', removal: '', locked: false, visible: true, externalId: '', ...extra,
});
const board = (bookings: Booking[] = []): Board => ({ tasks: [task], bookings, days: [], people });

describe('handing work over', () => {
  it('pressing approve or entered twice asks once and never steps back', () => {
    const draft = booking('a', TODAY, { state: 'draft', visible: false });
    const [w] = approve(board([draft]), ['a', 'a']);
    const approved = w.data as Booking;
    expect(approve(board([approved]), ['a'])).toEqual([]);
    const entered = markEntered(board([approved]), ['a'])[0].data as Booking;
    expect(markEntered(board([entered]), ['a', 'gone'])).toEqual([]);
    expect(approve(board([booking('v', TODAY)]), ['v'])).toEqual([]);
  });
  it('copies category and deadline onto new bookings, and follows a moved deadline', () => {
    const b = board();
    const made = stampBookings(b, allocate(b, { taskId: task.id, memberId: 'an', date: TODAY, minutes: 60, role: 'primary' }, 'x'));
    expect(made[0].data).toMatchObject({ category: 'SFX', due: '2026-12-31' });
    const moved: Write[] = [{ col: 'plannerTasks', id: task.id, data: { ...task, due: '2027-01-04' } }];
    expect(stampBookings(board([booking('a', TODAY)]), moved)[1]).toMatchObject({ id: 'a', data: { due: '2027-01-04' } });
  });
  it('fills in older bookings on the next write, and a no-op stays a no-op', () => {
    const b = board([booking('old', TODAY)]);
    expect(stampBookings(b, [])).toEqual([]);
    expect(stampBookings(b, [{ col: 'plannerDays', id: 'd', data: {} }])[1]).toMatchObject({ id: 'old', data: { due: '2026-12-31', category: 'SFX' } });
  });
});

describe('one Audio Creative per trailer', () => {
  it('flags a second person in charge, not another day or a helper', () => {
    const b = { ...board([booking('a', TODAY)]), people: planningPeople(['an', 'bo'].map(id => ({ id, email: id, name: id, role: 'member' as const, title: 'sound_designer', active: true })), []) };
    const soft = (memberId: string, role: 'primary' | 'support') => checkAllocation(b, { taskId: task.id, memberId, date: '2026-12-29', minutes: 60, role }).soft.join();
    expect(soft('bo', 'primary')).toContain('another Audio Creative');
    expect(soft('an', 'primary') + soft('bo', 'support')).not.toContain('another Audio Creative');
  });
});

describe('My Tasks', () => {
  it('joins the days of one task and drops a taken-off booking from the hours', () => {
    const [only] = myTasks([booking('b', '2026-12-29'), booking('a', TODAY), booking('c', '2026-12-30', { removal: 'approved' })], TODAY);
    expect(only).toMatchObject({ minutes: 240, next: TODAY, removed: false });
    expect(only.days.map(d => d.id)).toEqual(['a', 'b', 'c']);
    expect(myTasks([booking('c', TODAY, { removal: 'approved' })], TODAY)[0].removed).toBe(true);
  });
});
