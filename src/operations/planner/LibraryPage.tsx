// Title & Experience Library (leadership and admins only).
import React, { useState } from 'react';
import { Archive, ExternalLink, Pencil, RotateCcw } from 'lucide-react';
import { card, input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import { OpsAccess, OpsContent, OpsMember, canSeeLeadership, isHttpUrl } from '../model';
import { friendlyError, useOpsMembers } from '../data';
import { Banner } from '../pages';
import { useTitleCatalog } from '../titleCatalog';
import { useBoard } from './data';
import { Dialog, Field } from './dialogs';
import { ImportDialog } from './LibraryImport';
import { saveDoc, saveSuggestion, undoImport, useLibrary } from './libraryData';
import {
  COMPLEXITY, COMPLEXITY_LABEL, Credit, FORMATS, FORMAT_LABEL, Format, Library, LibraryTitle, ROLE_LABEL, Role, STATUS_LABEL,
  WorkStatus, Suggestion, blankTitle, contributorKey, fromPlanner, liveCredits, memberStats, nameKey, suggestedGenres, unresolved, unverified,
} from './library';
import { PlanError, STAGE_LABEL, deaccent, effectiveDue, slug } from './model';

const chip = 'text-[10px] font-bold rounded-full px-1.5 py-0.5 bg-sky text-navy whitespace-nowrap';
const Chips: React.FC<{ items: string[] }> = ({ items }) => <span className="inline-flex flex-wrap gap-1">{items.map(x => <span key={x} className={chip}>{x}</span>)}</span>;
const uniq = <T,>(a: T[]) => [...new Set(a)];
const lines = (s: string) => uniq(s.split('\n').map(x => x.trim()).filter(Boolean));
const Link: React.FC<{ url: string }> = ({ url }) => (/^https?:\/\//i.test(url) && isHttpUrl(url)
  ? <a href={url} target="_blank" rel="noopener noreferrer" className="underline break-all">{url}</a> : <span className="break-all">{url}</span>);

type Open = { kind: 'title'; id: string } | { kind: 'newTitle' } | { kind: 'credit'; credit?: Credit; titleId?: string; memberId?: string } | { kind: 'import' };

export const LibraryPage: React.FC<{ uid: string; email: string; access: OpsAccess; content: OpsContent[] }> = ({ access, ...props }) => {
  const t = useT();
  return canSeeLeadership(access) ? <LibraryView {...props} /> : <p className="text-sm text-gray-600">{t('Only leadership and admins see the Title Library.')}</p>;
};

const LibraryView: React.FC<{ uid: string; email: string; content: OpsContent[] }> = ({ uid, email, content }) => {
  const t = useT();
  const data = useLibrary(true);
  const members = useOpsMembers(true);
  const { board, logs, loaded: boardLoaded, error: boardError } = useBoard(true, email);
  const [tab, setTab] = useState<'titles' | 'people'>('titles');
  const [open, setOpen] = useState<Open | null>(null);
  const [message, setMessage] = useState<{ tone?: 'error'; text: string; values?: Record<string, number>; undo?: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const { library, last } = data;

  if (data.error || members.error) return <Banner tone="error">{t(data.error ?? members.error!)}</Banner>;
  if (!data.loaded || !members.loaded) return <p role="status" className="text-sm text-gray-400 font-bold">{t('Loading…')}</p>;

  const nameOf = (c: { memberId: string; memberName: string }) => members.items.find(m => m.id === c.memberId)?.name || c.memberName;
  const fail = (e: unknown) => setMessage({ tone: 'error', text: e instanceof PlanError ? e.message : friendlyError(e) });
  const setArchived = async (c: Credit, archived: boolean) => {
    setBusy(true);
    try {
      await saveDoc('libraryCredits', { ...c, archived }, c.v);
      setMessage(archived ? { text: 'Credit archived.', undo: () => setArchived({ ...c, archived, v: c.v + 1 }, false) } : { text: 'Credit restored.' });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const undoLast = async () => {
    if (!last || !window.confirm(t('Undo the last import? Records changed since then are kept.'))) return;
    setBusy(true);
    try {
      const kept = await undoImport(last);
      setMessage({ text: 'Import undone. {count} changed or shared documents were kept.', values: { count: kept } });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  // Waits for every slice: half-loaded time logs would name the wrong people.
  const pending = boardLoaded && !boardError
    ? fromPlanner(library, board, logs, id => members.items.find(m => m.id === id)?.name || id) : [];
  const decide = async (s: Suggestion, skip: boolean) => {
    setBusy(true);
    try {
      await saveSuggestion(s, skip);
      setMessage({ text: skip ? 'Suggestion skipped. It is kept as an archived credit.' : 'Credit added.' });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const live = liveCredits(library.credits);
  const stats = [
    ['Titles', library.titles.length], ['Source records', live.length],
    ['Contributors', new Set(live.filter(c => c.memberId).map(c => c.memberId)).size], ['Unresolved', live.filter(unresolved).length],
  ] as const;
  // One line per credit. Only exceptions get a chip: most are completed, matched and reviewed.
  const creditRow = (c: Credit, show: 'member' | 'title') => {
    const name = show === 'member' ? nameOf(c) : library.titles.find(x => x.id === c.titleId)?.name ?? c.titleId;
    const source = c.src?.source;
    const action = 'p-2 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-sky disabled:opacity-50';
    return (
      <li key={c.id} className={`grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3 ${c.archived ? 'opacity-60' : ''}`}>
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {show === 'title'
              ? <button className="text-sm font-bold text-gray-900 text-left hover:underline" onClick={() => setOpen({ kind: 'title', id: c.titleId })}>{name}</button>
              : <b className="text-sm text-gray-900">{name}</b>}
            {c.status !== 'done' && <span className={chip}>{t('Status')}: {t(STATUS_LABEL[c.status])}</span>}
            {!c.memberId && <span className={chip}>{t('Account not matched yet')}</span>}
            {unverified(c) && <span className={chip}>{t('Needs review')}</span>}
            {c.archived && <span className={chip}>{t('Archived')}</span>}
          </div>
          <p className="text-xs text-gray-500">{t(ROLE_LABEL[c.role])}, {(c.formats.length ? c.formats : ['unknown' as const]).map(f => t(FORMAT_LABEL[f])).join(' + ')}</p>
        </div>
        <div className="row-start-2 sm:row-start-1 sm:col-start-2 min-w-0 text-sm break-words">
          <p className={c.scope ? 'font-semibold text-gray-900' : 'text-gray-500'}><span className="sr-only">{t('Scope')}: </span>{c.scope || t('Scope not recorded')}</p>
          {c.note && <p className="text-xs text-gray-600">{t('Private note')}: {c.note}</p>}
        </div>
        <div className="row-start-1 col-start-2 sm:col-start-3 flex items-center">
          {source && (/^https?:\/\//i.test(source) && isHttpUrl(source)
            ? <a href={source} target="_blank" rel="noopener noreferrer" className={action} aria-label={`${t('Open source')}: ${name}`} title={source}><ExternalLink className="w-4 h-4" /></a>
            : <span className="text-xs text-gray-500 break-all max-w-32">{source}</span>)}
          <button className={action} onClick={() => setOpen({ kind: 'credit', credit: c })} aria-label={`${t('Edit')}: ${name}`} title={t('Edit')}><Pencil className="w-4 h-4" /></button>
          <button className={action} disabled={busy} onClick={() => setArchived(c, !c.archived)} aria-label={`${t(c.archived ? 'Restore' : 'Archive')}: ${name}`} title={t(c.archived ? 'Restore' : 'Archive')}>
            {c.archived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
          </button>
        </div>
      </li>
    );
  };
  const creditList = `${card} !p-0 divide-y divide-gray-200`;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="font-bold text-2xl text-gray-900 tracking-tight">{t('Title Library')}</h1>
          <p className="text-sm text-gray-600">{t('Self-reported production history. It is not a measure of skill, hours or current ownership.')}</p>
        </div>
        <a href="#/planner" className={secondaryBtn}>{t('Resource Planner')}</a>
        {last && !last.undone && <button disabled={busy} onClick={undoLast} className={secondaryBtn}>{t('Undo last import')}</button>}
        <button onClick={() => setOpen({ kind: 'import' })} className={secondaryBtn}>{t('Import JSON')}</button>
        <button onClick={() => setOpen({ kind: 'newTitle' })} className={primaryBtn}>＋ {t('Add title')}</button>
      </header>

      {message && (
        <Banner tone={message.tone}>{t(message.text, message.values)}{message.undo && <button className="ml-3 underline font-bold" onClick={message.undo}>{t('Undo')}</button>}</Banner>
      )}

      {pending.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold text-gray-900">{t('Finished in the planner, waiting for approval ({n})', { n: pending.length })}</h2>
          <ul className={`${creditList} max-h-96 overflow-y-auto`}>
            {pending.map(s => {
              const name = s.newTitle?.name ?? library.titles.find(x => x.id === s.credit.titleId)?.name ?? s.credit.titleId;
              return (
                <li key={s.credit.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="mr-auto min-w-0">
                    <p className="text-sm text-gray-900"><b>{s.credit.memberName}</b>, {name} {s.newTitle && <span className={chip}>{t('New title')}</span>}</p>
                    <p className="text-xs text-gray-500 break-words">{t(ROLE_LABEL[s.credit.role])}. {t('Scope')}: {s.credit.scope}</p>
                  </div>
                  <button disabled={busy} className={secondaryBtn} onClick={() => decide(s, false)} aria-label={`${t('Approve')}: ${s.credit.memberName}, ${name}`}>{t('Approve')}</button>
                  {s.loadedV === 0 && <button disabled={busy} className="text-sm font-semibold underline text-gray-600" onClick={() => decide(s, true)} aria-label={`${t('Skip')}: ${s.credit.memberName}, ${name}`}>{t('Skip')}</button>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {stats.map(([label, n]) => <div key={label} className={`${card} !p-3`}><dt className="text-xs font-bold text-gray-500">{t(label)}</dt><dd className="text-2xl font-bold text-gray-900">{n}</dd></div>)}
      </dl>

      <div className="flex gap-2" role="group">
        {(['titles', 'people'] as const).map(x => <button key={x} aria-pressed={tab === x} onClick={() => setTab(x)} className={tab === x ? primaryBtn : secondaryBtn}>{t(x === 'titles' ? 'Titles' : 'Experience by member')}</button>)}
      </div>

      {tab === 'titles'
        ? <Titles library={library} nameOf={nameOf} onOpen={id => setOpen({ kind: 'title', id })} />
        : <People library={library} members={members.items} creditRow={c => creditRow(c, 'title')} creditList={creditList}
          onTitle={id => setOpen({ kind: 'title', id })} onAdd={memberId => setOpen({ kind: 'credit', memberId })} />}

      {open?.kind === 'title' && library.titles.some(x => x.id === open.id) && (
        <TitleDialog key={open.id} title={library.titles.find(x => x.id === open.id)!} library={library} board={board} content={content}
          creditRow={c => creditRow(c, 'member')} creditList={creditList} notice={message} onAdd={() => setOpen({ kind: 'credit', titleId: open.id })} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'newTitle' && <NewTitle library={library} onClose={() => setOpen(null)} onSaved={id => setOpen({ kind: 'title', id })} />}
      {open?.kind === 'credit' && <CreditDialog library={library} members={members.items} {...open} onClose={() => setOpen(open.titleId ? { kind: 'title', id: open.titleId } : null)} />}
      {open?.kind === 'import' && <ImportDialog uid={uid} library={library} members={members.items} onClose={() => setOpen(null)} />}
    </div>
  );
};

const Titles: React.FC<{ library: Library; nameOf: (c: Credit) => string; onOpen: (id: string) => void }> = ({ library, nameOf, onOpen }) => {
  const t = useT();
  const [f, setF] = useState({ q: '', genre: '', format: '', who: '', review: '' });
  const live = liveCredits(library.credits);
  const all = library.titles.map(title => {
    const credits = live.filter(c => c.titleId === title.id);
    return {
      title, credits,
      formats: uniq(credits.flatMap(c => (c.formats.length ? c.formats : ['unknown' as const]))),
      people: uniq(credits.map(c => nameOf(c))).sort((a, b) => a.localeCompare(b, 'vi')),
      open: credits.some(unresolved),
    };
  });
  const q = deaccent(f.q.trim());
  const rows = all.filter(r =>
    (!q || [r.title.name, ...r.title.aliases].some(n => deaccent(n).includes(q)))
    && (!f.genre || r.title.genreTags.includes(f.genre) || r.title.category === f.genre)
    && (!f.format || r.formats.includes(f.format as Format))
    && (!f.who || r.credits.some(c => contributorKey(c) === f.who))
    && (!f.review || (f.review === 'open' ? r.open : f.review === 'reviewed' ? r.title.reviewed : !r.title.reviewed)));
  const genres = uniq(library.titles.flatMap(x => [...x.genreTags, x.category].filter(Boolean))).sort();
  const who = [...new Map(live.map(c => [contributorKey(c), nameOf(c)]))].sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(x => ({ ...x, [k]: e.target.value }));
  const select = (k: keyof typeof f, label: string, options: [string, string][]) => (
    <select aria-label={t(label)} value={f[k]} onChange={set(k)} className={`${input} !w-auto`}>
      <option value="">{t(label)}: {t('All')}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input type="search" aria-label={t('Search title or alias')} placeholder={t('Search title or alias')} value={f.q} onChange={set('q')} className={`${input} !w-full sm:!w-56`} />
        {select('genre', 'Genre', genres.map(g => [g, g]))}
        {select('format', 'Format', [...FORMATS, 'unknown' as const].map(x => [x, t(FORMAT_LABEL[x])]))}
        {select('who', 'Contributor', who)}
        {select('review', 'Review', [['open', t('Has unresolved items')], ['unreviewed', t('Not reviewed')], ['reviewed', t('Reviewed')]])}
      </div>
      {!rows.length && <p className="text-sm text-gray-600">{t(library.titles.length ? 'No titles match.' : 'No titles yet. Import the history file or add a title.')}</p>}
      {rows.length > 0 && (
        <div className={`${card} !p-0 overflow-x-auto hidden md:block`}>
          <table className="w-full text-sm">
            <thead className="text-left text-xs"><tr>{['Title', 'Genre', 'Format', 'Contributors', 'Records'].map(h => <th key={h} scope="col" className="p-2.5 border-b">{t(h)}</th>)}</tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.title.id} className="border-b last:border-0 align-top">
                  <td className="p-2.5"><button onClick={() => onOpen(r.title.id)} className="font-bold text-left hover:underline">{r.title.name}</button>{r.open && <span className="block text-xs text-ember">⚠ {t('Unresolved')}</span>}</td>
                  <td className="p-2.5"><Chips items={[...r.title.genreTags, r.title.category].filter(Boolean)} /></td>
                  <td className="p-2.5">{r.formats.map(x => t(FORMAT_LABEL[x])).join(', ') || '—'}</td>
                  <td className="p-2.5">{r.people.join(', ') || t('No recorded history')}</td>
                  <td className="p-2.5">{r.credits.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ul className="space-y-2 md:hidden">
        {rows.map(r => (
          <li key={r.title.id}>
            <button onClick={() => onOpen(r.title.id)} className={`${card} !p-3 w-full text-left space-y-1`}>
              <span className="block font-bold text-gray-900">{r.title.name}</span>
              <Chips items={[...r.title.genreTags, r.title.category].filter(Boolean)} />
              <span className="block text-xs text-gray-600">{r.people.join(', ') || t('No recorded history')}</span>
              <span className="block text-xs text-gray-500">{r.formats.map(x => t(FORMAT_LABEL[x])).join(', ')}{r.open && ` · ⚠ ${t('Unresolved')}`}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

const People: React.FC<{
  library: Library; members: OpsMember[]; creditRow: (c: Credit) => React.ReactNode; creditList: string; onTitle: (id: string) => void; onAdd: (memberId: string) => void;
}> = ({ library, members, creditRow, creditList, onTitle, onAdd }) => {
  const t = useT();
  const [picked, setPicked] = useState('');
  const [genre, setGenre] = useState('');
  const [archived, setArchived] = useState(false);
  // Alphabetical: this is a lookup, not a leaderboard.
  const people = new Map<string, { id: string; name: string; engineer: boolean }>();
  for (const m of members) if (m.active && (m.title === 'sound_designer' || m.title === 'audio_engineer')) people.set(m.id, { id: m.id, name: m.name || m.email, engineer: m.title === 'audio_engineer' });
  for (const c of library.credits) {
    const key = contributorKey(c);
    if (!people.has(key)) people.set(key, { id: key, name: members.find(m => m.id === c.memberId)?.name || c.memberName, engineer: false });
  }
  const list = [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  const person = people.get(picked) ?? list.find(p => library.credits.some(c => contributorKey(c) === p.id)) ?? list[0];
  if (!person) return <p className="text-sm text-gray-600">{t('No active members. An Audio Hub admin adds them on the Access page.')}</p>;
  const credits = library.credits.filter(c => contributorKey(c) === person.id);
  const stats = memberStats(library, credits);
  const titleName = (c: Credit) => library.titles.find(x => x.id === c.titleId)?.name ?? '';
  const inGenre = stats.genres.find(g => g[0] === genre)?.[1];
  const shown = credits.filter(c => (archived || !c.archived) && (!inGenre || inGenre.some(x => x.id === c.titleId)))
    .sort((a, b) => titleName(a).localeCompare(titleName(b)));
  const checked = shown.filter(c => !unverified(c)), unchecked = shown.filter(unverified);
  const max = Math.max(1, ...stats.genres.map(g => g[1].length));

  return (
    <div className="space-y-3">
      <label className="block text-xs font-bold text-gray-600 sm:max-w-xs">{t('Person')}
        <select value={person.id} onChange={e => { setPicked(e.target.value); setGenre(''); }} className={`${input} mt-1`}>
          {list.map(p => <option key={p.id} value={p.id}>{p.name}{members.some(m => m.id === p.id) ? '' : ` (${t('Account not matched yet')})`}</option>)}
        </select>
      </label>
      <div className={`${card} !p-4 space-y-3`}>
        <p className="text-sm font-bold text-gray-900">{t('{titles} distinct titles · {records} records', { titles: stats.titles, records: stats.records })}</p>
        <p className="flex flex-wrap gap-2 text-xs font-semibold text-gray-700">
          {stats.formats.map(([f, n]) => <span key={f} className={chip}>{t(FORMAT_LABEL[f])}: {n} {t('records')}</span>)}
        </p>
        {person.engineer ? <p className="text-sm text-gray-600">{t('Engineer: available for Mix/Master and Creative; not matched by genre.')}</p> : (
          <div className="space-y-1">
            <h2 className="text-xs font-bold text-gray-700 uppercase">{t('Distinct titles per genre')}</h2>
            {!stats.genres.length && <p className="text-sm text-gray-500">{t('No recorded history.')}</p>}
            {stats.genres.map(([g, titles]) => (
              <button key={g} onClick={() => setGenre(x => (x === g ? '' : g))} aria-pressed={genre === g}
                className={`grid grid-cols-[7rem_1fr_2rem] items-center gap-2 w-full text-left text-xs rounded-lg px-1 py-0.5 ${genre === g ? 'bg-sky' : 'hover:bg-sky/50'}`}>
                <span className="font-semibold truncate">{g}</span>
                <span aria-hidden="true" className="h-3 rounded-full bg-brand" style={{ width: `${(titles.length / max) * 100}%` }} />
                <span className="text-right font-bold">{titles.length}</span>
              </button>
            ))}
          </div>
        )}
        {inGenre && <p className="text-sm text-gray-700">{t('{genre} titles', { genre })}: {inGenre.map((x, i) => <React.Fragment key={x.id}>{i > 0 && ', '}<button className="underline" onClick={() => onTitle(x.id)}>{x.name}</button></React.Fragment>)}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-bold text-gray-900 mr-auto">{t('Credits')}</h2>
        <label className="text-xs font-semibold flex items-center gap-1.5"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />{t('Show archived')}</label>
        {members.some(m => m.id === person.id) && <button className={secondaryBtn} onClick={() => onAdd(person.id)}>＋ {t('Add credit')}</button>}
      </div>
      {checked.length > 0 && <ul className={creditList}>{checked.map(creditRow)}</ul>}
      {unchecked.length > 0 && <><h3 className="font-bold text-sm text-gray-700">{t('Unverified, not counted')}</h3><ul className={creditList}>{unchecked.map(creditRow)}</ul></>}
    </div>
  );
};

const useSave = (onDone: () => void) => {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (work: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await work(); onDone(); } catch (e) { setError(e instanceof PlanError ? e.message : friendlyError(e)); } finally { setBusy(false); }
  };
  return { error, busy, save };
};

const NewTitle: React.FC<{ library: Library; onClose: () => void; onSaved: (id: string) => void }> = ({ library, onClose, onSaved }) => {
  const t = useT();
  const [name, setName] = useState('');
  const id = slug(name);
  const taken = library.titles.find(x => x.id === id || [x.name, ...x.aliases].some(n => nameKey(n) === nameKey(name)));
  const { error, busy, save } = useSave(() => onSaved(id));
  return (
    <Dialog title={t('Add title')} onClose={onClose} error={error}>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (id && !taken) save(() => saveDoc('libraryTitles', blankTitle(id, name.trim()), 0)); }}>
        <Field label={t('Title')}><input required maxLength={200} value={name} onChange={e => setName(e.target.value)} className={input} /></Field>
        {taken && <p className="text-xs font-semibold text-ember">⚠ {t('Already in the library: {name}', { name: taken.name })}</p>}
        <button disabled={busy || !id || !!taken} className={`${primaryBtn} disabled:opacity-50`}>{t(busy ? 'Saving…' : 'Save')}</button>
      </form>
    </Dialog>
  );
};

const TitleDialog: React.FC<{
  title: LibraryTitle; library: Library; board: ReturnType<typeof useBoard>['board']; content: OpsContent[];
  creditRow: (c: Credit) => React.ReactNode; creditList: string; notice: { text: string; tone?: 'error'; undo?: () => void } | null; onAdd: () => void; onClose: () => void;
}> = ({ title, library, board, content, creditRow, creditList, notice, onAdd, onClose }) => {
  const t = useT();
  const catalog = useTitleCatalog().titles;
  // Snapshot at open: saving checks this version, so another tab's edit is never overwritten.
  const [f, setF] = useState(() => ({
    v: title.v, name: title.name, aliases: title.aliases.join('\n'), genres: title.genreTags.join(' | '), category: title.category,
    namingCode: title.namingCode, complexity: title.complexity, musicDirection: title.musicDirection, soundDirection: title.soundDirection,
    references: title.references.join('\n'), reviewed: title.reviewed,
  }));
  const [saved, setSaved] = useState(false);
  const { error, busy, save } = useSave(() => { setSaved(true); setF(x => ({ ...x, v: x.v + 1 })); });
  const set = (p: Partial<typeof f>) => { setF(x => ({ ...x, ...p })); setSaved(false); };
  const badLinks = lines(f.references).filter(u => !(/^https?:\/\//i.test(u) && isHttpUrl(u)));
  // A name or alias may belong to one title only, or imports could not tell them apart.
  const mine = [f.name, ...lines(f.aliases)].map(nameKey);
  const clash = library.titles.find(x => x.id !== title.id && [x.name, ...x.aliases].some(n => mine.includes(nameKey(n))));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (badLinks.length || clash || !slug(f.name)) return;
    save(() => saveDoc('libraryTitles', {
      ...title, name: f.name.trim(), // the id stays: a rename never breaks links
      aliases: lines(f.name.trim() === title.name ? f.aliases : `${f.aliases}\n${title.name}`).filter(a => a !== f.name.trim()),
      genreTags: uniq(f.genres.split('|').map(g => g.trim()).filter(Boolean)), category: f.category.trim(),
      namingCode: f.namingCode.trim().toUpperCase(), complexity: f.complexity, musicDirection: f.musicDirection.trim(),
      soundDirection: f.soundDirection.trim(), references: lines(f.references), reviewed: f.reviewed,
    }, f.v));
  };
  const credits = library.credits.filter(c => c.titleId === title.id);
  const hasGenres = f.genres.split('|').map(g => g.trim()).filter(Boolean);
  const fromLinks = suggestedGenres([...title.sources, ...lines(f.references), ...credits.map(c => c.src?.source ?? '')], hasGenres);
  const tasks = board.tasks.filter(x => x.titleId === title.id);
  const names = [title.name, ...title.aliases].map(nameKey);
  const assignments = content.filter(c => c.type === 'naming' && c.status === 'published'
    && (names.includes(nameKey(c.title)) || (!!title.namingCode && c.namingCode === title.namingCode)));
  return (
    <Dialog title={title.name} onClose={onClose} error={error} wide>
      {title.aliases.length > 0 && <p className="text-xs text-gray-600">{t('Also known as')}: {title.aliases.join(', ')}</p>}
      <p><Chips items={[...title.genreTags, title.category].filter(Boolean)} /></p>
      {title.sources.length > 0 && <ul className="text-xs">{title.sources.map(u => <li key={u}><Link url={u} /></li>)}</ul>}
      <section className="space-y-2">
        <div className="flex items-center gap-2"><h3 className="font-bold text-sm mr-auto">{t('Recorded contributors')}</h3><button className={secondaryBtn} onClick={onAdd}>＋ {t('Add credit')}</button></div>
        {notice && <Banner tone={notice.tone}>{t(notice.text)}{notice.undo && <button className="ml-3 underline font-bold" onClick={notice.undo}>{t('Undo')}</button>}</Banner>}
        {credits.length ? <ul className={creditList}>{credits.map(creditRow)}</ul> : <p className="text-sm text-gray-600">{t('No recorded history')}</p>}
      </section>
      {(tasks.length > 0 || assignments.length > 0) && (
        <section className="space-y-1 text-xs">
          <h3 className="font-bold text-sm">{t('Current assignments (separate from history)')}</h3>
          {assignments.map(a => <p key={a.id}>{t('Title Assignment')}: {(a.assignees ?? '').split('\n').filter(Boolean).join(', ') || '—'}</p>)}
          {tasks.map(x => <p key={x.id}>{x.label || x.kind} · {t(STAGE_LABEL[x.stage])} · {effectiveDue(x) || t('No due date')} · {uniq(board.bookings.filter(b => b.taskId === x.id && !b.removal).map(b => board.people.find(p => p.id === b.memberId)?.name ?? b.memberId)).join(', ') || t('Unallocated')}</p>)}
        </section>
      )}
      <form onSubmit={submit} className="space-y-2 border-t pt-3">
        <h3 className="font-bold text-sm">{t('Title details')}</h3>
        <div className="grid sm:grid-cols-2 gap-2">
          <Field label={t('Title')}><input required maxLength={200} value={f.name} onChange={e => set({ name: e.target.value })} className={input} /></Field>
          <Field label={t('Genres, separated by |')}><input value={f.genres} onChange={e => set({ genres: e.target.value })} className={input} /></Field>
          <Field label={t('Aliases, one per line')}><textarea rows={2} value={f.aliases} onChange={e => set({ aliases: e.target.value })} className={input} /></Field>
          <Field label={t('Project category')}><input maxLength={60} placeholder="Advertising" value={f.category} onChange={e => set({ category: e.target.value })} className={input} /></Field>
          <Field label={t('Naming Builder code')}>
            <input maxLength={10} list="library-codes" value={f.namingCode} onChange={e => set({ namingCode: e.target.value })} className={input} />
            <datalist id="library-codes">{catalog.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</datalist>
          </Field>
          <Field label={t('Audio complexity')}><select value={f.complexity} onChange={e => set({ complexity: e.target.value })} className={input}>{COMPLEXITY.map(c => <option key={c} value={c}>{t(COMPLEXITY_LABEL[c])}</option>)}</select></Field>
          <Field label={t('Music direction')}><textarea rows={3} maxLength={2000} placeholder={t('Unknown')} value={f.musicDirection} onChange={e => set({ musicDirection: e.target.value })} className={input} /></Field>
          <Field label={t('Sound design direction')}><textarea rows={3} maxLength={2000} placeholder={t('Unknown')} value={f.soundDirection} onChange={e => set({ soundDirection: e.target.value })} className={input} /></Field>
        </div>
        {fromLinks.length > 0 && <p className="flex flex-wrap items-center gap-2 text-xs text-gray-600">{t('Genre from the WEBTOON link')}:
          {fromLinks.map(g => <button type="button" key={g} className={secondaryBtn} onClick={() => set({ genres: [...hasGenres, g].join(' | ') })}>＋ {g}</button>)}
        </p>}
        <Field label={t('Reference links, one per line')}><textarea rows={2} value={f.references} onChange={e => set({ references: e.target.value })} className={input} /></Field>
        {clash && <p className="text-xs font-semibold text-ember">⚠ {t('Already in the library: {name}', { name: clash.name })}</p>}
        {badLinks.length > 0 && <p className="text-xs font-semibold text-ember">⚠ {t('Links must start with http:// or https://')}</p>}
        {title.references.length > 0 && <ul className="text-xs">{title.references.map(u => <li key={u}><Link url={u} /></li>)}</ul>}
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={f.reviewed} onChange={e => set({ reviewed: e.target.checked })} />{t('Reviewed')}</label>
        <button disabled={busy || badLinks.length > 0 || !!clash} className={`${primaryBtn} disabled:opacity-50`}>{t(busy ? 'Saving…' : 'Save')}</button>
        {saved && <span role="status" className="ml-2 text-xs font-bold text-gray-600">{t('Saved.')}</span>}
      </form>
    </Dialog>
  );
};

const CreditDialog: React.FC<{ library: Library; members: OpsMember[]; credit?: Credit; titleId?: string; memberId?: string; onClose: () => void }> = (
  { library, members, credit, titleId, memberId, onClose },
) => {
  const t = useT();
  const [f, setF] = useState<Credit>(() => credit ?? {
    id: `hub.${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, memberId: memberId ?? '', memberName: '', titleId: titleId ?? '',
    role: '', status: '', formats: [], scope: '', note: '', archived: false, edited: true, src: null, v: 0,
  });
  const set = (p: Partial<Credit>) => setF(x => ({ ...x, ...p }));
  const { error, busy, save } = useSave(onClose);
  return (
    <Dialog title={t(credit ? 'Edit credit' : 'Add credit')} onClose={onClose} error={error}>
      <form className="space-y-3" onSubmit={e => {
        e.preventDefault();
        const name = members.find(m => m.id === f.memberId)?.name || f.memberName || f.memberId;
        save(() => saveDoc('libraryCredits', { ...f, memberName: name, edited: true }, f.v));
      }}>
        <Field label={t('Person')}>
          <select required={!credit || !!credit.memberId} value={f.memberId} onChange={e => set({ memberId: e.target.value })} className={input}>
            <option value="">{credit && !credit.memberId ? `${credit.memberName} (${t('Account not matched yet')})` : t('Choose…')}</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name || m.email}</option>)}
          </select>
        </Field>
        <Field label={t('Title')}>
          <select required value={f.titleId} onChange={e => set({ titleId: e.target.value })} className={input}>
            <option value="">{t('Choose…')}</option>{library.titles.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        <fieldset className="flex flex-wrap gap-3 text-sm font-semibold">
          <legend className="text-xs font-bold text-gray-600">{t('Format')}</legend>
          {FORMATS.map(x => <label key={x} className="flex items-center gap-1.5"><input type="checkbox" checked={f.formats.includes(x)}
            onChange={e => set({ formats: e.target.checked ? [...f.formats, x] : f.formats.filter(y => y !== x) })} />{t(FORMAT_LABEL[x])}</label>)}
        </fieldset>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('Role')}><select value={f.role} onChange={e => set({ role: e.target.value as Role })} className={input}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></Field>
          <Field label={t('Status')}><select value={f.status} onChange={e => set({ status: e.target.value as WorkStatus })} className={input}>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></Field>
        </div>
        <Field label={t('Scope')}><input maxLength={500} placeholder="EP1–3, T4" value={f.scope} onChange={e => set({ scope: e.target.value })} className={input} /></Field>
        <Field label={t('Private note')}><textarea rows={3} maxLength={2000} value={f.note} onChange={e => set({ note: e.target.value })} className={input} /></Field>
        {f.src && <p className="text-xs text-gray-500">{t('In the source file')}: {[f.src.member, f.src.title, f.src.format, f.src.scope, f.src.role, f.src.status, f.src.genre, f.src.origin, f.src.review].filter(Boolean).join(' · ')}{f.src.source && <> · <Link url={f.src.source} /></>}</p>}
        <button disabled={busy} className={primaryBtn}>{t(busy ? 'Saving…' : 'Save')}</button>
      </form>
    </Dialog>
  );
};
