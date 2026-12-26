import { describe, expect, it } from 'vitest';
import { readHistory, titlesPerGenre } from './history';
import {
  Change, EXCLUDE, Library, Mapping, PENDING, SourceRecord, emptyMapping, fileSummary, importChanges, memberStats, parseHistory, planImport,
  relatedExperience, sourceId, undoChanges, fromPlanner, genreFromUrl, suggestedGenres,
} from './library';

// Invented people and titles only.
const rec = (member: string, title: string, extra: Partial<SourceRecord> = {}): SourceRecord => ({
  member, title, alias: title, format: 'Episode', scope: 'EP1', role: 'Audio Creative', status: 'Đã hoàn thành', genre: 'Fantasy',
  source: 'https://example.com/a', review: '', row: 2, slot: 1, needsReview: false, inputOnly: true, origin: 'Form', ...extra,
});
const FILE = [
  rec('Fake An', 'Paper Lanterns', { alias: 'Paper Lantern', format: 'Episode + Trailer', genre: 'Fantasy | Romance | Fantasy' }),
  rec('Fake An', 'Tidal Courier', { genre: 'Action' }), // same form cell, second title
  rec('Fake Anh', 'Paper Lanterns', { row: 3, role: 'SFX support', format: 'SFX' }), // similar name, different person
  rec('Fake An', 'Night Orchard', { row: null, slot: null, format: 'Chưa rõ', role: 'Chưa rõ', status: 'Chưa rõ', scope: 'Chưa có phạm vi tập', genre: 'Advertising' }),
];
const picks: Mapping = { members: { 'Fake An': 'an@preview.test', 'Fake Anh': 'anh@preview.test', 'Fake Binh': 'binh@preview.test' }, titles: {} };
const empty = (): Library => ({ titles: [], credits: [], mapping: emptyMapping() });
const parse = (records: unknown[]) => parseHistory(JSON.stringify(records)).rows;

const apply = (lib: Library, changes: Change[]): Library => {
  const out = { titles: [...lib.titles], credits: [...lib.credits], mapping: lib.mapping };
  for (const c of changes) {
    if (c.col === 'libraryMeta') { out.mapping = c.after; continue; }
    const list: any[] = c.col === 'libraryTitles' ? out.titles : out.credits;
    const i = list.findIndex(x => x.id === c.id);
    if (i < 0) list.push(c.after); else list[i] = c.after;
  }
  return out;
};
const run = (lib: Library, records: unknown[], p = picks, ticked: string[] = []) => {
  const preview = planImport(lib, parse(records), p);
  const changes = importChanges(lib, preview, p, new Set(ticked));
  return { preview, changes, lib: apply(lib, changes), results: preview.rows.map(r => r.result) };
};
const first = () => run(empty(), FILE);
const stored = (lib: Library, title: string, member = 'Fake An') => lib.credits.find(c => c.titleId === title && c.memberName === member)!;

describe('title history import', () => {
  it('counts records, titles and pairs without doubling multi-genre or multi-format rows', () => {
    expect(fileSummary(FILE)).toEqual({ records: 4, titles: 3, contributors: 2, pairs: 4 });
    const { lib } = first();
    expect(lib.credits).toHaveLength(4);
    expect(lib.titles).toHaveLength(3);
    const lanterns = lib.titles.find(t => t.id === 'paper-lanterns')!;
    expect(lanterns.genreTags).toEqual(['Fantasy', 'Romance']);
    expect(lanterns.aliases).toEqual(['Paper Lantern']);
    expect(stored(lib, 'paper-lanterns').formats).toEqual(['episode', 'trailer']);
    expect(stored(lib, 'paper-lanterns', 'Fake Anh')).toMatchObject({ role: 'sfx_support', formats: ['sfx'], memberId: 'anh@preview.test' });
    expect(stored(lib, 'night-orchard')).toMatchObject({ role: '', status: '', formats: [], scope: '' });
    expect(lib.titles.find(t => t.id === 'night-orchard')).toMatchObject({ category: 'Advertising', genreTags: [] });
    expect(memberStats(lib, lib.credits.filter(c => c.memberId === 'an@preview.test'))).toMatchObject({ titles: 3, records: 3 });
  });

  it('a reordered reimport writes nothing', () => {
    const again = run(first().lib, [...FILE].reverse());
    expect(again.results).toEqual(['unchanged', 'unchanged', 'unchanged', 'unchanged']);
    expect(again.changes).toEqual([]);
  });

  it('keeps unmatched people pending, remembers the decision, and fills them in once mapped', () => {
    const a = run(empty(), FILE, { members: { 'Fake An': 'an@preview.test', 'Fake Anh': PENDING }, titles: {} });
    expect(a.results[2]).toBe('unmatched');
    expect(stored(a.lib, 'paper-lanterns', 'Fake Anh').memberId).toBe('');
    expect(a.lib.mapping.members['Fake Anh']).toBe(PENDING);
    const b = run(a.lib, FILE);
    expect(stored(b.lib, 'paper-lanterns', 'Fake Anh').memberId).toBe('anh@preview.test');
    expect(b.lib.credits).toHaveLength(4);
    const out = run(empty(), FILE, { members: { ...picks.members, 'Fake Anh': EXCLUDE }, titles: {} });
    expect(out.lib.credits).toHaveLength(3);
  });

  it('asks before applying a changed row, and never overwrites a hand edit', () => {
    const { lib } = first();
    const moved = [{ ...FILE[0], scope: 'EP1-9' }, ...FILE.slice(1)];
    const asked = run(lib, moved);
    expect(asked.results[0]).toBe('changed');
    expect(asked.changes).toEqual([]);
    expect(stored(run(lib, moved, picks, [sourceId(moved[0])]).lib, 'paper-lanterns').scope).toBe('EP1-9');
    const edited = { ...lib, credits: lib.credits.map(c => (c.id === sourceId(FILE[0]) ? { ...c, scope: 'mine', edited: true } : c)) };
    const kept = run(edited, moved, picks, [sourceId(moved[0])]);
    expect(kept.results[0]).toBe('conflict');
    expect(kept.changes).toEqual([]);
  });

  it('never deletes rows that are missing from a later file', () => {
    expect(run(first().lib, FILE.slice(0, 1)).lib.credits).toHaveLength(4);
  });

  it('reports repeated, clashing and malformed rows', () => {
    const rows = [FILE[0], FILE[0], { ...FILE[0], member: 'Fake Anh' }, { ...FILE[1], source: 'javascript:alert(1)' }, { ...FILE[1], title: '' }, 5];
    expect(run(empty(), rows).results).toEqual(['new', 'invalid', 'conflict', 'invalid', 'invalid', 'invalid']);
    expect(parseHistory('{').error).toBeTruthy();
    expect(parseHistory('{}').error).toBeTruthy();
  });

  it('matches approved aliases, but only suggests look-alike names', () => {
    const { lib } = first();
    const alias = run(lib, [rec('Fake Binh', 'Paper Lantern', { row: 9 })]);
    expect(alias.preview.matches.get('paper lantern')!.titleId).toBe('paper-lanterns');
    const near = [rec('Fake Binh', 'Paper-Lanterns', { row: 9 })];
    expect(run(lib, near).results).toEqual(['conflict']);
    expect(run(lib, near, { ...picks, titles: { 'paper-lanterns': 'new' } }).lib.titles.map(t => t.id)).toContain('paper-lanterns-2');
    expect(run(lib, near, { ...picks, titles: { 'paper-lanterns': 'paper-lanterns' } }).lib.titles).toHaveLength(3);
    // One alias claimed by two titles is flagged, not merged.
    const twice = run(empty(), [rec('Fake An', 'One', { alias: 'Same' }), rec('Fake An', 'Two', { alias: 'Same', slot: 2 })]);
    expect(twice.preview.warnings).toHaveLength(1);
  });

  it('rolls an import back, keeping later edits and titles still in use', () => {
    const { lib, changes } = first();
    const clean = undoChanges(lib, changes.filter(c => c.col !== 'libraryMeta'));
    expect(clean.writes.every(w => w.data === null)).toBe(true);
    expect(clean.writes).toHaveLength(7);
    const later: Library = {
      ...lib,
      credits: [
        ...lib.credits.map(c => (c.titleId === 'tidal-courier' ? { ...c, note: 'mine', v: 2 } : c)),
        { ...lib.credits[0], id: 'hub.1', titleId: 'night-orchard', src: null },
      ],
    };
    const careful = undoChanges(later, changes.filter(c => c.col !== 'libraryMeta'));
    expect(careful.kept).toBe(3); // the edited credit, its title, and the title with a new manual credit
    expect(careful.writes.map(w => w.id)).not.toContain('tidal-courier');
    expect(careful.writes.map(w => w.id)).not.toContain('night-orchard');
  });

  it('shows same-title work first, then shared genres, and skips unverified rows', () => {
    const { lib } = run(empty(), [...FILE, rec('Fake Anh', 'Unchecked', { row: 8, needsReview: true })]);
    const found = relatedExperience(lib, { titleId: 'paper-lanterns', title: 'Paper Lanterns', genreTags: [] });
    expect(found.same.map(w => w.credit.memberName).sort()).toEqual(['Fake An', 'Fake Anh']);
    expect(found.similar).toEqual([]); // Tidal Courier is Action, Unchecked is unverified
    expect(relatedExperience(lib, { titleId: 'x', title: 'x', genreTags: ['Action'] }).similar.map(w => w.title.id)).toEqual(['tidal-courier']);
  });

  it('keeps the older history helpers working', () => {
    const { experience, unmatched } = readHistory(FILE, { 'Fake An': 'an' });
    expect(unmatched).toEqual(['Fake Anh']);
    expect(titlesPerGenre(experience)).toMatchObject({ Fantasy: 1, Romance: 1, Action: 1 });
  });
});

describe('credits from finished tasks', () => {
  const lib = { titles: [], credits: [], mapping: emptyMapping() };
  const task = (id: string, label: string, p: object = {}) => ({ id, title: 'Fog Harbor', titleId: 'fog-harbor', kind: 'episode', label, stage: 'creative', scope: 'production', genreTags: ['Action'], completedAt: '2026-12-20', ...p }) as any;
  const booking = (taskId: string, memberId: string, state = 'verified') => ({ taskId, memberId, state, removal: '' }) as any;
  const run = (l: any, tasks: any[], bookings: any[], logs: any[] = []) => fromPlanner(l, { tasks, bookings }, logs, id => id.toUpperCase());

  it('merges finished tasks per person and ignores unfinished, draft and internal work', () => {
    const out = run(lib, [task('a', 'E2'), task('b', 'E10'), task('c', 'E3', { completedAt: '' }), task('d', 'E4', { stage: 'internal' })],
      ['a', 'b', 'c', 'd'].map(t => booking(t, 'an')).concat(booking('a', 'binh', 'draft')));
    expect(out).toHaveLength(1);
    expect(out[0].credit).toMatchObject({ memberName: 'AN', role: 'creative', scope: 'E2, E10', formats: ['episode'], status: 'done' });
    expect(out[0].newTitle).toMatchObject({ id: 'fog-harbor', genreTags: ['Action'] });
  });
  it('trusts time logs over bookings, and only suggests what is new', () => {
    const first = run(lib, [task('a', 'E2')], [booking('a', 'an')], [{ taskId: 'a', memberId: 'cuong' }]);
    expect(first.map(s => s.credit.memberId)).toEqual(['cuong']);
    const saved = { ...lib, credits: [{ ...first[0].credit, archived: true, v: 1 }] };
    expect(run(saved, [task('a', 'E2')], [booking('a', 'cuong')])).toEqual([]);
    expect(run(saved, [task('a', 'E2'), task('b', 'E3')], [booking('a', 'cuong'), booking('b', 'cuong')])[0]).toMatchObject({ loadedV: 1, credit: { scope: 'E2, E3', archived: false } });
  });
});

describe('genre from a WEBTOON link', () => {
  it('reads the genre path and skips what is already there', () => {
    expect(genreFromUrl('https://www.webtoons.com/en/romance/shirai/list?title_no=6723')).toBe('Romance');
    expect(genreFromUrl('https://m.webtoons.com/en/super-hero/unordinary/list')).toBe('Superhero');
    expect(genreFromUrl('https://www.webtoons.com/en/canvas/x/list')).toBe('');
    expect(genreFromUrl('https://evilwebtoons.com/en/romance/x')).toBe('');
    expect(suggestedGenres(['https://www.webtoons.com/en/fantasy/a', 'not a url', 'https://www.webtoons.com/en/romance/b'], ['romance'])).toEqual(['Fantasy']);
  });
});
