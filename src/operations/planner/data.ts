// Planner subscriptions and writes. Every change goes through commit(): it reads
// the board from the server, computes the writes, and applies them only if the
// board version is still the one it read.
import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, query, runTransaction, serverTimestamp, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { friendlyError, useOpsMembers } from '../data';
import { Board, Booking, Col, Day, PersonSettings, PlanError, Task, Write, planningPeople } from './model';
import type { Snapshot } from './imports';

type Slice<T> = { items: T[]; loaded: boolean; error: string | null };
export const useList = <T,>(name: string, enabled: boolean, mineOnly?: string): Slice<T> => {
  const [state, setState] = useState<Slice<T>>({ items: [], loaded: false, error: null });
  useEffect(() => {
    setState({ items: [], loaded: !enabled, error: null });
    if (!enabled) return;
    const col = collection(db, name);
    // Members may only query their own confirmed bookings (firestore.rules).
    const q = mineOnly !== undefined ? query(col, where('memberId', '==', mineOnly), where('visible', '==', true)) : col;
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
  const members = useOpsMembers(planner);
  const all = [tasks, bookings, days, settings, snapshots];
  const board: Board = useMemo(() => ({
    tasks: tasks.items, bookings: bookings.items, days: days.items,
    people: planningPeople(members.items, settings.items, bookings.items),
  }), [tasks.items, bookings.items, days.items, members.items, settings.items]);
  const latest = useMemo(() => [...snapshots.items].sort((a, b) => b.importedAt.localeCompare(a.importedAt))[0], [snapshots.items]);
  return {
    board, latest,
    loaded: all.every(s => s.loaded) && (!planner || members.loaded),
    error: all.find(s => s.error)?.error ?? (planner ? members.error : null),
  };
};

const fetchBoard = async (): Promise<Board> => {
  const read = async <T,>(name: string) => (await getDocsFromServer(collection(db, name))).docs.map(d => ({ ...d.data(), id: d.id }) as T);
  const [tasks, bookings, days, settings, members] = await Promise.all([
    read<Task>('plannerTasks'), read<Booking>('plannerBookings'), read<Day>('plannerDays'), read<PersonSettings>('plannerPeople'), read<any>('operationsMembers'),
  ]);
  return { tasks, bookings, days, people: planningPeople(members, settings, bookings) };
};

export interface Undo { label: string; writes: Write[]; expect: Write[] }

const stable = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x);

const currentOf = (board: Board, col: Col, id: string) => {
  const list: { id: string }[] = col === 'plannerTasks' ? board.tasks : col === 'plannerBookings' ? board.bookings : col === 'plannerDays' ? board.days : [];
  return list.find(x => x.id === id) ?? null;
};

export const commit = async (
  who: { uid: string; email: string }, action: string, plan: (board: Board) => Write[], reason = '',
): Promise<Undo> => {
  const meta = doc(db, 'plannerMeta', 'board');
  for (let attempt = 0; attempt < 5; attempt++) {
    const rev = (await getDocFromServer(meta)).data()?.rev ?? 0;
    const board = await fetchBoard();
    const writes = plan(board);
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

// Undo only if nobody has touched those documents since.
export const undoWrites = (u: Undo) => (board: Board): Write[] => {
  const changed = u.writes.some(w => {
    const expected = u.expect.find(e => e.col === w.col && e.id === w.id)!.data;
    return stable(currentOf(board, w.col, w.id)) !== stable(expected);
  });
  if (changed) throw new PlanError('Someone changed this since. Nothing was undone.');
  return u.writes;
};
