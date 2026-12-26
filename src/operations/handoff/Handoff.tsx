import React, { useEffect, useState } from 'react';
import { BookOpen, ChevronDown, Pencil } from 'lucide-react';
import { ConfirmModal } from '../../components/ConfirmModal';
import { ProgressBar, input, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import type { HandoffTab } from '../model';
import { deaccent } from '../planner/model';
import { ChecklistId, Guide, GuideId, HandoffChecklist, HandoffContent, HIGHLIGHTED_RULE, ROLE_NAME } from './data';
import { HandoffEditor } from './HandoffEditor';
import { HandoffState, useHandoff } from './store';

// The steps follow the order of work; Guidelines is reference, not a step.
const roles = (c: HandoffChecklist) => c.to ? `${ROLE_NAME[c.from]} → ${ROLE_NAME[c.to]}` : ROLE_NAME[c.from];

const RoleBadge: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  <span className="text-[11px] font-semibold rounded-full px-2 py-0.5 whitespace-nowrap bg-sky text-navy">{children}</span>;

const code = (text: string) => text.split(/`([^`]+)`/).map((part, k) => k % 2
  ? <code key={k} className="rounded bg-gray-100 dark:bg-white/10 px-1 py-0.5 text-[0.85em] text-rose-600">{part}</code> : part);

// A disclosure section: a real button, so Enter/Space and screen readers work.
const Section: React.FC<{ id: string; open: boolean; onToggle: () => void; title: string; subtitle?: string; meta?: React.ReactNode; children: React.ReactNode }> =
  ({ id, open, onToggle, title, subtitle, meta, children }) => (
  <section id={id} className="glass rounded-2xl overflow-hidden scroll-mt-3">
    <h3>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={`${id}-body`} className="w-full flex items-center gap-2.5 px-4 py-3 text-left hover:bg-white/40 dark:hover:bg-white/5">
        <ChevronDown className={`w-4 h-4 flex-shrink-0 text-gray-500 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden="true" />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold text-gray-900">{title}</span>
          {subtitle && <span className="block text-xs text-gray-600">{subtitle}</span>}
        </span>
        {meta}
      </button>
    </h3>
    <div id={`${id}-body`} hidden={!open} className="border-t border-gray-200/70">{children}</div>
  </section>
);

const Header: React.FC<{ title: string; direction: string; description: string }> = ({ title, direction, description }) => (
  <header className="space-y-1">
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="text-lg font-bold text-gray-900">{title}</h2>
      <RoleBadge>{direction}</RoleBadge>
    </div>
    <p className="text-sm text-gray-600">{description}</p>
  </header>
);

// Ticks are personal and stay in this browser, per account and per checklist.
const readTicks = (key: string): string[] => {
  try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};

const Checklist: React.FC<{ uid: string; id: ChecklistId; list: HandoffChecklist }> = ({ uid, id, list }) => {
  const t = useT();
  const key = `opsHandoff:${uid}:${id}`;
  const [ticks, setTicks] = useState(() => readTicks(key));
  const [open, setOpen] = useState(() => list.sections.map(s => s.id));
  const [confirming, setConfirming] = useState(false);
  const save = (next: string[]) => {
    setTicks(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage blocked: ticks last for this visit */ }
  };
  const all = list.sections.flatMap(s => s.items.map(([itemId]) => itemId));
  const done = all.filter(x => ticks.includes(x)).length;
  const allOpen = open.length === list.sections.length;
  return (
    <div className="space-y-3">
      <Header title={list.title} direction={roles(list)} description={list.description} />
      <ProgressBar done={done} total={all.length} label={t('Checklist progress')} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => setOpen(allOpen ? [] : list.sections.map(s => s.id))} className={secondaryBtn}>{t(allOpen ? 'Collapse all' : 'Expand all')}</button>
        <button type="button" onClick={() => setConfirming(true)} disabled={!done} className={secondaryBtn}>{t('Reset checklist')}</button>
      </div>
      {list.sections.map((s, i) => (
        <React.Fragment key={s.id}>
          {s.role !== list.sections[i - 1]?.role && <p className="pt-2 text-xs font-semibold uppercase tracking-[0.08em] text-brand">{t('{role} Responsibilities', { role: ROLE_NAME[s.role] })}</p>}
          <Section id={`check-${s.id}`} title={s.title} open={open.includes(s.id)} onToggle={() => setOpen(o => o.includes(s.id) ? o.filter(x => x !== s.id) : [...o, s.id])}
            meta={<><RoleBadge>{ROLE_NAME[s.role]}</RoleBadge><span className="text-xs font-bold tabular-nums text-gray-600">{s.items.filter(([x]) => ticks.includes(x)).length}/{s.items.length}</span></>}>
            <ul className="divide-y divide-gray-200/50">
              {s.items.map(([itemId, text]) => (
                <li key={itemId}>
                  <label className="flex items-start gap-3 px-4 py-2.5 text-sm text-gray-800 cursor-pointer hover:bg-white/40 dark:hover:bg-white/5">
                    <input type="checkbox" className="mt-0.5 w-4 h-4 flex-shrink-0 accent-brand" checked={ticks.includes(itemId)}
                      onChange={e => save(e.target.checked ? [...ticks, itemId] : ticks.filter(x => x !== itemId))} />
                    <span className={`min-w-0 break-words ${ticks.includes(itemId) ? 'line-through text-gray-400' : ''}`}>{code(text)}</span>
                  </label>
                </li>
              ))}
            </ul>
            {s.note && <p className="px-4 py-2.5 border-t border-gray-200/70 text-xs text-gray-600">{s.note}</p>}
          </Section>
        </React.Fragment>
      ))}
      {list.shortcut && <a href={`#/handoff/guidelines/${list.shortcut.section}`} className="inline-block text-sm font-semibold text-brand hover:underline">{t(list.shortcut.label)}</a>}
      <p className="text-xs text-gray-500">{t('Your checks are saved only in this browser for your own use. They are not shared and are not a completion record.')}</p>
      <ConfirmModal open={confirming} title={t('Reset checklist')} message={t('Clear every check on this checklist? Other checklists are not affected.')}
        confirmLabel={t('Reset')} cancelLabel={t('Cancel')} onCancel={() => setConfirming(false)} onConfirm={() => { save([]); setConfirming(false); }} />
    </div>
  );
};

// Accent- and case-insensitive filter over both columns; an empty search keeps everything.
export const filterGuides = (guides: Guide[], query: string) => {
  const q = deaccent(query.trim());
  return guides.map(g => ({ ...g, rows: g.rows.filter(r => deaccent(r.join(' ')).includes(q)) })).filter(g => g.rows.length);
};

const Guidelines: React.FC<{ guides: Guide[]; section?: GuideId }> = ({ guides, section }) => {
  const t = useT();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<GuideId[]>(section ? [section] : []);
  useEffect(() => {
    if (!section) return;
    setQuery('');
    setOpen(o => o.includes(section) ? o : [...o, section]);
    // After the section has expanded.
    requestAnimationFrame(() => document.getElementById(section)?.scrollIntoView({ block: 'start' }));
  }, [section]);
  const shown = filterGuides(guides, query);
  const searching = !!query.trim();
  return (
    <div className="space-y-3">
      <Header title="Handoff Guidelines" direction="Sound Designer ↔ Audio Engineer" description="Tra cứu trách nhiệm xử lý lỗi và nguyên tắc phối hợp giữa Sound Designer và Audio Engineer." />
      <input type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label={t('Search issues and solutions')} placeholder={t('Search issues and solutions')} className={`${input} sm:!max-w-sm`} />
      {shown.length === 0 && <p role="status" className="text-sm text-gray-600">{t('Nothing matches your search.')}</p>}
      {shown.map(g => (
        <Section key={g.id} id={g.id} title={g.title} subtitle={g.subtitle} open={searching || open.includes(g.id)}
          onToggle={() => setOpen(o => o.includes(g.id) ? o.filter(x => x !== g.id) : [...o, g.id])}>
          {g.table ? (
            <table className="w-full table-fixed text-sm text-left">
              <thead>
                <tr className="border-b border-gray-200/70 text-xs text-gray-500">
                  <th scope="col" className="w-1/2 px-3 sm:px-4 py-2 font-semibold">Vấn đề</th>
                  <th scope="col" className="px-3 sm:px-4 py-2 font-semibold">Hướng xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200/50">
                {g.rows.map(([problem, fix]) => (
                  <tr key={problem} className="align-top">
                    <td className="px-3 sm:px-4 py-2.5 font-medium text-gray-900 break-words">{problem}</td>
                    <td className="px-3 sm:px-4 py-2.5 text-gray-700 break-words">{fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <ul className="divide-y divide-gray-200/50">
              {g.rows.map(([label, text]) => (
                <li key={label} className={`px-4 py-2.5 text-sm text-gray-700 ${label === HIGHLIGHTED_RULE ? 'bg-sky !text-navy' : ''}`}>
                  <strong className="text-gray-900">{label}:</strong> {text}
                </li>
              ))}
            </ul>
          )}
        </Section>
      ))}
    </div>
  );
};

export const HandoffView: React.FC<{ uid: string; tab: HandoffTab; section?: GuideId; editor?: boolean; content: HandoffContent; failed?: boolean }> =
  ({ uid, tab, section, editor, content, failed }) => {
  const t = useT();
  const guides = tab === 'guidelines';
  const steps = Object.entries(content.checklists);
  const current = Object.hasOwn(content.checklists, tab) ? tab : steps[0][0];
  return (
    <div className="space-y-4 max-w-4xl">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="font-bold text-2xl text-gray-900 tracking-tight">{t('Handoff & QC')}</h1>
        {editor && !failed && <a href="#/handoff/edit" className={`${secondaryBtn} ml-auto inline-flex items-center gap-1.5`}><Pencil className="w-4 h-4" aria-hidden="true" />{t('Edit')}</a>}
        <a href="#/handoff/guidelines" aria-current={guides ? 'page' : undefined}
          className={`${secondaryBtn} inline-flex items-center gap-1.5 ${editor && !failed ? '' : 'ml-auto'} ${guides ? '!border-brand' : ''}`}>
          <BookOpen className="w-4 h-4" aria-hidden="true" />Handoff Guidelines
        </a>
      </header>
      {failed && <p role="alert" className="text-sm font-bold text-ember">{t('Could not load the latest version, so the built-in one is shown. Check your connection and refresh.')}</p>}
      <nav aria-label={t('Handoff & QC')} className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
        {(['SD', 'AE'] as const).map(role => (
          <div key={role} className="space-y-1.5">
            <p id={`role-${role}`} className="text-xs font-semibold uppercase tracking-[0.08em] text-brand">{ROLE_NAME[role]}</p>
            <ul aria-labelledby={`role-${role}`} className="grid grid-cols-2 gap-1.5">
              {steps.map(([id, c], i) => c.from !== role ? null : (
                <li key={id}>
                  <a href={`#/handoff/${id}`} aria-current={id === current ? 'page' : undefined}
                    className={`h-full flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors ${id === current ? 'bg-surface border-brand text-navy shadow-sm' : 'border-gray-200 text-gray-600 hover:bg-white/60 dark:hover:bg-white/5'}`}>
                    <span className={`w-5 h-5 flex-shrink-0 rounded-full text-[11px] font-bold flex items-center justify-center ${id === current ? 'bg-brand text-white' : 'bg-sky text-navy'}`}>{i + 1}</span>
                    <span className="min-w-0">
                      <span className="block text-xs sm:text-sm font-semibold leading-tight">{c.title.replace(' Checklist', '')}</span>
                      {c.to && <span className="block text-[11px] opacity-70">→ {ROLE_NAME[c.to]}</span>}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {guides ? <Guidelines guides={content.guides} section={section} /> : <Checklist key={`${uid}:${current}`} uid={uid} id={current} list={content.checklists[current]} />}
    </div>
  );
};

export const HandoffPage: React.FC<{ uid: string; tab: HandoffTab; section?: GuideId; editor?: boolean }> = props => {
  const t = useT();
  const state: HandoffState = useHandoff();
  if (!state.loaded) return <p role="status" className="text-sm font-bold text-gray-500">{t('Loading…')}</p>;
  // Never edit on top of a version that failed to load: saving would replace the real one.
  if (props.tab === 'edit' && props.editor && !state.failed) return <HandoffEditor uid={props.uid} content={state.content} rev={state.rev} />;
  return <HandoffView {...props} content={state.content} failed={state.failed} />;
};
