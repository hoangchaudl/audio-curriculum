// Planner subscriptions and writes. Every change goes through commit(): it reads
// the board from the server, computes the writes, and applies them only if the
// board version is still the one it read.
import { useEffect, useMemo, useState } from 'react';
import { collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, onSnapshot, query, runTransaction, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { friendlyError, useOpsMembers } from '../data';
import { Board, Booking, Col, Day, Deliverable, PersonSettings, PlanError, Task, TimeLog, TrailerFlow, Write, planningPeople, stampBookings, withActuals, withFinalDue, Progress, ProgressStatus } from './model';
import type { Snapshot } from './imports';

type Slice<T> = { items: T[]; loaded: boolean; error: string | null };
export const useList = <T,>(name: string, enabled: boolean, mineOnly?: string): Slice<T> => {
  const [state, setState] = useState<Slice<T>>({ items: [], loaded: false, error: null });
  useEffect(() => {
    setState({ items: [], loaded: !enabled, error: null });
    if (!enabled) return;
    const col = collection(db, name);
    // Members may only query their own confirmed bookings (firestore.rules).
    const q = mineOnly === undefined ? col
      : name === 'plannerBookings' ? query(col, where('memberId', '==', mineOnly), where('visible', '==', true))
      : query(col, where('memberId', '==', mineOnly));
    return onSnapshot(q,
      snap => setState({ items: snap.docs.map(d => ({ ...d.data(), id: d.id }) as T), loaded: true, error: null }),
      err => { console.error(`Planner: ${name}`, err); setState({ items: [], loaded: true, error: friendlyError(err) }); });
  }, [name, enabled, mineOnly]);
  return state;
};

export const useBoard = (planner: boolean, email: string) => {
  // shortcut: loads every task and booking; add a date window when the board passes a few thousand documents.
  const tasks = useList<Task>('plannerTasks', planner);
  const bookings = useList<Booking>('plannerBookings', true, planner ? undefined : email);
  const days = useList<Day>('plannerDays', planner);
  const settings = useList<PersonSettings>('plannerPeople', planner);
  const snapshots = useList<Snapshot>('plannerSnapshots', planner);
  // Members may only query their own log (firestore.rules).
  const logs = useList<TimeLog>('plannerTimeLogs', true, planner ? undefined : email);
  const deliverables = useList<Deliverable>('plannerDeliverables', planner);
  const trailers = useList<TrailerFlow>('plannerTrailers', planner);
  const progress = useList<Progress>('plannerProgress', true, planner ? undefined : email);
  const members = useOpsMembers(planner);
  const all = [tasks, bookings, days, settings, snapshots, logs, deliverables, trailers, progress];
  const board: Board = useMemo(() => ({
    // actualMinutes is derived here; writes start from fetchBoard(), so it is never stored.
    tasks: withFinalDue(withActuals(tasks.items, logs.items), deliverables.items), bookings: bookings.items, days: days.items,
    people: planningPeople(members.items, settings.items, bookings.items), deliverables: deliverables.items, trailers: trailers.items, progress: progress.items,
  }), [progress.items, trailers.items, deliverables.items, tasks.items, bookings.items, days.items, members.items, settings.items, logs.items]);
  const latest = useMemo(() => snapshots.items.filter(s => !s.rows || s.rows.some(r => r.type === 'booking')).sort((a, b) => b.importedAt.localeCompare(a.importedAt))[0], [snapshots.items]);
  return {
    board, latest, logs: logs.items,
    loaded: all.every(s => s.loaded) && (!planner || members.loaded),
    error: all.find(s => s.error)?.error ?? (planner ? members.error : null),
  };
};

const fetchBoard = async (): Promise<Board> => {
  const read = async <T,>(name: string) => (await getDocsFromServer(collection(db, name))).docs.map(d => ({ ...d.data(), id: d.id }) as T);
  const [tasks, bookings, days, settings, members, deliverables, trailers] = await Promise.all([
    read<Task>('plannerTasks'), read<Booking>('plannerBookings'), read<Day>('plannerDays'), read<PersonSettings>('plannerPeople'), read<any>('operationsMembers'), read<Deliverable>('plannerDeliverables'), read<TrailerFlow>('plannerTrailers'),
  ]);
  return { tasks: withFinalDue(tasks, deliverables), bookings, days, people: planningPeople(members, settings, bookings), deliverables, trailers };
};

// `partial`: revert whatever is still untouched instead of refusing everything.
export interface Undo { label: string; writes: Write[]; expect: Write[]; partial?: boolean }

const stable = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x);

const currentOf = (board: Board, col: Col, id: string) => {
  const list: { id: string }[] = col === 'plannerTasks' ? board.tasks : col === 'plannerBookings' ? board.bookings : col === 'plannerDays' ? board.days : col === 'plannerDeliverables' ? board.deliverables ?? [] : col === 'plannerTrailers' ? board.trailers ?? [] : [];
  return list.find(x => x.id === id) ?? null;
};

export const commit = async (
  who: { uid: string; email: string }, action: string, plan: (board: Board) => Write[], reason = '',
): Promise<Undo> => {
  const meta = doc(db, 'plannerMeta', 'board');
  for (let attempt = 0; attempt < 5; attempt++) {
    const rev = (await getDocFromServer(meta)).data()?.rev ?? 0;
    const board = await fetchBoard();
    const writes = stampBookings(board, plan(board));
    // Nothing to change: no version bump and no audit entry.
    if (!writes.length) return { label: action, writes: [], expect: [] };
    // A booking is at most a few documents; imports stay far below Firestore's 500 writes per transaction.
    if (writes.length > 450) throw new PlanError('Too many rows at once. Import in smaller batches.');
    const applied = await runTransaction(db, async tx => {
      if (((await tx.get(meta)).data()?.rev ?? 0) !== rev) return false;
      for (const w of writes) {
        const ref = doc(db, w.col, w.id);
        if (w.data === null) tx.delete(ref); else tx.set(ref, w.data);
      }
      tx.set(meta, { rev: rev + 1 });
      tx.set(doc(collection(db, 'plannerAudit')), {
        by: who.uid, email: who.email, at: serverTimestamp(), action, reason: reason.trim().slice(0, 500),
        docs: writes.slice(0, 100).map(w => `${w.col}/${w.id}`),
      });
      return true;
    });
    if (applied) return {
      label: action,
      writes: writes.map(w => ({ ...w, data: currentOf(board, w.col, w.id) })).filter(w => w.col !== 'plannerSnapshots' && w.col !== 'plannerPeople'),
      expect: writes,
    };
  }
  throw new PlanError('The board keeps changing in another tab. Try again.');
};

// Undo only what nobody has touched since; unless partial, all or nothing.
export const undoWrites = (u: Undo) => (board: Board): Write[] => {
  const untouched = u.writes.filter(w => {
    const expected = u.expect.find(e => e.col === w.col && e.id === w.id)!.data;
    return stable(currentOf(board, w.col, w.id)) === stable(expected);
  });
  if (!untouched.length || (!u.partial && untouched.length !== u.writes.length)) throw new PlanError('Someone changed this since. Nothing was undone.');
  return untouched;
};

// plannerMeta/sheet: when the deadline sheet was last read and applied, and the
// title aliases a planner approved. Written only as part of an apply.
export interface SheetMeta { readAt?: string; appliedAt?: string; appliedBy?: string; aliases?: Record<string, string> }
export const useSheetMeta = () => {
  const [meta, setMeta] = useState<SheetMeta>({});
  useEffect(() => onSnapshot(doc(db, 'plannerMeta', 'sheet'),
    snap => setMeta(snap.data() ?? {}),
    err => console.error('Planner: sheet metadata', err)), []);
  return meta;
};
export const saveSheetMeta = (meta: SheetMeta) => setDoc(doc(db, 'plannerMeta', 'sheet'), { ...meta, appliedBy: auth.currentUser?.email ?? '' }, { merge: true });

// Time logs are the member's own documents, outside the board version: they
// never change capacity, so there is nothing to conflict with.
export type LogInput = Pick<TimeLog, 'workDate' | 'minutes' | 'type' | 'reason' | 'blocker'>;
// `id` is fixed when the form opens, so saving the same form twice stays one session.
export const saveLog = (id: string, from: Booking | TimeLog, memberId: string, input: LogInput) => {
  const ref = doc(db, 'plannerTimeLogs', id);
  const values = { workDate: input.workDate, minutes: input.minutes, type: input.type, reason: input.reason.trim(), blocker: input.blocker.trim() };
  return runTransaction(db, async tx => {
    if ((await tx.get(ref)).exists()) tx.update(ref, { ...values, updatedAt: serverTimestamp() });
    else tx.set(ref, {
      id, bookingId: 'bookingId' in from ? from.bookingId : from.id, taskId: from.taskId, memberId,
      title: from.title, label: from.label, stage: from.stage, ...values, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
  });
};
export const deleteLog = (id: string) => deleteDoc(doc(db, 'plannerTimeLogs', id));
// One document per member and task, written only by that member (firestore.rules).
export const saveProgress = (from: Booking, memberId: string, status: ProgressStatus) => {
  const id = `${memberId}_${from.taskId}`;
  return setDoc(doc(db, 'plannerProgress', id), { id, taskId: from.taskId, memberId, bookingId: from.id, status, updatedAt: serverTimestamp() });
};
