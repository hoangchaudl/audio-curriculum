// Import JSON: pick a file, map people and titles, preview, confirm, receipt.
// The file is read in the browser and never sent anywhere except as the records the lead confirms.
import React, { useMemo, useState } from 'react';
import { input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import type { OpsMember } from '../model';
import { friendlyError } from '../data';
import { Banner } from '../pages';
import { Dialog } from './dialogs';
import { applyImport } from './libraryData';
import {
  EXCLUDE, Library, Mapping, PENDING, ParsedRow, RESULT_LABEL, Result, countRows, emptyMapping, fileSummary, importChanges, nameKey,
  parseHistory, planImport, stable,
} from './library';
import { PlanError } from './model';

const MAX_BYTES = 2_000_000;
const note = (t: (s: string) => string, n: string) => { const [head, ...rest] = n.split(': '); return rest.length ? `${t(head)}: ${rest.join(': ')}` : t(n); };

export const ImportDialog: React.FC<{ uid: string; library: Library; members: OpsMember[]; onClose: () => void }> = ({ uid, library, members, onClose }) => {
  const t = useT();
  const [rows, setRows] = useState<ParsedRow[] | null>(null);
  const [picks, setPicks] = useState<Mapping>(emptyMapping);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [only, setOnly] = useState<Result | ''>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<{ counts: ReturnType<typeof countRows>; written: number } | null>(null);

  const load = async (file?: File) => {
    setRows(null); setPicks(emptyMapping()); setTicked(new Set()); setReceipt(null); setError('');
    if (!file) return;
    if (file.size > MAX_BYTES) { setError('The file is too large.'); return; }
    const parsed = parseHistory(await file.text());
    if (parsed.error) setError(parsed.error); else setRows(parsed.rows);
  };

  const preview = useMemo(() => (rows ? planImport(library, rows, picks) : null), [library, rows, picks]);
  const records = useMemo(() => rows?.flatMap(r => (r.record ? [r.record] : [])) ?? [], [rows]);
  const names = useMemo(() => [...new Set(records.map(r => r.member))].sort((a, b) => a.localeCompare(b, 'vi')), [records]);
  const chosen = { ...library.mapping.members, ...picks.members };
  const undecided = names.filter(n => !chosen[n] || (![PENDING, EXCLUDE].includes(chosen[n]) && !members.some(m => m.id === chosen[n])));
  const changes = preview && !undecided.length ? importChanges(library, preview, picks, ticked) : [];
  const counts = preview ? countRows(preview.rows) : {};
  const sum = fileSummary(records);

  const confirm = async () => {
    if (!rows || !preview) return;
    setBusy(true); setError('');
    const expected = stable(changes);
    try {
      const written = await applyImport(uid, fresh => {
        const next = importChanges(fresh, planImport(fresh, rows, picks), picks, ticked);
        if (stable(next) !== expected) throw new PlanError('The library changed since this preview. Check the preview again.');
        return next;
      }, counts as Record<string, number>);
      setReceipt({ counts, written });
    } catch (e) {
      setError(e instanceof PlanError ? e.message : friendlyError(e));
    } finally { setBusy(false); }
  };

  const summaryLine = (c: ReturnType<typeof countRows>) => (Object.keys(RESULT_LABEL) as Result[]).filter(k => c[k]).map(k => `${t(RESULT_LABEL[k])}: ${c[k]}`).join(' · ');

  return (
    <Dialog title={t('Import JSON')} onClose={onClose} error={error} wide>
      {receipt ? (
        <div className="space-y-3" role="status">
          <Banner>{t(receipt.written ? 'Import finished. {count} documents written.' : 'Nothing to change. No documents written.', { count: receipt.written })}</Banner>
          <p className="text-sm text-gray-700">{summaryLine(receipt.counts)}</p>
          <p className="text-xs text-gray-500">{t('You can undo the last import from the Title Library.')}</p>
          <button className={primaryBtn} onClick={onClose}>{t('Done')}</button>
        </div>
      ) : (
        <>
          <p className="text-sm text-gray-600">{t('Choose the title history file on this computer. Nothing is saved until you confirm.')}</p>
          <input type="file" accept=".json,application/json" aria-label={t('History file')} onChange={e => load(e.target.files?.[0])} className="text-sm" />
          {preview && (
            <>
              <p className="text-sm font-bold text-gray-800">
                {t('{records} records · {titles} titles · {contributors} contributors · {pairs} member–title pairs', sum)}
              </p>
              <section className="space-y-2">
                <h3 className="font-bold text-sm text-gray-800">{t('1. Who is each name?')}</h3>
                {names.map(name => {
                  const value = chosen[name] ?? '';
                  const same = members.filter(m => nameKey(m.name ?? '') === nameKey(name));
                  const shared = value && ![PENDING, EXCLUDE].includes(value) ? names.filter(n => n !== name && chosen[n] === value) : [];
                  const picked = members.find(m => m.id === value);
                  return (
                    <div key={name} className="grid sm:grid-cols-[1fr_1.4fr] gap-1 sm:gap-3 items-center border-b pb-2">
                      <span className="text-sm font-semibold">{name}</span>
                      <div>
                        <select aria-label={t('Account for {name}', { name })} value={value} className={input}
                          onChange={e => setPicks(p => ({ ...p, members: { ...p.members, [name]: e.target.value } }))}>
                          <option value="">{t('Choose…')}</option>
                          <option value={PENDING}>{t('Skip for now (keep pending)')}</option>
                          <option value={EXCLUDE}>{t('Leave out of the library')}</option>
                          {members.map(m => <option key={m.id} value={m.id}>{m.name || m.email} · {m.email}</option>)}
                        </select>
                        {!value && same.length === 1 && <button type="button" className="text-xs font-bold text-brand underline"
                          onClick={() => setPicks(p => ({ ...p, members: { ...p.members, [name]: same[0].id } }))}>{t('Suggested: {email}. Use it', { email: same[0].email })}</button>}
                        {!value && same.length > 1 && <p className="text-xs font-semibold text-ember">⚠ {t('Several accounts have this name. Check the email.')}</p>}
                        {shared.length > 0 && <p className="text-xs font-semibold text-ember">⚠ {t('Same account as {names}', { names: shared.join(', ') })}</p>}
                        {picked?.title === 'audio_engineer' && <p className="text-xs text-gray-500">{t('Engineer: not used for genre matching.')}</p>}
                      </div>
                    </div>
                  );
                })}
              </section>

              {([...preview.matches.values()].some(m => m.choices.length && (!m.titleId || picks.titles[m.key])) || preview.warnings.length > 0) && (
                <section className="space-y-2">
                  <h3 className="font-bold text-sm text-gray-800">{t('2. Titles to check')}</h3>
                  {preview.warnings.map(w => <p key={w} className="text-xs font-semibold text-ember">⚠ {t('One alias is used by two titles: {names}', { names: w })}</p>)}
                  {[...preview.matches.values()].filter(m => m.choices.length && (!m.titleId || picks.titles[m.key])).map(m => (
                    <label key={m.key} className="grid sm:grid-cols-[1fr_1.4fr] gap-1 sm:gap-3 items-center text-sm font-semibold">
                      {m.name}
                      <select value={picks.titles[m.key] ?? ''} className={input} onChange={e => setPicks(p => ({ ...p, titles: { ...p.titles, [m.key]: e.target.value } }))}>
                        <option value="">{t('Choose…')}</option>
                        <option value="new">{t('A separate title')}</option>
                        {m.choices.map(id => <option key={id} value={id}>{t('Same as {name}', { name: library.titles.find(x => x.id === id)?.name ?? preview.created.get(id)?.name ?? id })}</option>)}
                      </select>
                    </label>
                  ))}
                </section>
              )}

              <section className="space-y-2">
                <h3 className="font-bold text-sm text-gray-800">{t('3. Preview')}</h3>
                <div className="flex flex-wrap gap-2">
                  {(['', ...Object.keys(RESULT_LABEL)] as (Result | '')[]).filter(k => !k || counts[k]).map(k => (
                    <button key={k} type="button" aria-pressed={only === k} onClick={() => setOnly(k)} className={only === k ? primaryBtn : secondaryBtn}>
                      {k ? `${t(RESULT_LABEL[k])} ${counts[k]}` : `${t('All')} ${preview.rows.length}`}
                    </button>
                  ))}
                </div>
                <div className="max-h-64 overflow-auto border rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-page text-left"><tr>{['Apply', '#', 'Person', 'Title', 'Result'].map(h => <th key={h} scope="col" className="p-1.5">{t(h)}</th>)}</tr></thead>
                    <tbody>
                      {preview.rows.filter(r => !only || r.result === only).map(r => (
                        <tr key={r.index} className="border-t align-top">
                          <td className="p-1.5">
                            {r.optional ? <input type="checkbox" aria-label={t('Apply row {n}', { n: r.index })} checked={ticked.has(r.key)}
                              onChange={e => setTicked(s => { const n = new Set(s); if (e.target.checked) n.add(r.key); else n.delete(r.key); return n; })} />
                              : r.apply ? '✓' : '–'}
                          </td>
                          <td className="p-1.5 text-gray-500">{r.index}</td>
                          <td className="p-1.5">{r.record?.member}</td>
                          <td className="p-1.5">{r.record?.title}</td>
                          <td className="p-1.5">
                            <b>{t(RESULT_LABEL[r.result])}</b>{r.notes.map(n => <span key={n} className="block text-gray-500">{note(t, n)}</span>)}
                            {r.result === 'changed' && r.target?.src && r.record && (
                              <span className="block text-gray-500">{Object.keys(r.record).filter(k => stable((r.record as any)[k]) !== stable((r.target!.src as any)[k]))
                                .map(k => `${k}: ${(r.target!.src as any)[k]} → ${(r.record as any)[k]}`).join('; ')}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              {undecided.length > 0 && <p className="text-xs font-semibold text-ember">{t('Decide every name before confirming ({count} left).', { count: undecided.length })}</p>}
              <button disabled={busy || undecided.length > 0} onClick={confirm} className={`${primaryBtn} disabled:opacity-50`}>
                {t(busy ? 'Saving…' : 'Confirm import ({count} documents)', { count: changes.length })}
              </button>
            </>
          )}
        </>
      )}
    </Dialog>
  );
};
