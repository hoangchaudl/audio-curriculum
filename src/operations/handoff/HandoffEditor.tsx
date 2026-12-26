import React, { useEffect, useState } from 'react';
import { ConfirmModal } from '../../components/ConfirmModal';
import { card, input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import { ROLE_NAME, type HandoffContent, type Role } from './data';
import { ChecklistDraft, Draft, GuideDraft, SectionDraft, fromDraft, newId, toDraft } from './draft';
import { saveHandoff } from './store';

const Field: React.FC<{ label: string; children: React.ReactElement }> = ({ label, children }) => (
  <label className="block space-y-1"><span className="text-xs font-semibold text-gray-600">{label}</span>{children}</label>
);
const RoleSelect: React.FC<{ value: Role | ''; none?: string; onChange: (r: Role | '') => void }> = ({ value, none, onChange }) => (
  <select value={value} onChange={e => onChange(e.target.value as Role | '')} className={input}>
    {none && <option value="">{none}</option>}
    {(['SD', 'AE'] as const).map(r => <option key={r} value={r}>{ROLE_NAME[r]}</option>)}
  </select>
);
const rows = (text: string) => Math.max(3, text.split('\n').length + 1);

// A draft survives leaving the page (sidebar, reload) until it is saved or discarded.
const KEY = 'opsHandoffDraft';
const restore = (): { draft: Draft; rev: number } | null => {
  try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
};

export const HandoffEditor: React.FC<{ uid: string; content: HandoffContent; rev: number }> = ({ uid, content, rev }) => {
  const t = useT();
  const [start] = useState(() => restore() ?? { draft: toDraft(content), rev });
  const [draft, setDraft] = useState<Draft>(start.draft);
  const [changed, setChanged] = useState(() => !!restore());
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; message: string; run: () => void } | null>(null);
  useEffect(() => {
    if (!changed) return;
    try { sessionStorage.setItem(KEY, JSON.stringify({ draft, rev: start.rev })); } catch { /* storage blocked: the draft lasts while this page is open */ }
  }, [draft, changed, start.rev]);

  const edit = (next: Draft) => { setDraft(next); setChanged(true); };
  const list = (i: number, patch: Partial<ChecklistDraft>) => edit({ ...draft, checklists: draft.checklists.map((c, k) => k === i ? { ...c, ...patch } : c) });
  const section = (i: number, j: number, patch: Partial<SectionDraft>) => list(i, { sections: draft.checklists[i].sections.map((s, k) => k === j ? { ...s, ...patch } : s) });
  const guide = (i: number, patch: Partial<GuideDraft>) => edit({ ...draft, guides: draft.guides.map((g, k) => k === i ? { ...g, ...patch } : g) });
  const blankSection = (role: Role): SectionDraft => ({ id: newId(), title: '', role, text: '', note: '', before: [] });
  const leave = () => {
    try { sessionStorage.removeItem(KEY); } catch { /* nothing stored */ }
    window.location.hash = '#/handoff';
  };
  const save = async () => {
    const { content: next, errors: problems } = fromDraft(draft);
    setErrors(problems);
    if (problems.length) return;
    setSaving(true);
    try { await saveHandoff(uid, next, start.rev); leave(); }
    catch (err) {
      console.error('Operations: save handoff', err);
      setErrors(['Could not save. Someone else may have saved first, or you no longer have edit access. Copy your changes, then discard and open this screen again.']);
    }
    setSaving(false);
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <header className="space-y-1">
        <h1 className="font-bold text-2xl text-gray-900 tracking-tight">{t('Edit Handoff & QC')}</h1>
        <p className="text-sm text-gray-600">{t('One item per line. Wrap `text` in backticks for code style. Changes are visible to everyone as soon as you save; a reworded item starts unticked.')}</p>
      </header>

      {draft.checklists.map((c, i) => (
        <details key={c.id} className={`${card} !p-4`} open={!c.title}>
          <summary className="cursor-pointer font-bold text-gray-900">{c.title || t('New checklist')}</summary>
          <div className="mt-3 space-y-3">
            <Field label={t('Title')}><input value={c.title} onChange={e => list(i, { title: e.target.value })} className={input} /></Field>
            <Field label={t('Description')}><textarea rows={2} value={c.description} onChange={e => list(i, { description: e.target.value })} className={input} /></Field>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label={t('Role in charge')}><RoleSelect value={c.from} onChange={r => list(i, { from: r as Role })} /></Field>
              <Field label={t('Hands off to')}><RoleSelect value={c.to ?? ''} none={t('None')} onChange={r => list(i, { to: r || undefined })} /></Field>
            </div>
            {c.sections.map((s, j) => (
              <fieldset key={s.id} className="border border-gray-200 rounded-xl p-3 space-y-2">
                <div className="grid sm:grid-cols-[1fr_12rem] gap-2">
                  <Field label={t('Section title')}><input value={s.title} onChange={e => section(i, j, { title: e.target.value })} className={input} /></Field>
                  <Field label={t('Role in charge')}><RoleSelect value={s.role} onChange={r => section(i, j, { role: r as Role })} /></Field>
                </div>
                <Field label={t('Checklist items')}><textarea rows={rows(s.text)} value={s.text} onChange={e => section(i, j, { text: e.target.value })} className={`${input} field-sizing-content`} /></Field>
                <Field label={t('Note (optional)')}><textarea rows={2} value={s.note} onChange={e => section(i, j, { note: e.target.value })} className={input} /></Field>
                <button type="button" className="text-xs font-semibold text-ember hover:underline" onClick={() => setConfirm({ title: t('Remove section'), message: s.title || t('Section title'), run: () => list(i, { sections: c.sections.filter(x => x.id !== s.id) }) })}>{t('Remove section')}</button>
              </fieldset>
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondaryBtn} onClick={() => list(i, { sections: [...c.sections, blankSection(c.from)] })}>{t('Add section')}</button>
              <button type="button" className={`${secondaryBtn} !text-ember ml-auto`} onClick={() => setConfirm({ title: t('Remove checklist'), message: c.title || t('New checklist'), run: () => edit({ ...draft, checklists: draft.checklists.filter(x => x.id !== c.id) }) })}>{t('Remove checklist')}</button>
            </div>
          </div>
        </details>
      ))}
      <button type="button" className={secondaryBtn} onClick={() => edit({ ...draft, checklists: [...draft.checklists, { id: `c-${newId()}`, title: '', description: '', from: 'SD', sections: [blankSection('SD')] }] })}>{t('Add checklist')}</button>

      <h2 className="pt-2 text-lg font-bold text-gray-900">Handoff Guidelines</h2>
      {draft.guides.map((g, i) => (
        <details key={g.id} className={`${card} !p-4`}>
          <summary className="cursor-pointer font-bold text-gray-900">{g.title}</summary>
          <div className="mt-3 space-y-3">
            <Field label={t('Title')}><input value={g.title} onChange={e => guide(i, { title: e.target.value })} className={input} /></Field>
            <Field label={t('Description')}><input value={g.subtitle} onChange={e => guide(i, { subtitle: e.target.value })} className={input} /></Field>
            <Field label={t('One row per line: left | right')}><textarea rows={rows(g.text)} value={g.text} onChange={e => guide(i, { text: e.target.value })} className={`${input} field-sizing-content`} /></Field>
          </div>
        </details>
      ))}

      <div className="sticky bottom-0 glass rounded-2xl p-3 space-y-2">
        {errors.length > 0 && <ul role="alert" className="text-sm font-bold text-ember">{errors.map(e => <li key={e}>{t(e)}</li>)}</ul>}
        <div className="flex gap-2 justify-end">
          <button type="button" className={secondaryBtn} onClick={() => changed ? setConfirm({ title: t('Discard changes'), message: t('Your unsaved changes will be lost.'), run: leave }) : leave()}>{t(changed ? 'Discard changes' : 'Cancel')}</button>
          <button type="button" className={primaryBtn} disabled={saving || !changed} onClick={save}>{t(saving ? 'Saving…' : 'Save')}</button>
        </div>
      </div>
      <ConfirmModal open={!!confirm} title={confirm?.title ?? ''} message={confirm?.message ?? ''} cancelLabel={t('Cancel')} confirmLabel={t('Confirm')}
        onCancel={() => setConfirm(null)} onConfirm={() => { confirm?.run(); setConfirm(null); }} />
    </div>
  );
};
