// Actual hours: members log sessions on their own confirmed bookings; planners
// read the totals. Logged time never changes booked capacity.
import React, { useState } from 'react';
import { input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import { friendlyError } from '../data';
import { Dialog, Field } from './dialogs';
import { deleteLog, saveLog } from './data';
import { Board, Booking, LogGroup, STAGE_LABEL, TimeLog, hours, newId, summariseLogs, todayInVietnam } from './model';

export const LogDialog: React.FC<{ booking?: Booking; log?: TimeLog; email: string; onClose: () => void }> = ({ booking, log, email, onClose }) => {
  const t = useT();
  const from = log ?? booking!;
  const [id] = useState(() => log?.id ?? `${booking!.id}_${newId()}`.slice(-500));
  const [f, setF] = useState({
    workDate: log?.workDate ?? todayInVietnam(), h: log ? String(Math.floor(log.minutes / 60)) : '', m: log ? String(log.minutes % 60) : '',
    type: log?.type ?? ('production' as TimeLog['type']), reason: log?.reason ?? '', blocker: log?.blocker ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }));
  const minutes = Number(f.h) * 60 + Number(f.m);
  const valid = Number.isInteger(minutes) && minutes > 0 && minutes <= 1440;

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await work(); onClose(); }
    catch (e) {
      console.error('Planner: time log', e);
      // firestore.rules refuses trailer mix hours without the Producer's approval.
      setError(from.stage === 'mix' && (e as { code?: string }).code === 'permission-denied' ? 'Trailer mix hours can be logged only after the Producer approves.' : friendlyError(e));
      setBusy(false);
    }
  };

  return (
    <Dialog title={`${t('Log time')}: ${from.title} ${from.label}`} onClose={onClose} error={error}>
      <p className="text-xs font-semibold text-gray-600">{t(STAGE_LABEL[from.stage])}</p>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (valid && !busy) act(() => saveLog(id, from, email, { ...f, minutes })); }}>
        <Field label={t('Worked on')}><input type="date" required max={todayInVietnam()} value={f.workDate} onChange={e => set({ workDate: e.target.value })} className={input} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('Hours')}><input type="number" inputMode="numeric" min={0} max={24} step={1} value={f.h} onChange={e => set({ h: e.target.value })} className={input} /></Field>
          <Field label={t('Minutes')}><input type="number" inputMode="numeric" min={0} max={59} step={1} value={f.m} onChange={e => set({ m: e.target.value })} className={input} /></Field>
        </div>
        <Field label={t('Kind of time')}>
          <select value={f.type} onChange={e => set({ type: e.target.value as TimeLog['type'] })} className={input}>
            <option value="production">{t('Production')}</option><option value="revision">{t('Revision')}</option>
          </select>
        </Field>
        {f.type === 'revision' && <Field label={t('Why the revision (optional)')}><input maxLength={500} value={f.reason} onChange={e => set({ reason: e.target.value })} className={input} /></Field>}
        <Field label={t('Blocker (optional)')}><input maxLength={500} value={f.blocker} onChange={e => set({ blocker: e.target.value })} className={input} /></Field>
        <p className="text-xs text-gray-500">{t('Log working time only, not time spent waiting. This does not close the task.')}</p>
        <div className="flex gap-2">
          <button type="submit" disabled={busy || !valid} className={`${primaryBtn} disabled:opacity-50`}>{t(busy ? 'Saving…' : 'Save')}</button>
          {log && <button type="button" disabled={busy} className={`${secondaryBtn} !text-ember`}
            onClick={() => { if (window.confirm(t('Delete this session?'))) act(() => deleteLog(log.id)); }}>{t('Delete')}</button>}
        </div>
      </form>
    </Dialog>
  );
};

const GROUPS: [LogGroup, string][] = [['task', 'Task'], ['member', 'Person'], ['stage', 'Stage'], ['week', 'Week of']];

export const LogSummary: React.FC<{ board: Board; logs: TimeLog[]; onClose: () => void }> = ({ board, logs, onClose }) => {
  const t = useT();
  const [by, setBy] = useState<LogGroup>('task');
  const rows = summariseLogs(logs, by, board.tasks, board.people);
  const diff = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${hours(Math.abs(n))}`;
  return (
    <Dialog title={t('Time Logged')} onClose={onClose} error="" wide>
      <Field label={t('Total by')}>
        <select value={by} onChange={e => setBy(e.target.value as LogGroup)} className={`${input} !w-auto`}>
          {GROUPS.map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}
        </select>
      </Field>
      {!rows.length ? <p className="text-sm text-gray-500">{t('No time logged yet.')}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left">
                {[GROUPS.find(g => g[0] === by)![1], 'Actual', 'Of which revision', ...(by === 'task' ? ['Estimate', 'Actual minus estimate'] : [])].map(h => <th key={h} className="p-1.5">{t(h)}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.key} className="border-t">
                  <td className="p-1.5 font-semibold">{by === 'stage' ? t(r.label) : r.label}</td>
                  <td className="p-1.5">{hours(r.minutes)}</td>
                  <td className="p-1.5">{hours(r.revision)}</td>
                  {by === 'task' && <>
                    <td className="p-1.5">{r.estimate === null ? '—' : hours(r.estimate)}</td>
                    <td className="p-1.5">{r.estimate === null ? '—' : diff(r.minutes - r.estimate)}</td>
                  </>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
};
