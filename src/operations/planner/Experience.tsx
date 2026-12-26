// Who has reported work on this title or its genres. Alphabetical on purpose: this is not a ranking.
import React from 'react';
import { secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import { FORMAT_LABEL, Library, ROLE_LABEL, RelatedWork, contributorKey, relatedExperience } from './library';
import type { Person, Task } from './model';

const chip = 'text-[10px] font-bold rounded-full px-1.5 py-0.5 bg-sky text-navy';

export const CreditLine: React.FC<{ w: RelatedWork; showTitle?: boolean }> = ({ w, showTitle }) => {
  const t = useT();
  const { credit: c, title, tags } = w;
  return (
    <li className="text-xs text-gray-700">
      {showTitle && <b>{title.name} · </b>}
      {t(ROLE_LABEL[c.role])} · {(c.formats.length ? c.formats : ['unknown' as const]).map(f => t(FORMAT_LABEL[f])).join(' + ')} · {c.scope || t('Scope not recorded')}
      {tags.map(g => <span key={g} className={`${chip} ml-1`}>{g}</span>)}
    </li>
  );
};

export const ExperiencePanel: React.FC<{
  library: Library; task: Task; people: Person[]; onPick: (memberId: string) => void;
}> = ({ library, task, people, onPick }) => {
  const t = useT();
  const { title, tags, same, similar } = relatedExperience(library, task);
  const nameOf = (id: string, fallback: string) => people.find(p => p.id === id)?.name ?? fallback;
  const group = (items: RelatedWork[]) => {
    const by = new Map<string, RelatedWork[]>();
    for (const w of items) by.set(contributorKey(w.credit), [...(by.get(contributorKey(w.credit)) ?? []), w]);
    return [...by.values()].map(work => ({ id: work[0].credit.memberId, name: nameOf(work[0].credit.memberId, work[0].credit.memberName), work }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  };
  const matched = people.filter(p => p.genrePolicy === 'use');
  const onTitle = group(same);
  const onGenre = group(similar.filter(w => matched.some(p => p.id === w.credit.memberId)));
  const seen = new Set([...onTitle, ...onGenre].map(g => g.id));
  const none = matched.filter(p => !seen.has(p.id));
  const engineers = people.filter(p => p.genrePolicy === 'skip');

  const person = (g: ReturnType<typeof group>[number], showTitle: boolean) => (
    <li key={g.id || g.name} className="border rounded-xl p-2 space-y-1">
      <div className="flex items-center gap-2">
        <b className="text-sm text-gray-900 mr-auto">{g.name}</b>
        {people.some(p => p.id === g.id)
          ? <button type="button" onClick={() => onPick(g.id)} className={`${secondaryBtn} !px-2 !py-1 !text-xs`} aria-label={t('Select {name}', { name: g.name })}>{t('Select')}</button>
          : <span className="text-[11px] text-gray-500">{t(g.id ? 'Not on the roster' : 'Account not matched yet')}</span>}
      </div>
      <ul className="space-y-0.5">
        {g.work.slice(0, 4).map(w => <CreditLine key={w.credit.id} w={w} showTitle={showTitle} />)}
      </ul>
      {g.work.length > 4 && (
        <details className="text-xs"><summary className="cursor-pointer font-semibold">{t('{count} more', { count: g.work.length - 4 })}</summary>
          <ul className="space-y-0.5 mt-1">{g.work.slice(4).map(w => <CreditLine key={w.credit.id} w={w} showTitle={showTitle} />)}</ul></details>
      )}
    </li>
  );

  return (
    <div className="space-y-3">
      {tags.length > 0 && <p className="flex flex-wrap gap-1">{tags.map(g => <span key={g} className={chip}>{g}</span>)}</p>}
      <div className="space-y-1.5">
        <h3 className="text-xs font-bold text-gray-700 uppercase">{t('Worked on this title')}</h3>
        {onTitle.length ? <ul className="space-y-1.5">{onTitle.map(g => person(g, false))}</ul>
          : <p className="text-xs text-gray-500">{t(title ? 'No recorded history on this title.' : 'This title is not in the library yet.')}</p>}
      </div>
      <div className="space-y-1.5">
        <h3 className="text-xs font-bold text-gray-700 uppercase">{t('Other titles in the same genre')}</h3>
        {onGenre.length ? <ul className="space-y-1.5">{onGenre.map(g => person(g, true))}</ul>
          : <p className="text-xs text-gray-500">{t(tags.length ? 'No recorded history.' : 'No genre recorded for this title.')}</p>}
      </div>
      {none.length > 0 && <p className="text-xs text-gray-600"><b>{t('No recorded history')}:</b> {none.map(p => p.name).join(', ')}. {t('This does not mean they cannot do it.')}</p>}
      {engineers.length > 0 && <p className="text-xs text-gray-600"><b>{t('Engineers')}:</b> {engineers.map(p => p.name).join(', ')}. {t('Available for Mix/Master and Creative; not matched by genre.')}</p>}
    </div>
  );
};
