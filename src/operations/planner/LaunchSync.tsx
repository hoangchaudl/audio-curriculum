// Preview of what the Launch Calendar would change. Nothing is saved until "Apply".
import React, { useEffect, useState } from 'react';
import { primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import { Board, PlanError, todayInVietnam } from './model';
import { itemName } from './deliverables';
import { Change, LAUNCH_DEMO, applyLaunch, demoLaunch, launchRange, planLaunch, readLaunch } from './launch';
import { SheetError, loadGoogle } from './sheets';
import { Dialog } from './dialogs';
import type { Run } from './Planner';

const KIND = {
  new: { label: 'New', tone: 'bg-go/20 text-leaf' },
  changed: { label: 'Changed', tone: 'bg-amber-500/20 text-amber-800 dark:text-amber-200' },
  removed: { label: 'Not on the calendar', tone: 'bg-warm/20 text-ember' },
  duplicate: { label: 'May already exist', tone: 'bg-gray-100 text-gray-600' },
} as const;
const dm = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;

export const LaunchSync: React.FC<{ board: Board; run: Run; busy: boolean; onClose: () => void }> = ({ board, run, busy, onClose }) => {
  const t = useT();
  const today = todayInVietnam();
  const range = launchRange(today);
  const [read, setRead] = useState<Awaited<ReturnType<typeof readLaunch>> | null>(null);
  // Removals and possible duplicates start unticked: a person has to choose them.
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const [state, setState] = useState<{ loading?: boolean; error?: string }>({});
  useEffect(() => { if (!LAUNCH_DEMO) loadGoogle().catch(() => {}); }, []);
  const plan = read && planLaunch(board, read, range);
  const isPicked = (c: Change) => (c.kind === 'new' || c.kind === 'changed') !== flipped.has(c.id);
  const picked = plan?.changes.filter(isPicked) ?? [];

  const load = async () => {
    setState({ loading: true });
    try {
      setRead(LAUNCH_DEMO ? demoLaunch(today) : await readLaunch(range));
      setFlipped(new Set());
      setState({});
    } catch (e) {
      setState({ error: e instanceof SheetError || e instanceof PlanError ? e.message : 'The Launch Calendar could not be read. Try again.' });
    }
  };
  const apply = async () => {
    const ids = new Set(picked.map(c => c.id));
    // Compared again against the latest data, so a change made meanwhile is not overwritten blindly.
    if (await run('Sync Launch Calendar', b => applyLaunch(b, planLaunch(b, read!, range).changes.filter(c => ids.has(c.id)), today))) onClose();
  };

  return (
    <Dialog title={t('Sync Launch Calendar')} onClose={onClose} error={state.error ?? ''} wide>
      <p className="text-xs text-gray-600">
        {t('Reads deadlines from {from} to {to}. Only title, stage and date are taken; owner, hours and notes stay as they are.', { from: dm(range.from), to: dm(range.to) })}
        {LAUNCH_DEMO && <span className="ml-1 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-200 text-[10px] font-bold px-2 py-0.5">{t('Demo')}</span>}
      </p>
      <button className={plan ? secondaryBtn : primaryBtn} disabled={state.loading} onClick={load}>{t(state.loading ? 'Reading…' : plan ? 'Read again' : 'Read calendar')}</button>
      {plan && <>
        {!plan.changes.length && <p className="text-sm font-semibold">{t(read!.length ? 'Everything is up to date.' : 'The calendar returned no events.')}</p>}
        {plan.changes.length > 0 && (
          <ul className="rounded-xl border overflow-hidden">
            {plan.changes.map(c => {
              const shown = c.next ?? c.old!;
              return (
                <li key={c.id} className="border-t first:border-t-0">
                  <label className="grid grid-cols-[auto_3rem_1fr_auto] items-center gap-x-3 px-3 py-1.5 text-xs cursor-pointer">
                    <input type="checkbox" checked={isPicked(c)} onChange={() => setFlipped(s => { const n = new Set(s); if (!n.delete(c.id)) n.add(c.id); return n; })} />
                    <span className="font-semibold text-gray-600">{dm(shown.due)}</span>
                    <span className="font-semibold text-gray-900 break-words">
                      {itemName(shown)}
                      {c.kind === 'changed' && <span className="block font-normal text-gray-600">{t('Was {name} · {date}', { name: itemName(c.old!), date: dm(c.old!.due) })}</span>}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${KIND[c.kind].tone}`}>{t(KIND[c.kind].label)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {plan.skipped.length > 0 && <p className="text-xs text-gray-600">{t('Skipped, no [stage] in the name: {names}', { names: plan.skipped.map(e => e.summary).join(', ') })}</p>}
        {plan.changes.length > 0 && <button className={`${primaryBtn} disabled:opacity-50`} disabled={busy || !picked.length} onClick={apply}>{t('Apply {count} changes', { count: picked.length })}</button>}
      </>}
    </Dialog>
  );
};
