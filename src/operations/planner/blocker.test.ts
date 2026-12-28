import { describe, expect, it } from 'vitest';
import { affected, applyOption, cancelDeliverable, clearBlocker, options, reportBlocker, stuck } from './blocker';
import { closeDeliverable, listDeliverables } from './deliverables';
import { Block, Board, Booking, Deliverable, Write, applyWrites, makeTask, planningPeople } from './model';

const TODAY = '2026-12-28'; // Monday
const members = (ids: string[]) => planningPeople(ids.map(id => ({ id, email: id, name: id, role: 'member' as const, title: 'sound_designer', active: true })), []);
const deliverable = (id: string, p: Partial<Deliverable> = {}): Deliverable => ({
  id, titleId: id, title: id, label: 'E1', milestone: '', due: '2027-01-08', dueTime: '', ownerId: '', priority: '', delivered: '', cancelled: false,
  prerequisiteId: '', blocker: '', notes: '', link: '', ...p,
});
const task = (id: string, p = {}) => ({
  ...makeTask({ title: id, kind: 'episode', label: 'E1', stage: 'creative', estimatedMinutes: 480, due: '2027-01-08' }), id, deliverableId: id, assetsReady: true, ...p,
});
const booking = (id: string, taskId: string, date: string, p: Partial<Booking> = {}): Booking => ({
  id, taskId, title: taskId, label: 'E1', stage: 'creative', scope: 'production', memberId: 'an', date, minutes: 240,
  role: 'primary', source: 'hub', state: 'verified', removal: '', locked: false, visible: true, externalId: '', ...p,
});
const block: Block = { taskId: '', source: 'Producer', at: `${TODAY}T01:00:00Z`, by: 'lead', eta: '2026-12-29', status: 'open' };
const board = (p: Partial<Board> = {}): Board => ({
  people: members(['an', 'bo']), days: [], trailers: [], tasks: [task('a'), task('b')],
  bookings: [booking('x', 'a', TODAY)], deliverables: [deliverable('a'), deliverable('b')], ...p,
});
const save = (b: Board, w: Write[]): Board => ({
  ...applyWrites(b, w),
  deliverables: b.deliverables!.map(d => (w.find(x => x.col === 'plannerDeliverables' && x.id === d.id)?.data as Deliverable) ?? d),
});
const stuckBoard = (p: Partial<Board> = {}) => { const b = board(p); return save(b, reportBlocker(b, 'a', 'framelock', block)); };

describe('blockers', () => {
  it('counts the booked hours up to the expected day, without any time log', () => {
    const b = stuckBoard({ bookings: [booking('x', 'a', TODAY), booking('y', 'a', '2027-01-04')] });
    expect(affected(b, listDeliverables(b).find(i => i.id === 'a')!, TODAY).map(x => x.id)).toEqual(['x']);
  });
  it('offers ready work first, keeps the Tracker original until removal is approved, and moves the held work', () => {
    const b = stuckBoard();
    const list = options(b, 'a', 'x', TODAY);
    expect(list.map(o => o.kind)).toEqual(['swap', 'reassign', 'move']);
    expect(list[0]).toMatchObject({ fill: { taskId: 'b', date: TODAY }, moved: { date: '2026-12-30', memberId: 'an' } });
    const after = save(b, applyOption(b, 'a', 'x', list[0].key, TODAY));
    expect(after.bookings.find(x => x.id === 'x')!.removal).toBe('draft');
    expect(after.bookings.filter(x => !x.removal).map(x => x.state)).toEqual(['draft', 'draft']);
  });
  it('does not offer work without assets or work that is itself stuck', () => {
    expect(options(stuckBoard({ tasks: [task('a'), task('b', { assetsReady: false })] }), 'a', 'x', TODAY).map(o => o.kind)).toEqual(['reassign', 'move']);
    const b = stuckBoard();
    expect(options(save(b, reportBlocker(b, 'b', 'voice', block)), 'a', 'x', TODAY).map(o => o.kind)).toEqual(['reassign', 'move']);
  });
  it('does not pull the stuck episode own later steps forward', () => {
    const b = stuckBoard({ deliverables: [deliverable('a'), deliverable('b', { titleId: 'a', title: 'a', milestone: 'F' })] });
    expect(options(b, 'a', 'x', TODAY).map(o => o.kind)).toEqual(['reassign', 'move']);
  });
  it('can find nothing: no capacity before the deadline, or a locked booking', () => {
    const full = stuckBoard({ people: members(['an']), tasks: [task('a', { due: '2026-12-30' })], deliverables: [deliverable('a', { due: '2026-12-30' })] });
    expect(options(full, 'a', 'x', TODAY)).toEqual([]);
    expect(options(stuckBoard({ bookings: [booking('x', 'a', TODAY, { locked: true })] }), 'a', 'x', TODAY)).toEqual([]);
  });
  it('refuses a choice made on an old board: second tab, cleared blocker, cancelled episode', () => {
    const b = stuckBoard();
    const { key } = options(b, 'a', 'x', TODAY)[0];
    const done = save(b, applyOption(b, 'a', 'x', key, TODAY));
    expect(() => applyOption(done, 'a', 'x', key, TODAY)).toThrow('changed');
    expect(() => applyOption(save(b, clearBlocker(b, 'a', 'framelock')), 'a', 'x', key, TODAY)).toThrow('changed');
    expect(() => applyOption(save(b, cancelDeliverable(b, 'a', TODAY)), 'a', 'x', key, TODAY)).toThrow('cancelled');
    const newer = save(b, reportBlocker(b, 'a', 'voice', block));
    expect(() => clearBlocker(newer, 'a', 'framelock')).toThrow('changed');
  });
  it('a file note from an earlier build holds nothing; only a reported blocker suggests a replan', () => {
    const b = stuckBoard({
      tasks: [task('a', { kind: 'trailer' })],
      trailers: [{ id: 'a', version: 1, sent: 0, approved: 0, mixDone: 0, history: [], assets: { received: 'x', syncCut: 'cut', voice: 'aaf', framelock: '' } }],
    });
    expect(stuck(b, listDeliverables(b).find(i => i.id === 'a')!).what).toEqual(['framelock']);
  });
  it('cancel releases hours from today, locked Tracker ones too, and keeps the past', () => {
    const b = board({ bookings: [booking('past', 'a', '2026-12-21'), booking('v', 'a', TODAY, { locked: true }),
      booking('d', 'a', '2026-12-30', { state: 'draft' }), booking('other', 'b', TODAY)] });
    const after = save(b, cancelDeliverable(b, 'a', TODAY));
    expect(after.bookings.map(x => [x.id, x.removal, x.locked])).toEqual([['past', '', false], ['v', 'draft', true], ['other', '', false]]);
  });
  it('delivering early releases the days after today, once', () => {
    const b = board({ bookings: [booking('v', 'a', TODAY), booking('next', 'a', '2026-12-29'), booking('d', 'a', '2026-12-30', { state: 'draft' })] });
    const send = (x: Board) => closeDeliverable(x, listDeliverables(x).find(i => i.id === 'a')!, { delivered: TODAY }, TODAY);
    const after = save(b, send(b));
    expect(after.bookings.map(x => [x.id, x.removal])).toEqual([['v', ''], ['next', 'draft']]);
    expect(send(after).filter(w => w.col === 'plannerBookings')).toEqual([]);
  });
});
