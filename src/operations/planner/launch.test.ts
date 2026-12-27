import { describe, expect, it, vi } from 'vitest';
import { Board, Deliverable, Task, makeTask } from './model';
import { LaunchEvent, applyLaunch, parseEvent, planLaunch } from './launch';
import { readPush, runLaunchSync } from '../../../api/launch-sync';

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

describe('daily launch job', () => {
  const run = async (items: object[], stored: object[] = []) => {
    const commits: any[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith(':commit')) { commits.push(JSON.parse(init!.body as string).writes); return Response.json({}); }
      if (url.endsWith('plannerMeta/board')) return Response.json({ fields: { rev: { integerValue: '7' } }, updateTime: 't7' });
      if (url.includes('plannerDeliverables')) return Response.json({ documents: stored });
      return Response.json({});
    });
    const result = await runLaunchSync({
      token: 't', events: readPush({ items })!, firestore: 'http://x/v1/projects/p/databases/d/documents',
      now: () => new Date('2026-12-28T00:00:00Z'),
    });
    vi.unstubAllGlobals();
    return { result, commits };
  };
  const item = (id: string, summary: string) => ({ id, summary, start: { date: '2026-12-31' } });

  it('saves new events under the board version and leaves removals to a person', async () => {
    const gone = { name: 'x/cal.gone', fields: { title: { stringValue: 'Old' }, due: { stringValue: '2026-12-30' } } };
    const { result, commits } = await run([item('a', '[F] Fog Land E65'), item('b', 'Team lunch')], [gone]);
    expect(result).toEqual({ status: 'applied', applied: 1, skipped: 0 });
    const [saved, meta, audit] = commits[0];
    expect(commits[0]).toHaveLength(3);
    expect(saved.update.name).toContain('plannerDeliverables/cal.a');
    expect(meta).toMatchObject({ update: { fields: { rev: { integerValue: '8' } } }, currentDocument: { updateTime: 't7' } });
    expect(audit.update.name).toContain('plannerAudit/launch-');
  });
  it('drops anything odd that is posted to it', () => {
    expect(readPush({})).toBeNull();
    expect(readPush({ items: [null, item('../x', '[F] A E1'), { id: 'b', start: { date: 'soon' } }, item('ok_1', '[F] A E1')] })!.map(e => e.id)).toEqual(['ok_1']);
  });
  it('writes nothing when there is nothing new', async () => {
    const { result, commits } = await run([]);
    expect(result).toMatchObject({ status: 'read', applied: 0 });
    expect(commits).toEqual([]);
  });
});
