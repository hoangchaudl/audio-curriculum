// Library subscriptions and writes. Same convention as the planner: read from the
// server, compute, and write only if the library version has not moved.
import { useMemo } from 'react';
import { collection, doc, getDocFromServer, getDocsFromServer, runTransaction } from 'firebase/firestore';
import { db } from '../../firebase';
import { useList } from './data';
import { Change, Credit, LibWrite, Library, LibraryTitle, Mapping, Suggestion, emptyMapping, undoChanges } from './library';
import { PlanError } from './model';

export interface Receipt {
  id: string; at: string; by: string; counts: Record<string, number>; changes: string; undone: boolean;
}

export const useLibrary = (enabled: boolean) => {
  const titles = useList<LibraryTitle>('libraryTitles', enabled);
  const credits = useList<Credit>('libraryCredits', enabled);
  const meta = useList<{ id: string; members?: Record<string, string>; titles?: Record<string, string> }>('libraryMeta', enabled);
  const imports = useList<Receipt>('libraryImports', enabled);
  const all = [titles, credits, meta, imports];
  const library: Library = useMemo(() => {
    const m = meta.items.find(x => x.id === 'mapping');
    return {
      titles: [...titles.items].sort((a, b) => a.name.localeCompare(b.name, 'vi')), credits: credits.items,
      mapping: { members: m?.members ?? {}, titles: m?.titles ?? {} },
    };
  }, [titles.items, credits.items, meta.items]);
  const last = useMemo(() => [...imports.items].sort((a, b) => b.at.localeCompare(a.at))[0], [imports.items]);
  return { library, last, loaded: all.every(s => s.loaded), error: all.find(s => s.error)?.error ?? null };
};

export const fetchLibrary = async () => {
  const read = async <T,>(name: string) => (await getDocsFromServer(collection(db, name))).docs.map(d => ({ ...d.data(), id: d.id }) as T);
  const [titles, credits, meta, imports] = await Promise.all([
    read<LibraryTitle>('libraryTitles'), read<Credit>('libraryCredits'), read<{ id: string } & Partial<Mapping>>('libraryMeta'), read<Receipt>('libraryImports'),
  ]);
  const m = meta.find(x => x.id === 'mapping');
  return { library: { titles, credits, mapping: { ...emptyMapping(), members: m?.members ?? {}, titles: m?.titles ?? {} } }, imports };
};

type Plan = (current: { library: Library; imports: Receipt[] }) => { writes: LibWrite[]; receipts?: { id: string; data: object }[] };

export const commitLibrary = async (plan: Plan): Promise<number> => {
  const rev = doc(db, 'libraryMeta', 'rev');
  for (let attempt = 0; attempt < 5; attempt++) {
    const seen = (await getDocFromServer(rev)).data()?.rev ?? 0;
    const { writes, receipts = [] } = plan(await fetchLibrary());
    if (!writes.length && !receipts.length) return 0;
    // shortcut: one atomic write, so a file is capped by Firestore's 500; split into resumable batches when a team outgrows it.
    if (writes.length + receipts.length > 450) throw new PlanError('Too many rows at once. Import in smaller batches.');
    const applied = await runTransaction(db, async tx => {
      if (((await tx.get(rev)).data()?.rev ?? 0) !== seen) return false;
      for (const w of writes) {
        const ref = doc(db, w.col, w.id);
        if (w.data === null) tx.delete(ref); else tx.set(ref, w.data);
      }
      for (const r of receipts) tx.set(doc(db, 'libraryImports', r.id), r.data);
      tx.set(rev, { rev: seen + 1 });
      return true;
    });
    if (applied) return writes.length;
  }
  throw new PlanError('The library keeps changing in another tab. Try again.');
};

const CHANGED = 'This was changed in another tab. Close it and open it again.';

// Save one title or credit. `loadedV` is the version the form opened with (0 = new).
export const saveDoc = <T extends { id: string; v: number }>(col: 'libraryTitles' | 'libraryCredits', data: T, loadedV: number) =>
  commitLibrary(({ library }) => {
    const current = (col === 'libraryTitles' ? library.titles : library.credits).find(x => x.id === data.id);
    if ((current?.v ?? 0) !== loadedV) throw new PlanError(CHANGED);
    return { writes: [{ col, id: data.id, data: { ...data, v: loadedV + 1 } }] };
  });

// A suggestion from the planner, with the title it needs if the library has none yet. Skipping stores it archived.
export const saveSuggestion = ({ credit, loadedV, newTitle }: Suggestion, skip: boolean) =>
  commitLibrary(({ library }) => {
    if ((library.credits.find(c => c.id === credit.id)?.v ?? 0) !== loadedV) throw new PlanError(CHANGED);
    const writes: LibWrite[] = [{ col: 'libraryCredits', id: credit.id, data: { ...credit, archived: skip, v: loadedV + 1 } }];
    if (newTitle && !library.titles.some(t => t.id === newTitle.id)) writes.push({ col: 'libraryTitles', id: newTitle.id, data: newTitle });
    return { writes };
  });

export const applyImport = (uid: string, build: (library: Library) => Change[], counts: Record<string, number>) => {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return commitLibrary(({ library }) => {
    const changes = build(library);
    if (!changes.length) return { writes: [] };
    const data = changes.filter(c => c.col !== 'libraryMeta');
    return {
      writes: changes.map(c => ({ col: c.col, id: c.id, data: c.after })),
      // A mapping-only change has nothing to undo, so it leaves the previous receipt as the last one.
      receipts: data.length ? [{ id, data: { id, at: new Date().toISOString(), by: uid, counts, changes: JSON.stringify(data), undone: false } }] : [],
    };
  });
};

export const undoImport = async (receipt: Receipt) => {
  let kept = 0;
  await commitLibrary(({ library, imports }) => {
    const latest = [...imports].sort((a, b) => b.at.localeCompare(a.at))[0];
    if (!latest || latest.id !== receipt.id || latest.undone) throw new PlanError('Only the last import can be undone.');
    const result = undoChanges(library, JSON.parse(latest.changes));
    kept = result.kept;
    return { writes: result.writes, receipts: [{ id: latest.id, data: { ...latest, undone: true } }] };
  });
  return kept;
};
