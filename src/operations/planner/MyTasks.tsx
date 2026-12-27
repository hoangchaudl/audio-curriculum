// A member's own confirmed work, one card per task across its days. Booked hours, logged time and
// progress are three different things and are shown apart.
import React, { useState } from 'react';
import { card, input, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import { friendlyError } from '../data';
import { Banner } from '../pages';
import { saveProgress } from './data';
import { Booking, PROGRESS_LABEL, Progress, ProgressStatus, STAGE_LABEL, STATE_LABEL, TimeLog, addDays, hours, loggedMinutes, todayInVietnam } from './model';
import { LogDialog } from './TimeLogs';
import { STAGE_COLOR, shortDay } from './Planner';

interface Props { bookings: Booking[]; logs: TimeLog[]; progress: Progress[]; email: string; readOnly?: boolean }

export const myTasks = (bookings: Booking[], today: string) => {
  const byTask = new Map<string, Booking[]>();
  for (const b of bookings) byTask.set(b.taskId, [...(byTask.get(b.taskId) ?? []), b]);
  return [...byTask.values()].map(list => {
    const days = [...list].sort((a, b) => a.date.localeCompare(b.date));
    // A booking a planner has confirmed taking off is no longer this person's to do.
    const mine = days.filter(b => b.removal !== 'approved');
    return {
      days, head: days[days.length - 1], removed: !mine.length,
      minutes: mine.reduce((s, b) => s + b.minutes, 0), next: mine.find(b => b.date >= today)?.date ?? '',
    };
  })
    // Finished long ago: nothing left to act on.
    .filter(x => x.head.date >= addDays(today, -14))
    .sort((a, b) => (a.next || '9999').localeCompare(b.next || '9999') || (a.head.due || '9999').localeCompare(b.head.due || '9999') || a.head.title.localeCompare(b.head.title, 'vi'));
};

export const MyTasks: React.FC<Props> = ({ bookings, logs, progress, email, readOnly }) => {
  const t = useT();
  const [logging, setLogging] = useState<{ booking?: Booking; log?: TimeLog } | null>(null);
  const [error, setError] = useState('');
  const tasks = myTasks(bookings, todayInVietnam());
  const recent = [...logs].filter(l => l.workDate >= addDays(todayInVietnam(), -14)).sort((a, b) => b.workDate.localeCompare(a.workDate));
  const save = (from: Booking, status: ProgressStatus) => {
    setError('');
    saveProgress(from, email, status).catch(e => { console.error('Planner: progress', e); setError(friendlyError(e)); });
  };
  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 className="font-bold text-2xl text-gray-900 tracking-tight">{t('My Tasks')}</h1>
        <p className="text-sm text-gray-600">{t('Trial view: only your confirmed bookings and internal work. Official production bookings live on the Production Tracker.')}</p>
      </header>
      {error && <Banner tone="error">{t(error)}</Banner>}
      {!tasks.length && <p className="text-sm text-gray-500">{t('Nothing confirmed.')}</p>}
      <ul className="space-y-2">
        {tasks.map(({ days, head, removed, minutes, next }) => {
          const logged = loggedMinutes(logs.filter(l => l.taskId === head.taskId));
          const status = progress.find(p => p.taskId === head.taskId)?.status ?? 'todo';
          const own = days.find(b => b.removal !== 'approved');
          return (
            <li key={head.taskId} className={`rounded-xl border px-3 py-2 text-sm space-y-1.5 ${STAGE_COLOR[head.stage]}`}>
              <div className="flex flex-wrap items-center gap-2">
                <b className="mr-auto">{head.title} {head.label} · {head.category || t(STAGE_LABEL[head.stage])}</b>
                <span className="font-semibold">{head.due ? t('Due {date}', { date: shortDay(head.due) }) : t('No due date')}</span>
              </div>
              <p className="text-xs font-semibold">
                {removed ? t('Taken off your schedule. Do not continue.') : [t('{hours} booked', { hours: hours(minutes) }), logged === null ? t('Not logged') : t('Logged {hours}', { hours: hours(logged) }), next && t('Next: {date}', { date: shortDay(next) })].filter(Boolean).join(' · ')}
                {head.link?.startsWith('https://') && <> · <a className="underline" href={head.link} target="_blank" rel="noreferrer">{t('Open link')}</a></>}
              </p>
              <ul className="space-y-1">
                {days.map(b => (
                  <li key={b.id} className={`flex flex-wrap items-center gap-2 text-xs ${b.removal === 'approved' ? 'line-through opacity-60' : ''}`}>
                    <span className="mr-auto">{shortDay(b.date)} · {hours(b.minutes)} · {t(b.removal === 'approved' ? 'To be removed' : STATE_LABEL[b.state])}</span>
                    {!readOnly && b.visible && b.removal !== 'approved' && <button onClick={() => setLogging({ booking: b })} className={secondaryBtn}>{t('Log time')}</button>}
                  </li>
                ))}
              </ul>
              {own && (
                <label className="flex items-center gap-2 text-xs font-bold">{t('My progress')}
                  <select value={status} disabled={readOnly} onChange={e => save(own, e.target.value as ProgressStatus)} className={`${input} !w-auto !text-xs`}>
                    {Object.entries(PROGRESS_LABEL).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
                  </select>
                </label>
              )}
            </li>
          );
        })}
      </ul>
      {recent.length > 0 && (
        <section className={card}>
          <h2 className="text-sm font-bold text-gray-800">{t('My logged time')}</h2>
          <ul className="mt-2 space-y-1.5">
            {recent.map(l => (
              <li key={l.id} className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm">
                <span className="mr-auto">{shortDay(l.workDate)} · <b>{l.title} {l.label}</b> · {t(STAGE_LABEL[l.stage])} · {hours(l.minutes)} · {t(l.type === 'revision' ? 'Revision' : 'Production')}</span>
                {!readOnly && <button onClick={() => setLogging({ log: l })} className="font-semibold underline">{t('Edit')}</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {logging && <LogDialog {...logging} email={email} onClose={() => setLogging(null)} />}
    </div>
  );
};
