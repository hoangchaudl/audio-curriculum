import { describe, expect, it } from 'vitest';
import { Board, Deliverable, Write, allocate, checkAllocation, effectiveDue, handoffReady, makeTask, planningPeople, trailerStage, withFinalDue } from './model';
import { closeDeliverable, listDeliverables, saveDeliverable } from './deliverables';
import { applyLaunch, planLaunch } from './launchPlan';
import { approveCreative, confirmFramelock, confirmPackage, finishMix, reportAsset, reopenMix, requestChanges, sendToClient, sendToProducer } from './trailer';

const TODAY = '2026-12-28';
const who = { by: 'lead@x', today: TODAY, at: '2026-12-28T03:00:00Z' };
const people = planningPeople([{ id: 'eng', email: 'eng', name: 'eng', role: 'member', title: 'audio_engineer', active: true }], []);
const doc = (id: string, extra: Partial<Deliverable> = {}): Deliverable => ({
  id, titleId: 'fog', title: 'Fog', label: 'T1', milestone: 'C R1', due: '2026-12-31', dueTime: '', ownerId: '', priority: '', delivered: '', cancelled: false,
  prerequisiteId: '', blocker: '', notes: '', link: '', ...extra,
});
const task = (stage: 'creative' | 'mix', extra: object = {}) =>
  ({ ...makeTask({ title: 'Fog', kind: 'trailer', label: 'T1', stage, estimatedMinutes: 240, due: '2026-12-31', deliverableId: 'd' }), assetsReady: true, ...extra });
const board = (p: Partial<Board> = {}): Board => ({ tasks: [task('creative'), task('mix')], bookings: [], days: [], people, deliverables: [doc('d')], trailers: [{ id: 'd', version: 1, sent: 0, approved: 0, mixDone: 0, history: [], assets: { received: 'x', syncCut: '', voice: '', framelock: 'x' } }], ...p });
const apply = (b: Board, writes: Write[]): Board => {
  const merge = <T extends { id: string }>(list: T[], col: string) => {
    const m = new Map(list.map(x => [x.id, x]));
    for (const w of writes.filter(w => w.col === col)) if (w.data) m.set(w.id, w.data as T); else m.delete(w.id);
    return [...m.values()];
  };
  return { ...b, tasks: merge(b.tasks, 'plannerTasks'), bookings: merge(b.bookings, 'plannerBookings'), deliverables: merge(b.deliverables!, 'plannerDeliverables'), trailers: merge(b.trailers!, 'plannerTrailers') };
};
const mix = (b: Board) => b.tasks.find(t => t.stage === 'mix')!;
const approved = () => apply(board(), approveCreative(board(), 'd', 1, 'Slack link', who, 'QC'));

describe('trailer stages', () => {
  it('goes Creative -> Producer QC -> Mix -> Delivered, one step at a time', () => {
    let b = board();
    expect(() => approveCreative(b, 'd', 1, 'link', who)).toThrow('not waiting');
    b = apply(b, sendToProducer(b, 'd', 1, 'QC', who));
    expect(trailerStage(b, 'd')).toBe('qc');
    expect(() => sendToProducer(b, 'd', 1, 'QC', who)).toThrow('already sent');
    expect(() => finishMix(b, 'd', 1, who)).toThrow('not approved');
    b = apply(b, approveCreative(b, 'd', 1, 'link', who));
    expect(trailerStage(b, 'd')).toBe('mix');
    expect(() => sendToClient(b, 'd', 1, who)).toThrow('mix for this version is not done');
    b = apply(b, finishMix(b, 'd', 1, who));
    expect(listDeliverables(b)[0].delivered).toBe(''); // finished is not sent
    b = apply(b, sendToClient(b, 'd', 1, who));
    expect(trailerStage(b, 'd')).toBe('delivered');
    expect(b.trailers![0].history.map(h => h.action)).toEqual(['Sent to Producer', 'Producer Approved', 'Mix done', 'Sent to client']);
    b = apply(b, reopenMix(b, 'd', 1, 'clipping', who));
    expect([trailerStage(b, 'd'), handoffReady(b, mix(b))]).toEqual(['mix', true]);
  });
  it('direct approval needs assets, self-QC and evidence', () => {
    expect(() => approveCreative(board(), 'd', 1, ' ', who, 'QC')).toThrow('approval can be seen');
    expect(() => approveCreative(board({ trailers: [] }), 'd', 1, 'x', who, 'QC')).toThrow('not confirmed');
    expect(approved().trailers![0]).toMatchObject({ sent: 1, approved: 1 });
  });
  it('a rework is one new version, voids the old approval and refuses the late V1 answer', () => {
    let b = approved();
    b = apply(b, requestChanges(b, 'd', 1, 'new cut', who));
    expect([trailerStage(b, 'd'), handoffReady(b, mix(b))]).toEqual(['creative', false]);
    expect(b.tasks.find(t => t.stage === 'creative')).toMatchObject({ version: 2, completedAt: '' });
    expect(() => requestChanges(b, 'd', 1, 'again', who)).toThrow('version changed');
    expect(() => approveCreative(b, 'd', 1, 'late', who)).toThrow('version changed');
    b = apply(b, approveCreative(b, 'd', 2, 'link', who, 'QC'));
    expect(handoffReady(b, mix(b))).toBe(true);
  });
});

describe('assets and self-QC', () => {
  const send = (b: Board) => sendToProducer(b, 'd', 1, 'QC', who);
  it('needs one package confirmation, the framelock and the self-QC before sending', () => {
    let b = board({ trailers: [], tasks: [task('creative', { assetsReady: false }), task('mix')] });
    expect(() => send(b)).toThrow('not confirmed');
    b = apply(b, confirmPackage(b, 'd', who));
    expect(b.tasks.find(t => t.stage === 'creative')!.assetsReady).toBe(true); // work can start before picture
    expect(() => confirmPackage(b, 'd', who)).toThrow('already confirmed');
    expect(() => send(b)).toThrow('framelock');
    b = apply(b, confirmFramelock(b, 'd', who));
    expect(() => sendToProducer(b, 'd', 1, '', who)).toThrow('self-QC');
    expect(apply(b, send(b)).trailers![0].sent).toBe(1);
  });
  it('a problem with one file blocks sending until it is replaced, and keeps an approval already given', () => {
    let b = apply(board(), reportAsset(board(), 'd', 'voice', 'missing line 4', who));
    expect(() => send(b)).toThrow('has a problem');
    expect(b.tasks.find(t => t.stage === 'creative')!.assetsReady).toBe(false);
    b = apply(b, confirmPackage(b, 'd', who));
    expect(send(b)).toHaveLength(1);
    const after = apply(approved(), reportAsset(approved(), 'd', 'syncCut', 'late change', who));
    expect(handoffReady(after, mix(after))).toBe(true);
  });
});

describe('gates and dates', () => {
  it('mix without a linked Creative is never ready, but hours can still be reserved', () => {
    const b = board({ tasks: [task('mix')] });
    expect(handoffReady(b, mix(b))).toBe(false);
    expect(checkAllocation(b, { taskId: mix(b).id, memberId: 'eng', date: TODAY, minutes: 60, role: 'primary' }).errors).toEqual([]);
    expect(allocate(b, { taskId: mix(b).id, memberId: 'eng', date: TODAY, minutes: 60, role: 'primary' }, 'x')).toHaveLength(1);
  });
  it('nothing marks a trailer delivered before approval and mix', () => {
    const b = board();
    expect(() => closeDeliverable(b, listDeliverables(b)[0], { delivered: TODAY }, TODAY)).toThrow('not approved');
    expect(() => saveDeliverable(b, doc('d', { delivered: TODAY }))).toThrow('not approved');
    expect(listDeliverables(board({ deliverables: [], tasks: [task('creative', { completedAt: TODAY })] }))[0].delivered).toBe('');
    const cancelled = closeDeliverable(b, listDeliverables(b)[0], { cancelled: true }, TODAY);
    expect(cancelled[0].data).toMatchObject({ cancelled: true, delivered: '' });
  });
  it('new timeline effort takes the chosen type and a trailer waits for assets', () => {
    const writes = saveDeliverable(board({ tasks: [], deliverables: [] }), doc('n'), [{ stage: 'creative', category: '', minutes: 60 }], 'trailer');
    expect(writes[1].data).toMatchObject({ kind: 'trailer', assetsReady: false });
    expect(() => saveDeliverable(board(), doc('n'), [{ stage: 'creative', category: '', minutes: 60 }], 'trailer')).toThrow('already has a task');
  });
  it('moving "C R1" leaves the Mix alone even before an [F] date exists', () => {
    const writes = saveDeliverable(board(), doc('d', { due: TODAY }));
    expect(writes.map(w => w.id)).toEqual(['d', task('creative').id]);
  });
  it('moving CR1 or [F] keeps the other date and the Tracker override, by hand and from the calendar', () => {
    const final = doc('f', { milestone: 'F', label: 'E1', due: '2027-01-08' });
    const b = board({ tasks: withFinalDue([task('creative', { label: 'E1', trackerDue: '2027-01-02' }), task('mix', { label: 'E1' })], [final]), deliverables: [doc('d', { label: 'E1' }), final] });
    const after = apply(b, saveDeliverable(b, doc('d', { label: 'E1', due: '2027-01-04' })));
    const due = (x: Board) => withFinalDue(x.tasks, x.deliverables!).map(effectiveDue);
    expect(due(after)).toEqual(['2027-01-02', '2027-01-08']);
    const cal = { ...b, deliverables: [doc('cal.a', { label: 'E1' }), final], tasks: b.tasks.map(t => ({ ...t, deliverableId: 'cal.a' })) };
    const changes = planLaunch(cal, [{ id: 'a', summary: '[C R1] Fog E1', date: '2027-01-04', time: '', link: '' }], { from: TODAY, to: '2027-02-01' }).changes.filter(c => c.kind === 'changed');
    expect(due(apply(cal, applyLaunch(cal, changes, TODAY)))).toEqual(['2027-01-02', '2027-01-08']);
    const moved = apply(b, saveDeliverable(b, { ...final, due: '2027-01-11' }));
    expect(due(moved)[0]).toBe('2027-01-02');
  });
});
