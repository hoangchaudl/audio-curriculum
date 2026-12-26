// Google Sheets refresh inside the Import deadlines dialog: Refresh, check the
// differences, Apply selected. Nothing is written before Apply.
import React, { useEffect, useState } from 'react';
import { input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import { Banner } from '../pages';
import { SheetMeta, saveSheetMeta, useSheetMeta } from './data';
import { Board, STAGE_LABEL, hours, slug, todayInVietnam } from './model';
import { Diff, DiffKind, diffDeadlines, mapSheetHeaders, planSheetApply } from './imports';
import { CLIENT_ID, SHEET_URL, SheetError, connect, demoSheet, disconnect, isConnected, loadGoogle, readSheet } from './sheets';
import type { Run } from './Planner';

const DEMO = !CLIENT_ID;
// Invented rows may only be applied against the local emulators.
const DEMO_APPLY = import.meta.env.VITE_FIREBASE_EMULATORS === 'true';

interface Read { values: string[][]; at: string }
// Kept while the page is open, so a failed refresh can still show the older read.
let lastRead: Read | null = null;

const GROUPS: [DiffKind, string][] = [
  ['conflict', 'Conflict'], ['changed', 'Changed'], ['new', 'New'], ['missing', 'Missing date'], ['invalid', 'Invalid'], ['unchanged', 'Unchanged'],
];
const defaultPick = (d: Diff, today: string) => d.writable && (d.kind === 'new' || d.kind === 'changed') && !d.row.assumedYear && d.row.due >= today;

export const DeadlineSheet: React.FC<{
  board: Board; run: Run; busy: boolean; onClose: () => void; onReview: () => void; onSnapshot: () => void;
}> = ({ board, run, busy, onClose, onReview, onSnapshot }) => {
  const t = useT();
  const meta = useSheetMeta();
  const today = todayInVietnam();
  const [read, setRead] = useState<Read | null>(lastRead);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [connected, setConnected] = useState(isConnected);
  const [picked, setPicked] = useState<Map<string, string>>(new Map()); // task id -> signature seen
  const [aliases, setAliases] = useState<Record<string, string>>({}); // approved here, saved on apply
  const [filter, setFilter] = useState({ q: '', batch: '', from: '', to: '' });
  const [estimate, setEstimate] = useState('6');
  const [mixHours, setMixHours] = useState('2');
  const [yearOk, setYearOk] = useState(false);
  useEffect(() => { if (!DEMO) loadGoogle().catch(() => {}); }, []);

  const allAliases = { ...meta.aliases, ...aliases };
  const headers = read ? mapSheetHeaders(read.values[0] ?? []) : null;
  const headerError = !!headers && (headers.missing.length > 0 || headers.repeated.length > 0);
  const diffs = read && !headerError ? diffDeadlines(read.values, board, today, allAliases) : [];
  const titles = [...new Map(board.tasks.map(x => [x.titleId, x.title])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'vi'));

  const preselect = (values: string[][], known: Record<string, string>) => new Map(
    diffDeadlines(values, board, today, known).filter(d => defaultPick(d, today)).map(d => [d.key, d.signature]));

  const refresh = async () => {
    setReading(true); setError('');
    try {
      if (!DEMO && !isConnected()) await connect();
      const next = { values: DEMO ? demoSheet() : await readSheet(), at: new Date().toISOString() };
      lastRead = next;
      setRead(next);
      setYearOk(false);
      const found = mapSheetHeaders(next.values[0] ?? []);
      setPicked(found.missing.length || found.repeated.length ? new Map()
        : preselect(next.values, allAliases));
    } catch (e) {
      if (!(e instanceof SheetError)) console.error('Planner: sheet', e);
      setError(e instanceof SheetError ? e.message : 'The sheet could not be read. Check the sheet ID, tab name and range.');
      setPicked(new Map());
    } finally {
      setConnected(isConnected());
      setReading(false);
    }
  };

  const q = slug(filter.q);
  const shown = diffs.filter(d => (!q || slug(`${d.row.title} ${d.row.label}`).includes(q)) && (!filter.batch || d.row.batch === filter.batch)
    && (!filter.from || d.row.due >= filter.from) && (!filter.to || (!!d.row.due && d.row.due <= filter.to)));
  const batches = [...new Set(diffs.map(d => d.row.batch).filter(Boolean))].sort();
  const chosen = diffs.filter(d => d.writable && picked.has(d.key));
  const needsYear = chosen.some(d => d.row.assumedYear);
  const stale = !!error && !!read;
  const newAliases = Object.keys(aliases).length > 0;

  const apply = async () => {
    if (!read) return;
    const ok = await run('Apply sheet deadlines',
      b => planSheetApply(b, read.values, today, allAliases, picked, Math.round(Number(estimate) * 60), Math.round(Number(mixHours) * 60)));
    if (!ok) return;
    const next: SheetMeta = { readAt: read.at, appliedAt: new Date().toISOString(), ...(newAliases ? { aliases } : {}) };
    // The deadlines are saved by now; a failure here only loses the timestamps.
    try { await saveSheetMeta(next); } catch (e) { console.error('Planner: sheet metadata', e); }
    onClose();
  };

  const toggle = (d: Diff, on: boolean) => setPicked(m => { const n = new Map(m); if (on) n.set(d.key, d.signature); else n.delete(d.key); return n; });
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '—');
  const name = (id: string) => board.people.find(p => p.id === id)?.name ?? id;

  const item = (d: Diff) => {
    const { row, task } = d;
    const info = ([['External CR1', row.externalCr1], ['Final', row.final], ['Voice Ready', row.voiceReady], ['Delivery Batch', row.batch], ['Pod', row.pod]] as const).filter(x => x[1]);
    return (
      <li key={d.key} className="border-t p-2 flex gap-2">
        <input type="checkbox" className="mt-0.5" disabled={!d.writable} checked={d.writable && picked.has(d.key)} onChange={e => toggle(d, e.target.checked)} aria-label={`${row.title} ${row.label}`} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p><b className="text-sm">{row.title} {row.label}</b> <span className="text-gray-500">· {t('Sheet row {n}', { n: row.line })}</span></p>
          {d.kind !== 'invalid' && (
            <p className="font-semibold">
              Internal CR1: {task && row.due && row.due !== task.sheetDue ? <>{task.sheetDue || '—'} → {row.due}</> : row.due || t('Unknown')}
              {row.assumedYear && ` (${t('year assumed')})`}
            </p>
          )}
          {row.errors.length > 0 && <p className="text-ember font-semibold">{row.errors.map(x => t(x)).join(', ')}</p>}
          {info.length > 0 && <p className="text-gray-600">{info.map(([k, v]) => `${t(k)} ${v}`).join(' · ')}</p>}
          {d.kind === 'conflict' && task && (
            <p className="text-ember font-semibold">
              {task.trackerDue ? t('Tracker date {date} stays in force over the sheet.', { date: d.held }) : t('Hand-set date {date} stays in force: {reason}', { date: d.held, reason: task.dueReason })}
              {' '}<button type="button" className="underline" onClick={onReview}>{t('Review changes')}</button>
              {' '}<button type="button" className="underline" onClick={onSnapshot}>{t('Import Tracker snapshot')}</button>
            </p>
          )}
          {d.late.length > 0 && <p className="text-ember font-semibold">⚠ {t('Needs review')}: {t('booked after the new date; nothing is moved.')}</p>}
          {task && d.bookings.length > 0 && (
            <p className="text-gray-600">{t(STAGE_LABEL[task.stage])}: {d.bookings.map(b => `${name(b.memberId)} ${b.date} ${hours(b.minutes)}`).join(' · ')}</p>
          )}
          {!task && d.kind !== 'invalid' && !board.tasks.some(x => x.titleId === slug(row.title)) && titles.length > 0 && (
            <label className="block text-gray-600">{t('Same as a title already on the board?')}{' '}
              <select value={aliases[slug(row.title)] ?? meta.aliases?.[slug(row.title)] ?? ''} className={`${input} !w-auto !text-xs !py-0.5`}
                onChange={e => {
                  const next = { ...aliases, [slug(row.title)]: e.target.value || slug(row.title) };
                  setAliases(next); setPicked(preselect(read!.values, { ...meta.aliases, ...next }));
                }}>
                <option value="">{t('No, a new title')}</option>{titles.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
              </select>
            </label>
          )}
        </div>
      </li>
    );
  };

  const section = (key: string, label: string, list: Diff[], open: boolean) => list.length > 0 && (
    <details key={key} open={open} className="border rounded-xl text-xs">
      <summary className="p-2 font-bold cursor-pointer">{label} ({list.length})</summary>
      <ul>{list.map(item)}</ul>
    </details>
  );

  return (
    <section className="space-y-2 border rounded-2xl p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-bold text-sm mr-auto">
          Google Sheets {DEMO && <span className="ml-1 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-200 text-[10px] font-bold px-2 py-0.5">{t('Demo')}</span>}
        </h3>
        {!DEMO && !connected && <button type="button" disabled={reading} className={secondaryBtn} onClick={refresh}>{t('Connect Google Sheets')}</button>}
        {!DEMO && connected && <button type="button" className={secondaryBtn} onClick={() => { disconnect(); setConnected(false); }}>{t('Disconnect')}</button>}
        <button type="button" disabled={reading || busy} className={`${primaryBtn} disabled:opacity-50`} onClick={refresh}>{t(reading ? 'Loading…' : 'Refresh deadlines')}</button>
      </div>
      <p className="text-xs text-gray-600">
        {DEMO ? t('Demo rows, not your sheet. Google sign-in is not configured yet.') : <a href={SHEET_URL} target="_blank" rel="noreferrer" className="underline">{t('Read-only, with your own Google account.')}</a>}
        {' '}{t('Last applied {applied} (sheet read {read}).', { applied: when(meta.appliedAt), read: when(meta.readAt) })}
      </p>
      {error && <Banner tone="error">{t(error)}</Banner>}
      {stale && <Banner>{t('Showing the older read from {date}. Refresh successfully before applying.', { date: when(read!.at) })}</Banner>}
      {headerError && (
        <Banner tone="error">
          {headers!.missing.length > 0 && <p>{t('Missing headers in row 2: {names}', { names: headers!.missing.join(', ') })}</p>}
          {headers!.repeated.length > 0 && <p>{t('Repeated headers in row 2: {names}', { names: headers!.repeated.join(', ') })}</p>}
        </Banner>
      )}
      {read && !headerError && <>
        <p role="status" className="text-xs font-semibold">
          {t('Read {date}', { date: when(read.at) })} · {GROUPS.map(([k, label]) => `${t(label)} ${diffs.filter(d => d.kind === k).length}`).join(' · ')}
        </p>
        <div className="flex flex-wrap gap-2 text-xs font-semibold text-gray-600">
          <input type="search" aria-label={t('Search title')} placeholder={t('Search title')} value={filter.q} onChange={e => setFilter({ ...filter, q: e.target.value })} className={`${input} !w-40`} />
          <select aria-label={t('Delivery Batch')} value={filter.batch} onChange={e => setFilter({ ...filter, batch: e.target.value })} className={`${input} !w-auto`}>
            <option value="">{t('All batches')}</option>{batches.map(b => <option key={b}>{b}</option>)}
          </select>
          <label className="flex items-center gap-1">{t('From')}<input type="date" value={filter.from} onChange={e => setFilter({ ...filter, from: e.target.value })} className={`${input} !w-auto`} /></label>
          <label className="flex items-center gap-1">{t('To')}<input type="date" value={filter.to} onChange={e => setFilter({ ...filter, to: e.target.value })} className={`${input} !w-auto`} /></label>
        </div>
        {shown.length < diffs.length && <p className="text-xs text-gray-500">{t('{count} rows hidden by the filters.', { count: diffs.length - shown.length })}</p>}
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {GROUPS.map(([kind, label]) => {
            const list = shown.filter(d => d.kind === kind);
            if (kind !== 'new') return section(kind, t(label), list, kind !== 'unchanged');
            // Old trailers that never reached the board are history: kept, but folded away.
            return [
              section(kind, t(label), list.filter(d => d.row.due >= today), true),
              section('past', t('New, date already past'), list.filter(d => d.row.due < today), false),
            ];
          })}
        </div>
        <div className="flex flex-wrap items-end gap-3 text-xs font-bold text-gray-600">
          <label>{t('Estimate (hours)')}<input type="number" min={0.25} step={0.25} value={estimate} onChange={e => setEstimate(e.target.value)} className={`${input} !w-28 block`} /></label>
          <label>{t('Mix/Master estimate (hours, 0 = none)')}<input type="number" min={0} step={0.25} value={mixHours} onChange={e => setMixHours(e.target.value)} className={`${input} !w-28 block`} /></label>
        </div>
        {needsYear && <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={yearOk} onChange={e => setYearOk(e.target.checked)} />{t('I checked the years that were assumed')}</label>}
        {DEMO && !DEMO_APPLY && <p className="text-xs font-semibold text-ember">{t('Demo rows cannot be applied here.')}</p>}
        <button type="button" className={`${primaryBtn} disabled:opacity-50`} onClick={apply}
          disabled={busy || reading || stale || (!chosen.length && !newAliases) || (needsYear && !yearOk) || (DEMO && !DEMO_APPLY)}>
          {t('Apply selected ({count})', { count: chosen.length })}
        </button>
      </>}
    </section>
  );
};
