import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parseRoute } from '../model';
import { CHECKLISTS, GUIDES } from './data';
import { HandoffView, filterGuides } from './Handoff';
import { fromDraft, itemsFromText, toDraft } from './draft';
import { DEFAULT_CONTENT, parseContent } from './store';

describe('Handoff & QC', () => {
  it('keeps every checklist item with a unique id', () => {
    const count = (id: keyof typeof CHECKLISTS) => CHECKLISTS[id].sections.flatMap(s => s.items.map(i => `${s.id}:${i[0]}`));
    expect(Object.keys(CHECKLISTS)).toEqual(expect.arrayContaining(['creative-qc', 'session', 'mix-qc', 'final-mix'])); // adding one is fine
    expect(count('creative-qc')).toHaveLength(17);
    expect(count('mix-qc')).toHaveLength(22);
    expect(new Set(count('session')).size).toBe(31);
    expect(new Set(count('final-mix')).size).toBe(23);
    for (const list of Object.values(CHECKLISTS)) {
      const ids = list.sections.flatMap(s => s.items.map(i => i[0]));
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(GUIDES.map(g => g.rows.length)).toEqual([9, 10, 7]);
  });
  it('routes tabs and guideline deep links', () => {
    expect(parseRoute('#/handoff')).toMatchObject({ page: 'handoff', tab: '' });
    expect(parseRoute('#/handoff/mix-qc')).toMatchObject({ tab: 'mix-qc' });
    expect(parseRoute('#/handoff/guidelines/return-to-ae')).toEqual({ page: 'handoff', tab: 'guidelines', section: 'return-to-ae' });
    expect(parseRoute('#/handoff/guidelines/nope')).toMatchObject({ tab: 'guidelines', section: undefined });
    expect(parseRoute('#/checklists')).toEqual({ page: 'list', type: 'checklist' });
  });
  it('searches issues and solutions without accents', () => {
    expect(filterGuides(GUIDES, '')).toHaveLength(3);
    expect(filterGuides(GUIDES, 'clip gain').map(g => g.id)).toEqual(['return-to-sd']);
    expect(filterGuides(GUIDES, '  dieu chinh mastering ')[0].rows).toHaveLength(1);
    expect(filterGuides(GUIDES, 'zzzz')).toEqual([]);
  });
  it('has checkboxes on checklists and none on guidelines, with the linked section open', () => {
    expect(renderToStaticMarkup(<HandoffView uid="u" tab="session" content={DEFAULT_CONTENT} />).match(/type="checkbox"/g)).toHaveLength(31);
    const guide = renderToStaticMarkup(<HandoffView uid="u" tab="guidelines" section="return-to-sd" content={DEFAULT_CONTENT} />);
    expect(guide).not.toContain('type="checkbox"');
    expect(guide.match(/aria-expanded="true"/g)).toHaveLength(1);
  });
  it('round-trips the built-in content through the edit screen', () => {
    const { content, errors } = fromDraft(toDraft(DEFAULT_CONTENT));
    expect(errors).toEqual([]);
    expect(content).toEqual(DEFAULT_CONTENT);
    expect(parseContent(JSON.stringify(content))).toEqual(DEFAULT_CONTENT);
    for (const bad of ['{}', 'nope', undefined, '{"checklists":{},"guides":[]}']) expect(parseContent(bad)).toBeNull();
  });
  it('keeps ids for unchanged lines only and reports incomplete input', () => {
    const [a, b, c] = itemsFromText('two\n\n one \ntwo changed', [['a1', 'one'], ['a2', 'two']]);
    expect([a[0], b[0]]).toEqual(['a2', 'a1']);
    expect(['a1', 'a2']).not.toContain(c[0]);
    const draft = toDraft(DEFAULT_CONTENT);
    draft.checklists[0].title = ' ';
    draft.guides[0].text = 'no separator';
    expect(fromDraft(draft).errors).toHaveLength(2);
  });
});
