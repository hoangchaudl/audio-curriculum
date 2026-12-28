// Trailer process: Creative -> Producer QC -> Mix / Master -> Delivered. Pure: no Firebase, no React.
// Every step names the Creative version it was made for, so a late or repeated action is refused
// and a rework invalidates the old approval by itself.
import { Board, PlanError, Task, TrailerFlow, Write, allocated, creativeTasks, putTask, trailerFlow, trailerStage } from './model.js';
import { closeDeliverable, listDeliverables } from './deliverables.js';

export interface Actor { by: string; today: string; at: string }

const open = (board: Board, id: string, version: number) => {
  const creative = creativeTasks(board, id);
  if (!creative.length) throw new PlanError('This trailer has no Creative task.');
  const flow = trailerFlow(board, id);
  if (flow.version !== version) throw new PlanError('The Creative version changed. Check the current version and try again.');
  return { flow, creative, stage: trailerStage(board, id), mix: board.tasks.filter(t => t.deliverableId === id && t.stage === 'mix') };
};
// One history line per action, all written in the same document.
const save = (flow: TrailerFlow, who: Actor, actions: string | string[], note = ''): Write => ({
  col: 'plannerTrailers', id: flow.id,
  data: { ...flow, history: [...flow.history, ...[actions].flat().map(action => ({ action, version: flow.version, by: who.by, at: who.at, note: note.trim().slice(0, 500) }))].slice(-100) },
});
const done = (tasks: Task[], completedAt: string) => tasks.map(t => putTask({ ...t, completedAt }));
const required = (text: string, message: string) => {
  if (!text.trim()) throw new PlanError(message);
};

// The editor has done their own technical QC and the work goes to the Producer.
export const sendToProducer = (board: Board, id: string, version: number, who: Actor): Write[] => {
  const { flow, stage } = open(board, id, version);
  if (stage !== 'creative') throw new PlanError('This version was already sent.');
  return [save({ ...flow, sent: version }, who, 'Sent to Producer')];
};

// The Lead records the Producer's answer once. `direct`: approved at once, so sending and approving are written together.
export const approveCreative = (board: Board, id: string, version: number, who: Actor, direct = false): Write[] => {
  const { flow, creative, stage } = open(board, id, version);
  if (stage !== (direct ? 'creative' : 'qc')) throw new PlanError(direct ? 'This version was already sent.' : 'This version is not waiting for the Producer.');
  return [
    save({ ...flow, sent: version, approved: version }, who, direct ? ['Sent to Producer', 'Producer Approved'] : 'Producer Approved'),
    ...creative.map(t => putTask({ ...t, handoffVersion: version, completedAt: who.today })),
  ];
};

// The tasks a return reopens that need hours said again: Creative on a change, and Mix once work was done on it.
export const reworked = (board: Board, id: string, change: boolean, today: string) => [
  ...(change ? creativeTasks(board, id) : []),
  ...board.tasks.filter(t => t.deliverableId === id && t.stage === 'mix' && (!change || !!t.completedAt || board.bookings.some(b => b.taskId === t.id && !b.removal && b.date < today))),
];
// `extra`: minutes each task still needs. The estimate grows past what is already booked, so the work shows as unbooked.
const grow = (board: Board, t: Task, extra: number | undefined): Task => {
  if (extra === undefined) return t;
  if (!(extra >= 0) || extra % 15) throw new PlanError('Hours must be positive, in 15 minute steps.');
  return extra ? { ...t, estimatedMinutes: Math.max(allocated(board, t.id), t.actualMinutes ?? 0) + extra, etcMinutes: null } : t;
};

// A creative change: one new version, the old approval and mix no longer count. Logged hours stay.
export const requestChanges = (board: Board, id: string, version: number, reason: string, who: Actor, extra: Record<string, number> = {}): Write[] => {
  const { flow, creative, mix, stage } = open(board, id, version);
  if (stage === 'creative') throw new PlanError('This trailer is already back in Creative.');
  required(reason, 'Write the reason for the change.');
  const item = listDeliverables(board).find(i => i.id === id)!;
  return [
    ...(item.delivered ? closeDeliverable(board, item, { delivered: '' }, who.today) : []),
    save({ ...flow, version: version + 1, mixDone: 0 }, who, 'Changes requested', reason),
    ...creative.map(t => putTask({ ...grow(board, t, extra[t.id]), version: version + 1, completedAt: '' })),
    ...done(mix.map(t => grow(board, t, extra[t.id])), ''),
  ];
};

// An engineer holds hours on a Mix task of this trailer.
export const mixBooked = (board: Board, id: string) =>
  board.bookings.some(b => !b.removal && board.tasks.some(t => t.id === b.taskId && t.deliverableId === id && t.stage === 'mix'));

// Final QC and export belong to finishing the mix. Without a booked engineer, `outside` names who mixed it.
export const finishMix = (board: Board, id: string, version: number, who: Actor, outside = ''): Write[] => {
  const { flow, mix, stage } = open(board, id, version);
  if (stage !== 'mix') throw new PlanError('The Producer has not approved this version.');
  if (flow.mixDone === version) throw new PlanError('The mix for this version is already done.');
  if (!mixBooked(board, id)) required(outside, 'Book a Mix engineer, or name who mixed it.');
  return [save({ ...flow, mixDone: version }, who, 'Mix done', outside), ...done(mix, who.today)];
};

// A pure mix fault goes back to the engineer; the Creative approval stands.
export const reopenMix = (board: Board, id: string, version: number, reason: string, who: Actor, extra: Record<string, number> = {}): Write[] => {
  const { flow, mix } = open(board, id, version);
  if (flow.mixDone !== version) throw new PlanError('The mix is not marked done.');
  required(reason, 'Write the reason for the change.');
  const item = listDeliverables(board).find(i => i.id === id)!;
  return [
    ...(item.delivered ? closeDeliverable(board, item, { delivered: '' }, who.today) : []),
    save({ ...flow, mixDone: 0 }, who, 'Mix returned', reason),
    ...done(mix.map(t => grow(board, t, extra[t.id])), ''),
  ];
};

export const sendToClient = (board: Board, id: string, version: number, who: Actor): Write[] => {
  const { flow, stage } = open(board, id, version);
  if (stage === 'delivered') throw new PlanError('This trailer was already sent.');
  const item = listDeliverables(board).find(i => i.id === id)!;
  return [...closeDeliverable(board, item, { delivered: who.today }, who.today), save(flow, who, 'Sent to client')];
};
