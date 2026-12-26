// The edit screen works on plain text (one line per item); this converts both ways.
import type { Guide, HandoffChecklist, HandoffContent, HandoffSection, Role } from './data';

export interface SectionDraft { id: string; title: string; role: Role; text: string; note: string; before: [string, string][] }
export interface ChecklistDraft extends Omit<HandoffChecklist, 'sections'> { id: string; sections: SectionDraft[] }
export interface GuideDraft extends Omit<Guide, 'rows'> { text: string }
export interface Draft { checklists: ChecklistDraft[]; guides: GuideDraft[] }

export const newId = () => Math.random().toString(36).slice(2, 8);
const lines = (text: string) => text.split('\n').map(x => x.trim()).filter(Boolean);

export const toDraft = (c: HandoffContent): Draft => ({
  checklists: Object.entries(c.checklists).map(([id, l]) => ({
    ...l, id, sections: l.sections.map(s => ({ id: s.id, title: s.title, role: s.role, text: s.items.map(i => i[1]).join('\n'), note: s.note ?? '', before: s.items })),
  })),
  guides: c.guides.map(({ rows, ...g }) => ({ ...g, text: rows.map(r => r.join(' | ')).join('\n') })),
});

// An unchanged line keeps its id, and so its ticks. A reworded line is a new requirement: unticked.
export const itemsFromText = (text: string, before: [string, string][]): [string, string][] => {
  const left = [...before];
  return lines(text).map(line => {
    const at = left.findIndex(i => i[1] === line);
    return at < 0 ? [newId(), line] : left.splice(at, 1)[0];
  });
};

const rowsFromText = (text: string): [string, string][] => lines(text).map(line => {
  const at = line.indexOf('|');
  return at < 0 ? [line, ''] : [line.slice(0, at).trim(), line.slice(at + 1).trim()];
});

export const fromDraft = (d: Draft): { content: HandoffContent; errors: string[] } => {
  const errors: string[] = [];
  if (!d.checklists.length) errors.push('Keep at least one checklist.');
  const checklists = Object.fromEntries(d.checklists.map(({ id, sections, ...l }) => {
    const name = l.title.trim() || '?';
    if (!l.title.trim()) errors.push('Every checklist needs a title.');
    if (!sections.length) errors.push(`${name}: add at least one section.`);
    const out: HandoffSection[] = sections.map(s => {
      const items = itemsFromText(s.text, s.before);
      if (!s.title.trim() || !items.length) errors.push(`${name}: every section needs a title and at least one item.`);
      return { id: s.id, title: s.title.trim(), role: s.role, items, ...(s.note.trim() ? { note: s.note.trim() } : {}) };
    });
    return [id, { ...l, title: l.title.trim(), description: l.description.trim(), sections: out }];
  }));
  const guides = d.guides.map(({ text, ...g }) => {
    const rows = rowsFromText(text);
    if (!rows.length || rows.some(r => !r[0] || !r[1])) errors.push(`${g.title}: write each line as "left | right".`);
    return { ...g, title: g.title.trim(), subtitle: g.subtitle.trim(), rows };
  });
  return { content: { checklists, guides }, errors: [...new Set(errors)] };
};
