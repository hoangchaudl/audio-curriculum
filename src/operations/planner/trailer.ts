// Trailer process: Creative -> Producer QC -> Mix / Master -> Delivered. Pure: no Firebase, no React.
// Every step names the Creative version it was made for, so a late or repeated action is refused
// and a rework invalidates the old approval by itself.
import { AssetFile, Board, PlanError, Task, TrailerFlow, Write, assetBlock, assetsOf, creativeTasks, putTask, trailerFlow, trailerStage } from './model.js';
import { closeDeliverable, listDeliverables } from './deliverables.js';

export interface Actor { by: string; today: string; at: string }

const open = (board: Board, id: string, version: number) => {
  const creative = creativeTasks(board, id);
  if (!creative.length) throw new PlanError('This trailer has no Creative task.');
  const flow = trailerFlow(board, id);
  if (flow.version !== version) throw new PlanError('The Creative version changed. Check the current version and try again.');
  return { flow, creative, stage: trailerStage(board, id), mix: board.tasks.filter(t => t.deliverableId === id && t.stage === 'mix') };
};
const save = (flow: TrailerFlow, who: Actor, action: string, note = ''): Write => ({
  col: 'plannerTrailers', id: flow.id,
  data: { ...flow, history: [...flow.history, { action, version: flow.version, by: who.by, at: who.at, note: note.trim().slice(0, 500) }].slice(-100) },
});
const done = (tasks: Task[], completedAt: string) => tasks.map(t => putTask({ ...t, completedAt }));
const required = (text: string, message: string) => {
  if (!text.trim()) throw new PlanError(message);
  return text;
};
const ready = (flow: TrailerFlow, selfQc: string) => {
  const blocked = assetBlock(flow);
  if (blocked) throw new PlanError(blocked);
  required(selfQc, 'The technical self-QC is not done.');
};
// Sound work can start on the package; the creative tasks follow it, the framelock does not.
const usable = (creative: Task[], assetsReady: boolean) => creative.filter(t => t.assetsReady !== assetsReady).map(t => putTask({ ...t, assetsReady }));

// Sync-cut and voice timeline / AAF arrive together and are confirmed once. Also the answer to a replaced file.
export const confirmPackage = (board: Board, id: string, who: Actor): Write[] => {
  const { flow, creative } = open(board, id, trailerFlow(board, id).version);
  const a = assetsOf(flow);
  if (a.received && !a.syncCut && !a.voice) throw new PlanError('The Sync-Cut & Voice Timeline / AAF package is already confirmed.');
  return [save({ ...flow, assets: { ...a, received: who.at, syncCut: '', voice: '' } }, who, 'Asset package confirmed'), ...usable(creative, true)];
};

export const confirmFramelock = (board: Board, id: string, who: Actor): Write[] => {
  const { flow } = open(board, id, trailerFlow(board, id).version);
  const a = assetsOf(flow);
  if (a.framelock) throw new PlanError('The framelock is already confirmed.');
  return [save({ ...flow, assets: { ...a, framelock: who.at } }, who, 'Framelock received')];
};

// A problem with one file. It stops the next send, not an approval already given.
export const reportAsset = (board: Board, id: string, file: AssetFile, problem: string, who: Actor): Write[] => {
  const { flow, creative } = open(board, id, trailerFlow(board, id).version);
  required(problem, 'Say what is wrong with the file.');
  const a = assetsOf(flow), name = { syncCut: 'Sync-cut problem', voice: 'Voice timeline / AAF problem', framelock: 'Framelock problem' }[file];
  return [
    save({ ...flow, assets: { ...a, [file]: file === 'framelock' ? '' : problem.trim().slice(0, 500) } }, who, name, problem),
    ...(file === 'framelock' ? [] : usable(creative, false)),
  ];
};

// The creative has done the technical self-QC (`selfQc` names the checklist) and the work goes to the Producer.
export const sendToProducer = (board: Board, id: string, version: number, selfQc: string, who: Actor): Write[] => {
  const { flow, stage } = open(board, id, version);
  if (stage !== 'creative') throw new PlanError('This version was already sent.');
  ready(flow, selfQc);
  return [save({ ...flow, sent: version }, who, 'Sent to Producer', selfQc)];
};

// The Lead records what the Producer answered; `evidence` says where that answer can be seen.
// With `selfQc` the Producer approved at once, so sending and approving are written together.
export const approveCreative = (board: Board, id: string, version: number, evidence: string, who: Actor, selfQc?: string): Write[] => {
  const direct = selfQc !== undefined;
  const { flow, creative, stage } = open(board, id, version);
  if (stage !== (direct ? 'creative' : 'qc')) throw new PlanError(direct ? 'This version was already sent.' : 'This version is not waiting for the Producer.');
  if (direct) ready(flow, selfQc);
  required(evidence, 'Say where the Producer approval can be seen.');
  return [
    save({ ...flow, sent: version, approved: version }, who, direct ? 'Creative Done & Producer Approved' : 'Producer Approved', direct ? `${selfQc} · ${evidence}` : evidence),
    ...creative.map(t => putTask({ ...t, handoffVersion: version, completedAt: who.today })),
  ];
};

// A creative change: one new version, the old approval and mix no longer count. Logged hours stay.
export const requestChanges = (board: Board, id: string, version: number, reason: string, who: Actor): Write[] => {
  const { flow, creative, mix, stage } = open(board, id, version);
  if (stage === 'creative') throw new PlanError('This trailer is already back in Creative.');
  required(reason, 'Write the reason for the change.');
  const item = listDeliverables(board).find(i => i.id === id)!;
  return [
    ...(item.delivered ? closeDeliverable(board, item, { delivered: '' }, who.today) : []),
    save({ ...flow, version: version + 1, mixDone: 0 }, who, 'Changes requested', reason),
    ...creative.map(t => putTask({ ...t, version: version + 1, completedAt: '' })),
    ...done(mix, ''),
  ];
};

// Final QC and export belong to finishing the mix.
export const finishMix = (board: Board, id: string, version: number, who: Actor): Write[] => {
  const { flow, mix, stage } = open(board, id, version);
  if (stage !== 'mix') throw new PlanError('The Producer has not approved this version.');
  if (flow.mixDone === version) throw new PlanError('The mix for this version is already done.');
  return [save({ ...flow, mixDone: version }, who, 'Mix done'), ...done(mix, who.today)];
};

// A pure mix fault goes back to the engineer; the Creative approval stands.
export const reopenMix = (board: Board, id: string, version: number, reason: string, who: Actor): Write[] => {
  const { flow, mix } = open(board, id, version);
  if (flow.mixDone !== version) throw new PlanError('The mix is not marked done.');
  required(reason, 'Write the reason for the change.');
  const item = listDeliverables(board).find(i => i.id === id)!;
  return [
    ...(item.delivered ? closeDeliverable(board, item, { delivered: '' }, who.today) : []),
    save({ ...flow, mixDone: 0 }, who, 'Mix returned', reason),
    ...done(mix, ''),
  ];
};

export const sendToClient = (board: Board, id: string, version: number, who: Actor): Write[] => {
  const { flow, stage } = open(board, id, version);
  if (stage === 'delivered') throw new PlanError('This trailer was already sent.');
  const item = listDeliverables(board).find(i => i.id === id)!;
  return [...closeDeliverable(board, item, { delivered: who.today }, who.today), save(flow, who, 'Sent to client')];
};
