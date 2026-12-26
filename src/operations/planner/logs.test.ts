// Actual-time totals. Fake people and titles only.
import { describe, expect, it } from 'vitest';
import { Board, TimeLog, addTasks, dayLoad, loggedMinutes, planningPeople, summariseLogs, taskIdOf, withActuals } from './model';

const board = (): Board => {
  const empty: Board = { tasks: [], bookings: [], days: [], people: planningPeople([
    { id: 'a@x.test', email: 'a@x.test', name: 'A', role: 'member', title: 'sound_designer', active: true },
    { id: 'e@x.test', email: 'e@x.test', name: 'E', role: 'member', title: 'audio_engineer', active: true },
  ], []) };
  const tasks = addTasks(empty, [{ title: 'Fake Saga', kind: 'trailer', label: 'T4', stage: 'creative', estimatedMinutes: 360 }], 120).map(w => w.data as any);
  return { ...empty, tasks };
};
const creative = taskIdOf('fake-saga', 'trailer', 'T4', 'creative'), mix = taskIdOf('fake-saga', 'trailer', 'T4', 'mix');
const log = (id: string, memberId: string, minutes: number, extra: Partial<TimeLog> = {}): TimeLog => ({
  id, bookingId: `b-${memberId}`, taskId: creative, memberId, title: 'Fake Saga', label: 'T4', stage: 'creative',
  workDate: '2026-12-28', minutes, type: 'production', reason: '', blocker: '', ...extra,
});

describe('actual time', () => {
  it('adds each session once, across people, and tells "not logged" apart from 0', () => {
    const b = board();
    expect(withActuals(b.tasks, [])[0].actualMinutes).toBeNull();
    expect(loggedMinutes([])).toBeNull();
    const logs = [log('1', 'a@x.test', 120), log('2', 'b@x.test', 180)];
    expect(withActuals(b.tasks, logs).find(t => t.id === creative)!.actualMinutes).toBe(300);
    logs[1] = { ...logs[1], minutes: 150 };
    expect(withActuals(b.tasks, logs).find(t => t.id === creative)!.actualMinutes).toBe(270);
    expect(withActuals(b.tasks, logs.slice(0, 1)).find(t => t.id === creative)!.actualMinutes).toBe(120);
    expect(summariseLogs(logs, 'task', b.tasks, b.people)).toMatchObject([{ minutes: 270, estimate: 360 }]);
  });

  it('never changes booked capacity', () => {
    const b = board(), a = b.people[0];
    const before = dayLoad(b, a, '2026-12-28');
    b.tasks = withActuals(b.tasks, [log('1', a.id, 600)]);
    expect(dayLoad(b, a, '2026-12-28')).toEqual(before);
  });

  it('totals one engineer across Creative and Mix, by stage, week and revision', () => {
    const b = board();
    const logs = [
      log('1', 'e@x.test', 60),
      log('2', 'e@x.test', 90, { taskId: mix, stage: 'mix', type: 'revision', workDate: '2027-01-04' }),
    ];
    expect(summariseLogs(logs, 'member', b.tasks, b.people)).toMatchObject([{ label: 'E', minutes: 150, revision: 90 }]);
    expect(summariseLogs(logs, 'stage', b.tasks, b.people).map(r => [r.key, r.minutes])).toEqual([['creative', 60], ['mix', 90]]);
    expect(summariseLogs(logs, 'week', b.tasks, b.people).map(r => r.key)).toEqual(['2027-01-04', '2026-12-28']);
  });
});
