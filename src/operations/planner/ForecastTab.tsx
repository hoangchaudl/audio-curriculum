// Forecast and What-if tab. Read-only: it receives the board and never gets a way to save.
import React, { useMemo, useState } from 'react';
import { card, input, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import { Banner } from '../pages';
import { Board, STAGE_LABEL, TimeLog, hours, todayInVietnam } from './model';
import { MIN_SAMPLES, Forecast, Scenario, Verdict, applyScenario, emptyScenario, forecast, history, openTaskIds } from './forecast';
import { Plan, defaultPolicy, solve } from './allocation';

const VERDICT: Record<Verdict, string> = {
  shortage: 'Confirmed shortage', 'not-found': 'No allocation found', unknown: 'Depends on unconfirmed days', readiness: 'Readiness risk: handoff not confirmed',
};
const shortDate = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
const th = 'p-1.5 text-left';

const Summary: React.FC<{ f: Forecast }> = ({ f }) => {
  const t = useT();
  const first = f.risks.find(r => r.verdict === 'shortage' || r.verdict === 'not-found') ?? f.risks[0];
  const proof = f.shortages[0];
  return (
    <p className={`text-sm font-semibold ${first || proof ? 'text-ember' : 'text-gray-800'}`} role="status">
      {proof ? t('Earliest confirmed shortage: {hours} of {pool} by {date}.', { hours: hours(proof.minutes), pool: t(proof.pool), date: f.shortages.map(s => s.date).sort()[0] }) + ' ' : ''}
      {first ? t(first.missing ? 'Earliest risk: {title} ({stage}) due {date}, {missing} unplaced. {verdict}.' : 'Earliest risk: {title} ({stage}) due {date}. {verdict}.', {
        title: `${first.demand.task.title} ${first.demand.task.label}`, stage: t(STAGE_LABEL[first.demand.task.stage]), date: first.date, missing: hours(first.missing), verdict: t(VERDICT[first.verdict]),
      }) : proof ? '' : t('All dated work up to {date} fits the recorded capacity.', { date: f.to })}
    </p>
  );
};

// One bar per week: what is booked, what still has to be placed, against capacity.
const Bars: React.FC<{ f: Forecast }> = ({ f }) => {
  const t = useT();
  const top = Math.max(1, ...f.weeks.map(w => Math.max(w.confirmed + w.provisional, w.booked + w.demand)));
  const bar = (value: number, color: string, label: string) => value > 0 && <span className={color} style={{ width: `${(value / top) * 100}%` }} title={`${label} ${hours(value)}`} />;
  return (
    <div className="space-y-1.5" aria-hidden="true">
      {f.weeks.map(w => (
        <div key={w.monday} className="flex items-center gap-2 text-[11px]">
          <span className="w-12 shrink-0 font-semibold">{shortDate(w.monday)}</span>
          <span className="flex-1 space-y-0.5">
            <span className="flex h-2.5 rounded bg-gray-100 overflow-hidden">{bar(w.confirmed, 'bg-brand', t('Confirmed capacity'))}{bar(w.provisional, 'bg-brand/30', t('Assumed capacity'))}</span>
            <span className="flex h-2.5 rounded bg-gray-100 overflow-hidden">{bar(w.booked - w.draft, 'bg-emerald-500', t('Booked'))}{bar(w.draft, 'bg-emerald-500/40', t('Draft'))}{bar(w.demand, 'bg-amber-500', t('Still to place'))}</span>
          </span>
        </div>
      ))}
      <p className="text-[11px] text-gray-500">{t('Top: capacity (solid = confirmed, faded = assumed). Bottom: booked, draft, then work still to place.')}</p>
    </div>
  );
};

const NumberField: React.FC<{ label: string; value: number; onChange: (n: number) => void; min?: number; step?: number }> = ({ label, value, onChange, min = 0, step = 1 }) => (
  <label className="block text-xs font-bold text-gray-600 space-y-1"><span className="block">{label}</span>
    <input type="number" min={min} step={step} value={value} onChange={e => onChange(Number(e.target.value))} className={input} />
  </label>
);

export const ForecastTab: React.FC<{ board: Board; logs: TimeLog[] }> = ({ board, logs }) => {
  const t = useT();
  const today = todayInVietnam();
  const [weeks, setWeeks] = useState(4);
  const [calibrate, setCalibrate] = useState(true);
  const [scenario, setScenario] = useState<Scenario>(() => emptyScenario(today));
  const [simulating, setSimulating] = useState(false);
  const [check, setCheck] = useState<Plan | null>(null);
  const set = (p: Partial<Scenario>) => { setScenario(s => ({ ...s, ...p })); setCheck(null); };

  const current = useMemo(() => forecast(board, logs, today, { weeks, calibrate, reservePercent: 0 }), [board, logs, today, weeks, calibrate]);
  const changed = useMemo(() => (simulating ? applyScenario(board, scenario, today, current.to) : null), [simulating, board, scenario, today, current.to]);
  const proposed = useMemo(() => changed && forecast(changed, logs, today, { weeks, calibrate, reservePercent: scenario.reservePercent }), [changed, logs, today, weeks, calibrate, scenario.reservePercent]);
  const past = useMemo(() => history(board.tasks, logs, today), [board.tasks, logs, today]);
  const titles = [...new Map(board.tasks.map(x => [x.titleId, x.title])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  const f = proposed ?? current;
  const review = f.demand.filter(d => d.bucket === 'undated' || d.bucket === 'estimate');
  const flagged = f.demand.filter(d => d.flags.length);

  // The Phase 5 engine as a second opinion: preview only, confirmed days only, nothing saved.
  const verify = () => {
    const run = solve({ board: changed!, today, policy: { ...defaultPolicy(today), to: current.to, reservePercent: scenario.reservePercent }, taskIds: openTaskIds(changed!), library: null, evaluations: null });
    let step = run.next();
    while (!step.done) step = run.next();
    setCheck(step.value);
  };

  const metrics: [string, (x: Forecast) => number][] = [
    ['Confirmed capacity', x => x.totals.capacity], ['Assumed capacity', x => x.totals.provisional], ['Booked', x => x.totals.booked],
    ['Still to place', x => x.totals.extra], ['Unbooked headroom', x => x.totals.headroom], ['Overbooked', x => x.totals.over], ['Unplaced before deadline', x => x.totals.short],
    ['Mix / Master still to place', x => x.stages[0].demand], ['Engineer free time', x => x.stages[0].free],
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label={t('Weeks ahead')} className="flex gap-1">
          {[1, 2, 4, 8].map(n => <button key={n} aria-pressed={weeks === n} onClick={() => setWeeks(n)} className={`${secondaryBtn} ${weeks === n ? '!bg-brand !text-white' : ''}`}>{t(n === 1 ? '1 week' : '{count} weeks', { count: n })}</button>)}
        </div>
        <label className="flex items-center gap-1.5 text-xs font-semibold"><input type="checkbox" checked={calibrate} onChange={e => setCalibrate(e.target.checked)} />{t('Adjust estimates from completed work')}</label>
        <button aria-pressed={simulating} onClick={() => { setSimulating(s => !s); setCheck(null); }} className={secondaryBtn}>{t(simulating ? 'Close What-if' : 'What-if')}</button>
      </div>
      <p className="text-xs text-gray-500">{t('Estimate, not a verified schedule. Work is placed with a simple earliest-deadline rule; only rows marked “Confirmed shortage” are proven.')}</p>

      {simulating && (
        <section className={`${card} space-y-3`} aria-label={t('What-if')}>
          <div className="flex items-center gap-2">
            <h2 className="font-bold text-base text-gray-900 mr-auto">{t('What-if (nothing is saved)')}</h2>
            <button className={secondaryBtn} onClick={() => { setScenario(emptyScenario(today)); setCheck(null); }}>{t('Reset')}</button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <NumberField label={t('Extra trailers')} value={scenario.trailers} onChange={trailers => set({ trailers })} />
            <NumberField label={t('Creative hours each')} value={scenario.creativeHours} step={0.25} onChange={creativeHours => set({ creativeHours })} />
            <NumberField label={t('Mix hours each')} value={scenario.mixHours} step={0.25} onChange={mixHours => set({ mixHours })} />
            <label className="block text-xs font-bold text-gray-600 space-y-1"><span className="block">{t('Their due date')}</span><input type="date" value={scenario.due} min={today} onChange={e => set({ due: e.target.value })} className={input} /></label>
            <NumberField label={t('Creative estimates %')} value={scenario.creativePercent} step={5} onChange={creativePercent => set({ creativePercent })} />
            <NumberField label={t('Mix estimates %')} value={scenario.mixPercent} step={5} onChange={mixPercent => set({ mixPercent })} />
            <NumberField label={t('Move due dates by days')} value={scenario.shiftDays} min={-60} onChange={shiftDays => set({ shiftDays })} />
            <label className="block text-xs font-bold text-gray-600 space-y-1"><span className="block">{t('…for title')}</span>
              <select value={scenario.shiftTitleId} onChange={e => set({ shiftTitleId: e.target.value })} className={input}><option value="">{t('All titles')}</option>{titles.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
            </label>
            <label className="block text-xs font-bold text-gray-600 space-y-1"><span className="block">{t('Someone is away')}</span>
              <select value={scenario.absentId} onChange={e => set({ absentId: e.target.value, absentDays: scenario.absentDays || 2 })} className={input}><option value="">{t('Nobody')}</option>{board.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            </label>
            <label className="block text-xs font-bold text-gray-600 space-y-1"><span className="block">{t('From')}</span><input type="date" value={scenario.absentFrom} min={today} onChange={e => set({ absentFrom: e.target.value })} className={input} /></label>
            <NumberField label={t('Working days away')} value={scenario.absentDays} onChange={absentDays => set({ absentDays })} />
            <NumberField label={t('Revision reserve %')} value={scenario.reservePercent} step={5} onChange={reservePercent => set({ reservePercent: Math.min(100, reservePercent) })} />
            <NumberField label={t('Temporary Creative helpers')} value={scenario.helpers} onChange={helpers => set({ helpers })} />
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={scenario.dropInternal} onChange={e => set({ dropInternal: e.target.checked })} />{t('Postpone internal work')}</label>
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={scenario.engineersOffCreative} onChange={e => set({ engineersOffCreative: e.target.checked })} />{t('Engineers take no Creative')}</label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className={secondaryBtn} onClick={verify}>{t('Check with the Auto Allocate engine')}</button>
            {check && <span className="text-xs font-semibold">{check.error ? t(check.error[0], check.error[1]) : t('Engine result (confirmed days only): {covered} of {tasks} tasks covered, {left} unplaced.', { covered: check.metrics.covered, tasks: check.metrics.tasks, left: hours(check.metrics.remainingMinutes) })}</span>}
          </div>
        </section>
      )}

      <section className={`${card} space-y-2`}>
        <h2 className="font-bold text-base text-gray-900">{t(proposed ? 'Current vs Proposed' : 'Outlook')} · {current.from} → {current.to}</h2>
        {proposed && <p className="text-xs font-bold text-gray-500">{t('Current')}</p>}
        <Summary f={current} />
        {proposed && <><p className="text-xs font-bold text-gray-500">{t('Proposed')}</p><Summary f={proposed} /></>}
        <details key={proposed ? 'compare' : 'current'} open={!!proposed}>
          <summary className="cursor-pointer text-xs font-bold text-gray-700">{t('Detailed numbers')}</summary>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr><th className={th} /><th className={th}>{t('Current')}</th>{proposed && <><th className={th}>{t('Proposed')}</th><th className={th}>{t('Change')}</th></>}</tr></thead>
            <tbody>
              {metrics.map(([label, get]) => {
                const delta = proposed ? get(proposed) - get(current) : 0;
                return (
                  <tr key={label} className="border-t">
                    <th scope="row" className={`${th} font-semibold`}>{t(label)}</th><td className={th}>{hours(get(current))}</td>
                    {proposed && <><td className={th}>{hours(get(proposed))}</td><td className={`${th} font-bold`}>{delta > 0 ? '+' : delta < 0 ? '−' : ''}{hours(Math.abs(delta))}</td></>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </details>
      </section>

      <section className={`${card} space-y-2`}>
        <h2 className="font-bold text-sm text-gray-900">{t('Risks, earliest first')} ({f.risks.length})</h2>
        {!f.risks.length && <p className="text-sm text-gray-500">{t('None found.')}</p>}
        <ul className="space-y-1.5">
          {f.risks.map(r => (
            <li key={r.demand.task.id} className="border rounded-xl p-2 text-xs">
              <details>
                <summary className="cursor-pointer">
                  <b>{r.date} · {r.demand.task.title} {r.demand.task.label} · {t(STAGE_LABEL[r.demand.task.stage])}</b>{' '}
                  <span className={r.verdict === 'shortage' ? 'text-ember font-bold' : 'font-semibold'}>{t(VERDICT[r.verdict])}{r.missing > 0 && ` · ${t('{hours} unplaced', { hours: hours(r.missing) })}`}</span>
                </summary>
                <p className="mt-1">{t('Forecast left {remaining} · already reserved {reserved} · logged {logged} · basis: {basis}', { remaining: hours(r.demand.remaining), reserved: hours(r.demand.reserved), logged: hours(r.demand.logged), basis: t(r.demand.basis) })}</p>
                {r.missing > 0 && <ul className="list-disc pl-4 mt-1">
                  <li>{r.fitsBy ? t('Move the due date to {date}: the hours fit by then.', { date: r.fitsBy }) : t('No later day inside this window has room; extend the window or reduce scope.')}</li>
                  {r.internalMinutes > 0 && <li>{t('Move internal work ({hours} booked before this date).', { hours: hours(r.internalMinutes) })}</li>}
                  <li>{r.support.length ? t('Eligible people with spare time: {names}', { names: r.support.join(', ') }) : t('Nobody eligible has spare time before this date: book outside support.')}</li>
                </ul>}
              </details>
            </li>
          ))}
        </ul>
        {review.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer font-bold">{t('Not scheduled: needs a date or an estimate')} ({review.length})</summary>
            <ul className="mt-1">{review.map(d => <li key={d.task.id}>{d.task.title} {d.task.label} · {t(STAGE_LABEL[d.task.stage])} · {t(d.bucket === 'undated' ? 'No due date' : 'No usable estimate')} {d.remaining > 0 && hours(d.remaining)}</li>)}</ul>
          </details>
        )}
        {flagged.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer font-bold">{t('Things to check')} ({flagged.length})</summary>
            <ul className="mt-1">{flagged.flatMap(d => d.flags.map(x => <li key={d.task.id + x}>{d.task.title} {d.task.label} · {t(STAGE_LABEL[d.task.stage])} · {t(x)}</li>))}</ul>
          </details>
        )}
        <p className="text-xs text-gray-500">{t('Due later than this window: {count} tasks.', { count: f.demand.filter(d => d.bucket === 'later').length })}</p>
      </section>

      <section className={`${card} space-y-2`}>
        <h2 className="font-bold text-sm text-gray-900">{t('By week')}{proposed && ` · ${t('Proposed')}`}</h2>
        <Bars f={f} />
        <details>
          <summary className="cursor-pointer text-xs font-bold text-gray-700">{t('Weekly table')}</summary>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr>{['Week', 'Confirmed capacity', 'Assumed capacity', 'Booked', 'Draft', 'Still to place', 'Unbooked headroom', 'Overbooked', 'Utilisation'].map(h => <th key={h} className={th}>{t(h)}</th>)}</tr></thead>
            <tbody>
              {f.weeks.map(w => (
                <tr key={w.monday} className="border-t">
                  <td className={th}>{shortDate(w.monday)}</td><td className={th}>{hours(w.confirmed)}</td>
                  <td className={th}>{hours(w.provisional)}{w.unknownDays > 0 && ` (${t('{count} days', { count: w.unknownDays })})`}</td>
                  <td className={th}>{hours(w.booked)}</td><td className={th}>{hours(w.draft)}</td><td className={th}>{hours(w.demand)}</td>
                  <td className={th}>{hours(w.headroom)}</td><td className={`${th} ${w.over ? 'text-ember font-bold' : ''}`}>{hours(w.over)}</td>
                  <td className={th}>{w.utilisation === null ? 'N/A' : `${Math.round(w.utilisation * 100)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </details>
        <details className="text-xs">
          <summary className="cursor-pointer font-bold">{t('Daily detail')}</summary>
          <table className="w-full mt-1">
            <thead><tr>{['Day', 'Capacity', 'Booked', 'Unbooked headroom', 'Unconfirmed people', 'Overbooked'].map(h => <th key={h} className={th}>{t(h)}</th>)}</tr></thead>
            <tbody>
              {f.days.filter(d => d.capacity || d.booked).map(d => (
                <tr key={d.date} className="border-t">
                  <td className={th}>{d.date}</td><td className={th}>{hours(d.capacity)}</td><td className={th}>{hours(d.booked)}</td><td className={th}>{hours(d.free)}</td>
                  <td className={th}>{d.unknown}</td><td className={`${th} ${d.over ? 'text-ember font-bold' : ''}`}>{d.over ? `${hours(d.over)} · ${d.overPeople.join(', ')}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>

      <details className={`${card} space-y-1 text-xs`}>
        <summary className="cursor-pointer font-bold text-sm text-gray-900">{t('Estimates against actual time (team totals)')}</summary>
        <p>{t('{count} completed tasks with logs in 180 days · {missing} without logs left out · {legacy} using an estimate that may have been edited', { count: past.samples, missing: past.noLogs, legacy: past.legacy })}</p>
        <p>{t('Revision share of logged time, 90 days: {share}', { share: past.revisionShare === null ? 'N/A' : `${Math.round(past.revisionShare * 100)}%` })}</p>
        {past.months.map(m => <p key={m.month}>{m.month}: {t('estimated {estimate}, actual {actual} ({percent}%) over {count} tasks', { estimate: hours(m.estimate), actual: hours(m.actual), percent: Math.round((m.actual / m.estimate) * 100), count: m.count })}</p>)}
        <p className="text-gray-500">{t('Adjustment uses the median of the last 90 days and needs {count} comparable completed tasks; otherwise the estimate is used as written.', { count: MIN_SAMPLES })}</p>
      </details>
    </div>
  );
};
