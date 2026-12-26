// Team Today, and Settings -> Availability -> Spock. Leadership/admin only: the
// Planner renders neither for anyone else, and firestore.rules enforce it.
import React, { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { card, input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { auth, db } from '../../firebase';
import { useT } from '../language';
import { Banner } from '../pages';
import { feedWindow, parseCalendar, type SpockEvent } from '../../../api/_spock.js';
import { Board, Person, addDays, calendarOf, dayLoad, halfLabel, hours, isConfirmed, isWeekend, mondayOf, todayInVietnam } from './model';
import { Change, DEFAULT_TYPES, SpockConfig, applyChanges, nameKey, planSync, suggestMember } from './spock';
import type { Snapshot } from './imports';
import type { Run } from './Planner';

export const useSpockConfig = () => {
  const [state, setState] = useState<{ config: SpockConfig; loaded: boolean; error: string }>({ config: {}, loaded: false, error: '' });
  useEffect(() => onSnapshot(doc(db, 'plannerMeta', 'spock'),
    snap => setState({ config: (snap.data() ?? {}) as SpockConfig, loaded: true, error: '' }),
    err => { console.error('Planner: Spock settings', err); setState({ config: {}, loaded: true, error: 'Could not load the calendar settings.' }); }), []);
  return state;
};

// The daily run lands anywhere within its hour, so a day and a bit is still current.
const STALE_MS = 26 * 3600 * 1000;
export const spockStatus = (c: SpockConfig, previewing = false) =>
  c.disabled || (!c.readAt && !c.error) ? (previewing ? 'Preview' : 'Disconnected')
    : c.error ? 'Failed' : previewing || !c.appliedAt ? 'Preview' : Date.now() - Date.parse(c.readAt!) > STALE_MS ? 'Stale' : 'Connected';
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '—');
const badge = 'text-[11px] font-bold rounded-full px-2 py-0.5 whitespace-nowrap';

const FILTERS = ['All', 'Office', 'WFH', 'PTO', 'Partial PTO', 'Not working', 'Unknown'] as const;

export const TeamToday: React.FC<{ board: Board; config: SpockConfig; latest?: Snapshot; onEdit: (memberId: string, date: string) => void }> = ({ board, config, latest, onEdit }) => {
  const t = useT();
  const [date, setDate] = useState(() => todayInVietnam());
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [open, setOpen] = useState(false);
  const rows = board.people.map(p => {
    const load = dayLoad(board, p, date);
    const day = board.days.find(d => d.memberId === p.id && d.date === date);
    const tags = new Set<string>();
    if (load.status === 'pto') tags.add('PTO');
    else if (load.pto > 0) tags.add('Partial PTO');
    if (load.wfh) tags.add('WFH');
    if (day?.office) tags.add('Office');
    if (load.status === 'off') tags.add('Not working');
    if (load.status !== 'pto' && load.status !== 'off' && (!isConfirmed(day) || (!load.wfh && !day?.office))) tags.add('Unknown');
    const c = calendarOf(day);
    return { p, load, day, tags, clash: load.over > 0 || !!(c && ((c.ptoAm && c.wfhAm) || (c.ptoPm && c.wfhPm))) };
  });
  const shown = rows.filter(r => filter === 'All' || r.tags.has(filter));
  // Coverage and upcoming leave over the next two working weeks.
  const ahead = Array.from({ length: 14 }, (_, i) => addDays(date, i)).filter(d => !isWeekend(d));
  const counted = board.people.filter(p => !p.excluded);
  const known = counted.reduce((s, p) => s + ahead.filter(d => isConfirmed(board.days.find(x => x.memberId === p.id && x.date === d))).length, 0);
  const upcoming: { p: Person; d: string; minutes: number; half: string }[] = [];
  const conflicts: { p: Person; d: string; over: number }[] = [];
  for (const p of board.people) for (const d of ahead) {
    const load = dayLoad(board, p, d);
    if (load.pto > 0 && d > date) upcoming.push({ p, d, minutes: load.pto, half: halfLabel(board.days.find(x => x.memberId === p.id && x.date === d), 'pto') });
    if (load.over > 0) conflicts.push({ p, d, over: load.over });
  }
  upcoming.sort((a, b) => a.d.localeCompare(b.d));
  const noteworthy = rows.filter(r => r.load.wfh || r.load.pto > 0 || r.clash);
  const unknown = rows.filter(r => r.tags.has('Unknown')).length;

  return (
    <section className={`${card} !py-3 space-y-2`} aria-label={t('Team Today')}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-bold text-base text-gray-900">{t('Team Today')}</h2>
        <span className="mr-auto flex flex-wrap items-center gap-1.5 text-xs font-semibold text-gray-600">
          {!open && (noteworthy.length ? noteworthy.map(({ p, load, day, clash }) => (
            <span key={p.id} className={`${badge} border`}>{p.name}
              {load.wfh && ` · WFH ${halfLabel(day, 'wfh')}`}{load.pto > 0 && ` · PTO ${halfLabel(day, 'pto') || (load.status === 'pto' ? '' : hours(load.pto))}`}
              {clash && <span className="text-ember"> · {t('Conflict')}</span>}
            </span>
          )) : <span>{t(rows.every(r => r.tags.has('Not working')) ? 'Nobody is working this day.' : 'Nobody on leave or WFH.')}</span>)}
          {!open && unknown > 0 && <span>{t('{count} unknown', { count: unknown })}</span>}
          {!open && conflicts.length > 0 && <span className="text-ember">{t('{count} conflicts ahead', { count: conflicts.length })}</span>}
        </span>
        <button className={secondaryBtn} aria-expanded={open} onClick={() => { setOpen(o => !o); setDate(todayInVietnam()); setFilter('All'); }}>{t(open ? 'Hide' : 'Show team')}</button>
      </div>
      {open && <>
      <div className="flex flex-wrap items-center gap-2">
        <input type="date" aria-label={t('Day')} value={date} onChange={e => e.target.value && setDate(e.target.value)} className={`${input} !w-auto`} />
        <div role="group" aria-label={t('Filter')} className="flex flex-wrap gap-1">
          {FILTERS.map(f => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)} className={`${badge} border ${filter === f ? 'bg-brand text-white' : ''}`}>
              {t(f)} {f === 'All' ? rows.length : rows.filter(r => r.tags.has(f)).length}
            </button>
          ))}
        </div>
      </div>
      <ul className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map(({ p, load, day, tags, clash }) => (
          <li key={p.id} className="rounded-xl border px-2.5 py-1.5 text-xs flex items-center gap-1.5 flex-wrap">
            <span className="mr-auto min-w-0">
              <b className="block text-sm text-gray-900 truncate">{p.name}</b>
              <span className="text-gray-600">{load.status === 'pto' || load.status === 'off' ? t(load.status === 'pto' ? 'Away all day' : 'Not working')
                : isConfirmed(day) ? t('{hours} available', { hours: hours(load.capacity) }) : t('{hours} assumed', { hours: hours(load.capacity) })}{p.excluded && ` · ${t('not counted')}`}</span>
            </span>
            {tags.has('Office') && <span className={`${badge} bg-gray-100 text-gray-700`}>{t('Office')}</span>}
            {load.wfh && <span className={`${badge} bg-sky text-navy`}>WFH {halfLabel(day, 'wfh')}</span>}
            {load.pto > 0 && <span className={`${badge} bg-rose text-ember`}>PTO {halfLabel(day, 'pto') || (load.status === 'pto' ? '' : hours(load.pto))}</span>}
            {tags.has('Unknown') && <span className={`${badge} border text-gray-500`}>{t(isConfirmed(day) ? 'Location unknown' : 'Unknown')}</span>}
            {clash && <span className={`${badge} bg-rose text-ember`}>{t('Conflict')}</span>}
            <button className="font-semibold underline" onClick={() => onEdit(p.id, date)} aria-label={t('Edit week for {name}', { name: p.name })}>{t('Edit week')}</button>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="text-sm text-gray-500">{t('Nobody matches this filter.')}</p>}
      <p className="text-xs text-gray-600">
        {t('Availability known for {known} of {expected} person-days in the next two weeks.', { known, expected: counted.length * ahead.length })}{' '}
        {t('Calendar: {status}, read {date}.', { status: t(spockStatus(config)), date: when(config.readAt) })}{' '}
        {t('Bookings: {date}.', { date: when(latest?.dataUpdatedAt || latest?.importedAt) })}
      </p>
      {(upcoming.length > 0 || conflicts.length > 0) && (
        <details className="text-xs">
          <summary className="cursor-pointer font-bold text-gray-700">{t('Upcoming leave ({leave}) and conflicts ({conflicts})', { leave: upcoming.length, conflicts: conflicts.length })}</summary>
          <ul className="mt-1 grid gap-0.5 sm:grid-cols-2">
            {upcoming.map(u => <li key={`${u.p.id}${u.d}`}>{u.d} · {u.p.name} · PTO {u.half || hours(u.minutes)}</li>)}
            {conflicts.map(c => <li key={`c${c.p.id}${c.d}`} className="text-ember font-semibold">{c.d} · {c.p.name} · {t('{hours} booked beyond availability', { hours: hours(c.over) })}</li>)}
          </ul>
        </details>
      )}
      </>}
    </section>
  );
};

const ERRORS: Record<string, string> = {
  not_configured: 'The server has no calendar address yet (SPOCK_TEAM_ICAL_URL).', bad_configuration: 'The calendar address on the server must be https or webcal.',
  unauthorized: 'Sign in again, then retry.', forbidden: 'Only leadership and admins can read the calendar.', feed_failed: 'Spock did not answer. Nothing was changed.',
  too_large: 'The calendar is larger than expected. Nothing was changed.', invalid_calendar: 'The answer was not a calendar. Nothing was changed.',
  auth_unavailable: 'Could not check your access. Try again.', board_busy: 'The board kept changing during the daily sync. It will try again tomorrow.', unreachable: 'No server route here. Use a local .ics file, or the deployed app.',
};

const readFeed = async (): Promise<{ readAt: string; events: SpockEvent[] }> => {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/spock', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.events) throw new Error(body?.error ?? 'unreachable');
  return body;
};

// Run before Auto Allocate, so it plans on today's attendance. With daily apply on,
// confirmed and non-conflicting changes are saved; otherwise they are only counted.
export const refreshAttendance = async (config: SpockConfig, run: Run): Promise<{ text: string; values?: Record<string, string | number> } | null> => {
  if (config.disabled || !config.readAt) return null;
  const since = addDays(mondayOf(todayInVietnam()), -28);
  try {
    const { events, readAt } = await readFeed();
    let pending = 0;
    const ok = await run('Spock refresh', b => {
      const plan = planSync(b, events, config, since);
      const safe = config.auto ? plan.changes.filter(c => c.selected).slice(0, 400) : [];
      pending = plan.changes.length - safe.length;
      return applyChanges(b, safe);
    });
    if (!ok) throw new Error('save');
    await setDoc(doc(db, 'plannerMeta', 'spock'), { ...config, readAt, error: '', review: pending });
    return pending ? { text: '{count} calendar changes are waiting for review in Spock Sync.', values: { count: pending } } : null;
  } catch {
    return { text: 'Could not refresh Spock. Using attendance last read {date}.', values: { date: when(config.readAt) } };
  }
};

export const SpockSync: React.FC<{ board: Board; config: SpockConfig; email: string; run: Run; busy: boolean }> = ({ board, config, email, run, busy }) => {
  const t = useT();
  const [read, setRead] = useState<{ events: SpockEvent[]; readAt: string; local: boolean } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const [aliases, setAliases] = useState<Record<string, string>>({});
  const [types, setTypes] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [month, setMonth] = useState(() => todayInVietnam().slice(0, 7));
  const since = addDays(mondayOf(todayInVietnam()), -28);
  const save = (patch: Partial<SpockConfig>) => setDoc(doc(db, 'plannerMeta', 'spock'), { ...config, ...patch });
  const guard = async (work: () => Promise<void>) => {
    setWorking(true); setError(''); setNotice('');
    try { await work(); } catch (e) { setError(ERRORS[(e as Error).message] ?? 'Could not finish. Nothing was changed.'); }
    setWorking(false);
  };
  const load = (test: boolean) => guard(async () => {
    try {
      const out = await readFeed();
      if (test) setNotice(t('Connection works: {count} entries readable.', { count: out.events.length }));
      else { setRead({ ...out, local: false }); setPicked({}); }
      await save({ readAt: out.readAt, error: '', disabled: false });
    } catch (e) {
      await save({ error: (e as Error).message }).catch(() => {});
      throw e;
    }
  });
  const loadFile = (file: File) => guard(async () => {
    const events = await parseCalendar(await file.text(), feedWindow()).catch(() => { throw new Error('invalid_calendar'); });
    setRead({ events, readAt: new Date().toISOString(), local: true });
    setPicked({});
  });

  // What the preview uses: saved choices, plus the ones on screen that are not saved yet.
  const draft: SpockConfig = { ...config, aliases: { ...config.aliases, ...aliases }, types: { ...config.types, ...types } };
  const names = [...new Map((read?.events ?? []).filter(e => e.name).map(e => [nameKey(e.name), e.name])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  const labels = [...new Set((read?.events ?? []).map(e => e.label))].sort();
  const plan = read ? planSync(board, read.events, config, since) : null;
  const unsaved = Object.keys(aliases).length + Object.keys(types).length > 0;
  const isPicked = (c: Change) => picked[c.id] ?? c.selected;
  const chosen = plan?.changes.filter(isPicked) ?? [];
  const suggestions = Object.fromEntries(names.filter(([k]) => !draft.aliases![k]).map(([k, n]) => [k, suggestMember(n, board.people)]).filter(x => x[1]));
  const person = (id: string) => board.people.find(p => p.id === id)?.name ?? id;
  const describe = (d: Change['after']) => !d ? '—' : (['Am', 'Pm'] as const)
    .map(h => `${h.toUpperCase()} ${[d[`off${h}`] && 'OFF', d[`pto${h}`] && 'PTO', d[`wfh${h}`] && 'WFH'].filter(Boolean).join('+') || '·'}`).join(' · ');

  const apply = () => guard(async () => {
    const ids = new Set(chosen.map(c => c.id));
    // Recomputed from the server's copy inside each commit, so a change in another tab is never overwritten.
    const all = [...ids];
    for (let i = 0; i < all.length; i += 400) {
      const part = new Set(all.slice(i, i + 400));
      if (!(await run('Spock sync', b => applyChanges(b, planSync(b, read!.events, config, since).changes.filter(c => part.has(c.id)))))) return;
    }
    await save({ appliedAt: new Date().toISOString(), appliedBy: email, readAt: read!.readAt, error: '', disabled: false, stats: plan!.stats, review: plan!.changes.length - all.length });
    setPicked({});
    setNotice(t('Applied {count} days. Planner readback is shown below.', { count: all.length }));
  });

  const stats = plan?.stats ?? config.stats;
  const status = spockStatus(config, !!read && plan!.changes.length > 0);
  const steps: [string, boolean][] = [
    ['Source read', !!read], ['Names and types confirmed', !!read && !unsaved && plan!.stats.unresolved === 0 && plan!.stats.confirmed > 0],
    ['Preview built', !!plan], ['Changes applied', !!config.appliedAt], ['Planner readback matches', !!plan && plan.stats.records > 0 && plan.stats.committed === plan.stats.records],
  ];

  return (
    <div className="space-y-3">
      <section className={`${card} space-y-2`}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-bold text-base text-gray-900 mr-auto">{t('Availability → Spock (Audio team)')}</h2>
          <span className={`${badge} ${status === 'Connected' ? 'bg-sky text-navy' : status === 'Failed' || status === 'Stale' ? 'bg-rose text-ember' : 'bg-gray-100 text-gray-700'}`} role="status">{t(status)}</span>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={!!config.auto} disabled={working || (!config.auto && !config.appliedAt)} onChange={e => guard(() => save({ auto: e.target.checked }))} />
          {t('Daily sync at 7 AM Vietnam time may apply confirmed, non-conflicting changes')}
        </label>
        {!config.appliedAt && <p className="text-xs text-gray-500">{t('Available after the first reviewed apply.')}</p>}
        {!!config.review && <Banner>{t('{count} calendar changes are waiting for review in Spock Sync.', { count: config.review })}</Banner>}
        <p className="text-xs text-gray-600">{t('Last successful sync {read} · last applied {applied}{by}', { read: when(config.readAt), applied: when(config.appliedAt), by: config.appliedBy ? ` (${config.appliedBy})` : '' })}</p>
        <div className="flex flex-wrap gap-2">
          <button disabled={working} onClick={() => load(false)} className={primaryBtn}>{t(config.readAt || read ? 'Refresh now' : 'Preview changes')}</button>
          {read && <button disabled={working || busy || !chosen.length || unsaved} onClick={apply} className={`${primaryBtn} disabled:opacity-50`}>{t('Apply selected')} ({chosen.length})</button>}
        </div>
        <details className="text-xs">
          <summary className="cursor-pointer font-bold text-gray-700">{t('Other options')}</summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button disabled={working} onClick={() => load(true)} className={secondaryBtn}>{t('Test connection')}</button>
            <button disabled={working || config.disabled} onClick={() => guard(async () => { await save({ disabled: true }); setRead(null); })} className={secondaryBtn}>{t('Disable')}</button>
            <label className="font-semibold text-gray-600 flex items-center gap-1">{t('Or preview a local .ics file')}
              <input type="file" accept=".ics,text/calendar" className="text-xs" onChange={e => { const f = e.target.files?.[0]; if (f) loadFile(f); e.target.value = ''; }} />
            </label>
          </div>
        </details>
        {error && <Banner tone="error">{t(error)}</Banner>}
        {config.error && !error && <Banner tone="error">{t(ERRORS[config.error] ?? 'The last read failed.')}</Banner>}
        {notice && <Banner>{notice}</Banner>}
        <details className="text-xs">
          <summary className="cursor-pointer font-bold text-gray-700">{t('Sync details')}</summary>
          <ol className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
          {steps.map(([label, done], i) => <li key={label} className={done ? 'text-gray-900' : 'text-gray-400'}>{done ? '✓' : `${i + 1}.`} {t(label)}</li>)}
        </ol>
        {stats && <p className="text-xs text-gray-600">{t('Names in feed {identities} · matched to the roster {confirmed} · with PTO {withPto} · with WFH {withWfh} · unresolved entries {unresolved} · days on the planner {committed} of {records} · window {from} → {to}', { identities: stats.identities ?? 0, confirmed: stats.confirmed ?? 0, withPto: stats.withPto ?? 0, withWfh: stats.withWfh ?? 0, unresolved: stats.unresolved ?? 0, committed: stats.committed ?? 0, records: stats.records ?? 0, from: stats.from ?? '—', to: stats.to ?? '—' })}</p>}
        <p className="text-xs text-gray-500">{t('PTO and WFH are separate counts, not headcount. No entry for a day means unknown, not office or free.')}</p>
        </details>
      </section>

      {read && plan && <>
        <section className={`${card} space-y-2`}>
          <h3 className="font-bold text-sm text-gray-900">{t('1. Match names and event types')}</h3>
          <div className="grid gap-1.5 md:grid-cols-2">
            {names.map(([key, name]) => (
              <label key={key} className="flex items-center gap-2 text-sm">
                <span className="mr-auto font-semibold">{name}</span>
                <select aria-label={t('Person for {name}', { name })} value={draft.aliases![key] ?? ''} onChange={e => setAliases(a => ({ ...a, [key]: e.target.value }))} className={`${input} !w-56`}>
                  <option value="">{suggestions[key] ? t('{name}? (unconfirmed)', { name: person(suggestions[key]) }) : t('Not matched')}</option>
                  <option value="ignore">{t('Ignore')}</option>
                  {board.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="grid gap-1.5 md:grid-cols-2 border-t pt-2">
            {labels.map(label => (
              <label key={label} className="flex items-center gap-2 text-sm">
                <span className="mr-auto font-semibold">{label || t('(no text)')}</span>
                <select aria-label={t('Meaning of {name}', { name: label })} value={draft.types![label] ?? DEFAULT_TYPES[label] ?? ''} onChange={e => setTypes(x => ({ ...x, [label]: e.target.value }))} className={`${input} !w-40`}>
                  <option value="">{t('Needs review')}</option><option value="pto">PTO</option><option value="wfh">WFH</option><option value="holiday">{t('Studio holiday')}</option><option value="ignore">{t('Ignore')}</option>
                </select>
              </label>
            ))}
          </div>
          {!labels.includes('work from home') && <Banner>{t('WFH not verified: this read has no Work From Home entry. Keep entering WFH by hand.')}</Banner>}
          <div className="flex flex-wrap gap-2">
            {Object.keys(suggestions).length > 0 && <button className={secondaryBtn} onClick={() => setAliases(a => ({ ...a, ...suggestions }))}>{t('Use {count} exact-name suggestions', { count: Object.keys(suggestions).length })}</button>}
            <button disabled={!unsaved || working} className={`${primaryBtn} disabled:opacity-50`} onClick={() => guard(async () => { await save({ aliases: draft.aliases, types: draft.types }); setAliases({}); setTypes({}); })}>{t('Confirm matches')}</button>
          </div>
        </section>

        <section className={`${card} space-y-2`}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold text-sm text-gray-900 mr-auto">{t('2. Review changes (from {date})', { date: since })}</h3>
            <label className="text-xs font-semibold flex items-center gap-1">{t('Reconcile month')}<input type="month" value={month} onChange={e => setMonth(e.target.value)} className={`${input} !w-auto`} /></label>
            <span className="text-xs font-semibold">{t('{pto} PTO days · {wfh} WFH days', { pto: plan.months[month]?.pto ?? 0, wfh: plan.months[month]?.wfh ?? 0 })}</span>
          </div>
          {!plan.changes.length ? <p className="text-sm text-gray-500">{t('Nothing to change.')}</p> : (
            <div className="overflow-auto max-h-80 border rounded-xl">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-page"><tr className="text-left">{['', 'Day', 'Person', 'Before', 'After', 'Result'].map((h, i) => <th key={i} className="p-1.5">{h && t(h)}</th>)}</tr></thead>
                <tbody>
                  {plan.changes.map(c => (
                    <tr key={c.id} className="border-t">
                      <td className="p-1.5"><input type="checkbox" checked={isPicked(c)} aria-label={`${person(c.memberId)} ${c.date}`} onChange={e => setPicked(p => ({ ...p, [c.id]: e.target.checked }))} /></td>
                      <td className="p-1.5 whitespace-nowrap">{c.date}</td><td className="p-1.5">{person(c.memberId)}</td>
                      <td className="p-1.5">{describe(c.before)}</td><td className="p-1.5">{describe(c.after)}</td>
                      <td className={`p-1.5 font-semibold ${c.selected ? '' : 'text-ember'}`}>{t({ add: 'New', update: 'Changed', remove: 'Removed in Spock', missing: 'Missing from feed: check first', conflict: 'WFH and leave overlap: check first' }[c.kind])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {plan.unresolved.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer font-bold text-ember">{t('{count} entries are held back', { count: plan.unresolved.length })}</summary>
              <ul className="mt-1 max-h-40 overflow-auto">
                {plan.unresolved.map((u, i) => <li key={i}>{u.date} · {u.name || u.label} · {t(u.reason === 'name' ? 'name not matched' : u.reason === 'type' ? 'type needs review' : 'hours unclear')}</li>)}
              </ul>
            </details>
          )}
          {read.local && <p className="text-xs text-gray-500">{t('Previewing a local file. Only the matched PTO/WFH days are saved; the file itself is not.')}</p>}
        </section>
      </>}

      <details className={card}>
        <summary className="cursor-pointer text-sm font-bold text-gray-900">Hướng dẫn thiết lập lần đầu</summary>
        <ol className="list-decimal pl-5 mt-2 space-y-1 text-sm text-gray-700" lang="vi">
          <li>Trên Vercel, đúng project đang chạy Audio Hub: Settings → Environment Variables, biến <code>SPOCK_TEAM_ICAL_URL</code> (link iCal của team Audio trong Spock), môi trường Production, loại Secret. Không dán link vào chat, code hay tài liệu.</li>
          <li>Đổi biến xong phải deploy lại thì server mới đọc được.</li>
          <li>Mở <b>Tuỳ chọn khác</b> và bấm <b>Test connection</b>, sau đó bấm <b>Preview changes</b>.</li>
          <li>Ghép từng tên trong lịch với đúng tài khoản (chọn “Ignore” cho người ngoài phạm vi), rồi bấm <b>Confirm matches</b>. Không ghép theo tên gần giống.</li>
          <li>Đối chiếu số ngày PTO/WFH của một tháng với trang tổng hợp trên Spock.</li>
          <li>Bỏ chọn mục chưa chắc, bấm <b>Apply selected</b>, rồi kiểm tra Team Today.</li>
          <li>Đồng bộ tự động chạy mỗi ngày một lần lúc 00:00 UTC (trong khung 7 giờ sáng Việt Nam), kể cả cuối tuần, bằng Vercel Cron. Cần thêm hai Secret trên Vercel: <code>CRON_SECRET</code> và <code>FIREBASE_SERVICE_ACCOUNT</code>.</li>
          <li>Sau lần Apply đầu tiên, bật ô “Daily sync” nếu muốn thay đổi đã ghép đúng được tự áp dụng. Mục thiếu hoặc mâu thuẫn luôn chờ bạn xem.</li>
          <li>Bấm <b>Refresh now</b> khi cần đọc ngay. Quá 26 giờ không đọc được sẽ hiện “Stale”.</li>
        </ol>
      </details>
    </div>
  );
};
