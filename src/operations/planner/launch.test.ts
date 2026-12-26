import { describe, expect, it } from 'vitest';
import { Board, Deliverable, Task, makeTask } from './model';
import { LaunchEvent, applyLaunch, parseEvent, planLaunch } from './launch';

const range = { from: '2026-12-01', to: '2027-03-01' };
const event = (summary: string, date = '2026-12-31', id = 'a'): LaunchEvent => ({ id, summary, date, time: '', link: '' });
const board = (p: Partial<Board> = {}): Board => ({ tasks: [], bookings: [], days: [], people: [], ...p });
const applied = (b: Board, events: LaunchEvent[]) => {
  const writes = applyLaunch(b, planLaunch(b, events, range).changes, '2026-12-28');
  return board({
    deliverables: writes.filter(w => w.col === 'plannerDeliverables').map(w => w.data as Deliverable),
    tasks: writes.filter(w => w.col === 'plannerTasks').map(w => w.data as Task),
  });
};

describe('launch calendar', () => {
  it('splits stage, title and episodes; ignores events without a stage', () => {
    const parts = (s: string) => { const p = parseEvent(event(s)); return p && [p.milestone, p.title, p.label]; };
    expect(parts('[C R1] Fog Land E65')).toEqual(['C R1', 'Fog Land', 'E65']);
    expect(parts('[int C R2] Shepherd Short 1-2-3')).toEqual(['int C R2', 'Shepherd Short', '1-2-3']);
    expect(parts('[F] Uno E126 -137')).toEqual(['F', 'Uno', 'E126 -137']);
    expect(parts('[C R1] Stupid Cupid 3 & 6')).toEqual(['C R1', 'Stupid Cupid', '3 & 6']);
    expect(parts('Team lunch')).toBeNull();
  });
  it('adds once, then updates the same deliverable and keeps what was typed in the app', () => {
    let b = applied(board(), [event('[C R1] Fog Land E65')]);
    expect(planLaunch(b, [event('[C R1] Fog Land E65')], range).changes).toEqual([]);
    b = { ...b, deliverables: [{ ...b.deliverables![0], notes: 'keep', ownerId: 'an' }], tasks: [makeTask({ title: 'Fog Land', kind: 'episode', label: 'E65', stage: 'creative', estimatedMinutes: 60, due: '2026-12-31', deliverableId: 'cal.a' })] };
    const moved = [event('[C R1] Fogland E65', '2027-01-04')];
    expect(planLaunch(b, moved, range).changes.map(c => c.kind)).toEqual(['changed']);
    const after = applied(b, moved);
    expect(after.deliverables).toMatchObject([{ id: 'cal.a', title: 'Fogland', due: '2027-01-04', notes: 'keep', ownerId: 'an' }]);
    expect(after.tasks).toMatchObject([{ title: 'Fogland', due: '2027-01-04' }]);
  });
  it('flags removed events and hand-made twins, and an empty read removes nothing', () => {
    const b = applied(board(), [event('[C R1] Fog Land E65')]);
    expect(planLaunch(b, [event('[F] Other E1', '2026-12-31', 'z')], range).changes.map(c => c.kind).sort()).toEqual(['new', 'removed']);
    expect(planLaunch(b, [], range).changes).toEqual([]);
    const hand = { ...b.deliverables![0], id: 'fog-land.e65.c-r1' };
    expect(planLaunch(board({ deliverables: [hand] }), [event('[C R1] Fog Land E65')], range).changes[0].kind).toBe('duplicate');
  });
});
