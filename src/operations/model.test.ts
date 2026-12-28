import { describe, expect, it } from 'vitest';
import { catalogTitle } from './titleCatalog';
import { buildAuFilename, productOf } from './model';
import {
  canEvaluate, canGiveProducerFeedback, effectiveBaseline, effectiveHandoff, effectiveMastery, effectiveReliability, levelFromSamples, producerEntryValid, sampleStats,
  Draft, EvalTier, MasteryId, OpsContent, canEdit, canSeeLeadership, canSeeSection, SECTIONS, findItem, itemKey, slugOf, draftFields, draftOf, matchesFilters,
  miroEmbedUrl, sheetsEmbedUrl, opsAccessFor, parseLinks, parseRoute, suggestedLevel, validateDraft,
} from './model';

const draft = (over: Partial<Draft> = {}): Draft => ({
  title: 'T', summary: '', body: '', category: '', workflows: [], owner: '', effectiveDate: '', linksText: '', itemsText: '', ...over,
});

describe('opsAccessFor', () => {
  it('Curriculum admins administer Operations without a membership', () => {
    expect(opsAccessFor('admin', null)).toBe('admin');
  });
  it('a trainee (sound_designer) without membership has no access', () => {
    expect(opsAccessFor('sound_designer', null)).toBe('none');
  });
  it('leadership is a read role that can see leadership-only docs but not edit', () => {
    const a = opsAccessFor('sound_designer', { role: 'leadership', active: true });
    expect(a).toBe('leadership');
    expect(canSeeLeadership(a)).toBe(true);
    expect(canEdit(a)).toBe(false);
    expect(canSeeLeadership('editor')).toBe(false);
    expect(canSeeLeadership('member')).toBe(false);
  });
  it('an authorized sound designer gets exactly the granted role', () => {
    expect(opsAccessFor('sound_designer', { role: 'member', active: true })).toBe('member');
    expect(opsAccessFor('sound_designer', { role: 'editor', active: true })).toBe('editor');
  });
  it('revoked, invalid or memberships give no access (so content is cleared)', () => {
    expect(opsAccessFor('sound_designer', { role: 'editor', active: false })).toBe('none');
    expect(opsAccessFor('reviewer', { role: 'owner' as never, active: true })).toBe('none');
    // No Training Program profile is needed (Hub-only people sign in with Google).
    expect(opsAccessFor(undefined, { role: 'admin', active: true })).toBe('admin');
  });
});

describe('parseLinks', () => {
  it('reads "Label | url" and bare urls, rejecting non-http links', () => {
    const { links, bad } = parseLinks('Schedule | https://docs.example.com/s\nhttps://a.example.org\njavascript:alert(1)\nLabel | ftp://x.y');
    expect(links).toEqual([
      { label: 'Schedule', url: 'https://docs.example.com/s' },
      { label: 'https://a.example.org', url: 'https://a.example.org' },
    ]);
    expect(bad).toHaveLength(2);
  });
});

describe('validateDraft', () => {
  it('requires a title, checklist items and links where needed', () => {
    expect(validateDraft('sop', draft({ title: ' ' }))).toContain('Add a title.');
    expect(validateDraft('checklist', draft())).toContain('Add at least one checklist item.');
    expect(validateDraft('schedule', draft())).toContain('Add at least one link.');
    expect(validateDraft('schedule', draft({ linksText: 'Prod | https://x.example.com' }))).toEqual([]);
  });
  it('drops checklist items from non-checklists', () => {
    expect(draftFields('sop', draft({ itemsText: 'a\nb' })).items).toEqual([]);
    expect(draftFields('checklist', draft({ itemsText: ' a \n\nb' })).items).toEqual(['a', 'b']);
    const logins = [{ username: ' team ', password: 'test-only' }, { username: '', password: '' }, { username: 'two', password: '' }];
    expect(draftFields('resource', draft({ logins, category: 'Tools' })).logins).toEqual([{ username: 'team', password: 'test-only' }, { username: 'two', password: '' }]);
    expect(draftFields('resource', draft({ logins, category: 'Reference' })).logins).toEqual([]);
    // A login saved before `logins` existed survives an edit.
    expect(draftOf({ username: 'old', password: 'test-only' } as OpsContent).logins).toEqual([{ username: 'old', password: 'test-only' }]);
  });
});

describe('routes and filters', () => {
  it('parses hash routes', () => {
    expect(parseRoute('')).toEqual({ page: 'home' });
    expect(parseRoute('#/sops')).toEqual({ page: 'list', type: 'sop' });
    expect(parseRoute('#/checklists/abc')).toEqual({ page: 'detail', type: 'checklist', id: 'abc' });
    expect(parseRoute('#/edit/x%2Fy')).toEqual({ page: 'edit', id: 'x/y' });
    expect(parseRoute('#/new/resource')).toEqual({ page: 'new', type: 'resource' });
    expect(parseRoute('#/new/bogus')).toEqual({ page: 'home' });
    expect(parseRoute('#/module/lesson-1')).toEqual({ page: 'home' });
  });
  it('filters by title, category and workflow', () => {
    const c = { title: 'Mix Handoff', category: 'Mixing', workflows: ['WEBTOON'], status: 'published' } as OpsContent;
    const f = { q: '', category: '', workflow: '', status: '' };
    expect(matchesFilters(c, { ...f, q: 'handoff' })).toBe(true);
    expect(matchesFilters(c, { ...f, workflow: 'Audible' })).toBe(false);
    expect(matchesFilters(c, { ...f, category: 'Mixing', workflow: 'WEBTOON' })).toBe(true);
  });
  it('turns a Miro frame link into a view-only embed and ignores other links', () => {
    expect(miroEmbedUrl('https://miro.com/app/board/uXjVEKi4sPQ=/?moveToWidget=3458764&share_link_id=1'))
      .toBe('https://miro.com/app/live-embed/uXjVEKi4sPQ=/?moveToWidget=3458764&embedMode=view_only_without_ui');
    expect(miroEmbedUrl('https://evil.com/app/board/x/')).toBe('');
    expect(miroEmbedUrl('https://miro.com.evil.com/app/board/x/')).toBe('');
    expect(miroEmbedUrl('https://example.com/a')).toBe('');
  });
});

describe('sheetsEmbedUrl', () => {
  it('turns a Google Sheets link into a preview embed and ignores other hosts', () => {
    expect(sheetsEmbedUrl('https://docs.google.com/spreadsheets/d/abc_-1/edit?usp=sharing#gid=123'))
      .toBe('https://docs.google.com/spreadsheets/d/abc_-1/preview?gid=123');
    expect(sheetsEmbedUrl('https://docs.google.com/spreadsheets/d/abc/edit')).toBe('https://docs.google.com/spreadsheets/d/abc/preview');
    expect(sheetsEmbedUrl('https://docs.google.com/document/d/abc/edit')).toBe('');
    expect(sheetsEmbedUrl('https://docs.google.com.evil.com/spreadsheets/d/abc')).toBe('');
  });
});

describe('suggestedLevel (SDPF section 6)', () => {
  const mastery = (tiers: EvalTier[]): Partial<Record<MasteryId, EvalTier>> => {
    const ids: MasteryId[] = ['A1', 'A2', 'B1', 'B2', 'B3', 'B4', 'C1', 'C2'];
    return Object.fromEntries(ids.map((id, i) => [id, tiers[i]]));
  };
  it("the doc's own example (8≥B, 4≥A, no Capstone) meets Mid II", () => {
    expect(suggestedLevel(mastery(['A', 'A', 'A', 'B', 'B', 'B', 'A', 'B']), {}, false)).toBe('mid2');
  });
  it('any criterion at D is below Junior, even with everything else high', () => {
    expect(suggestedLevel(mastery(['D', 'S', 'S', 'S', 'S', 'S', 'S', 'S']), {}, false)).toBe('below_baseline');
  });
  it('a criterion never observed falls back to no suggestion yet, not a tier', () => {
    expect(suggestedLevel(mastery(['C', 'C', 'C', 'C', 'C', 'C', 'C', 'not_observed']), {}, false)).toBe('');
  });
  it('all ≥ C is Junior; 6 ≥ B and none below C is Mid I', () => {
    expect(suggestedLevel(mastery(['C', 'C', 'C', 'C', 'C', 'C', 'C', 'C']), {}, false)).toBe('junior');
    expect(suggestedLevel(mastery(['B', 'B', 'B', 'B', 'B', 'B', 'C', 'C']), {}, false)).toBe('mid1');
  });
  it('Senior needs Mid II + a corroborated Capstone + all 5 Reliability gates', () => {
    const allA = mastery(['A', 'A', 'A', 'A', 'S', 'A', 'A', 'A']);
    const gates = { consistency: 'pass', problemSolving: 'pass', discipline: 'pass', collaboration: 'pass', influence: 'pass' } as const;
    expect(suggestedLevel(allA, gates, true)).toBe('senior');
    expect(suggestedLevel(allA, gates, false)).toBe('mid2'); // Capstone not corroborated
    expect(suggestedLevel(allA, { ...gates, influence: 'not_yet' }, true)).toBe('mid2'); // a gate not passed
  });
});

describe('canEvaluate', () => {
  it('allows leadership/admin and the named evaluators who have access, nobody else', () => {
    expect(canEvaluate('leadership', 'a@story.co')).toBe(true);
    expect(canEvaluate('member', 'Tuxedo@story.co')).toBe(true);
    expect(canEvaluate('none', 'tuxedo@story.co')).toBe(false);
    expect(canEvaluate('editor', 'someone@story.co')).toBe(false);
  });
});

describe('sampleStats', () => {
  it('counts tiers per criterion and handoff passes out of the samples that rated it', () => {
    const r = sampleStats([
      { mastery: { A1: 'B', A2: 'not_observed' }, handoff: { P1: 'pass', P2: 'pending' } },
      { mastery: { A1: 'B' }, handoff: { P1: 'fail' } },
    ]);
    expect(r.mastery.find(m => m.id === 'A1')!.counts).toEqual([{ tier: 'B', n: 2 }]);
    expect(r.mastery.find(m => m.id === 'A2')!.counts).toEqual([]);
    expect(r.handoff.find(h => h.id === 'P1')).toMatchObject({ pass: 1, total: 2 });
    expect(r.handoff.find(h => h.id === 'P2')).toMatchObject({ pass: 0, total: 1 }); // "sometimes" is a rating
    expect(r.handoff.find(h => h.id === 'P3')).toMatchObject({ pass: 0, total: 0 }); // unrated
  });
});

describe('levelFromSamples', () => {
  const all = (tier: string) => Object.fromEntries(['A1', 'A2', 'B1', 'B2', 'B3', 'B4', 'C1', 'C2'].map(id => [id, tier]));
  it('is blank without samples and takes the peak tier per criterion across samples', () => {
    expect(levelFromSamples([])).toBe('');
    // sample 1 covers narrative/sound at B, sample 2 covers music at B: together every criterion is B -> not Mid II but Mid I needs 6 >= B
    const s1 = { mastery: { A1: 'B', A2: 'B', B1: 'B', B2: 'B', B3: 'B', B4: 'B' }, reliability: {} } as never;
    const s2 = { mastery: { C1: 'B', C2: 'B' }, reliability: {} } as never;
    expect(levelFromSamples([s1, s2])).toBe('mid1');
    expect(levelFromSamples([{ mastery: all('D'), reliability: {} } as never])).toBe('below_baseline');
  });
  it('needs S twice for a Capstone and Pass on every sample for Senior', () => {
    const base = { ...all('A'), A1: 'S' };
    const pass = { consistency: 'pass', problemSolving: 'pass', discipline: 'pass', collaboration: 'pass', influence: 'pass' };
    const one = { mastery: base, reliability: pass } as never;
    expect(levelFromSamples([one])).toBe('mid2');
    expect(levelFromSamples([one, one])).toBe('senior');
    expect(levelFromSamples([one, { mastery: base, reliability: {} } as never])).toBe('mid2');
  });
});

describe('effectiveMastery (skill matrix cells)', () => {
  it('prefers the recorded evaluation per criterion, falling back to the sample peak, else not_observed', () => {
    const ev = { mastery: { A1: 'B' } } as never;
    const samples = [{ mastery: { A1: 'S', A2: 'C' } } as never];
    const m = effectiveMastery(ev, samples);
    expect(m.A1).toBe('B'); // recorded wins over the sample peak
    expect(m.A2).toBe('C'); // no recorded rating -> falls back to samples
    expect(m.B1).toBe('not_observed'); // neither recorded nor sampled
  });
  it('falls back to samples entirely when there is no recorded evaluation', () => {
    const samples = [{ mastery: { A1: 'D' } } as never, { mastery: { A1: 'A' } } as never];
    expect(effectiveMastery(undefined, samples).A1).toBe('A');
  });
});

describe('producerEntryValid (producer feedback)', () => {
  it('requires evidence for a comment unless the tier is Not observed', () => {
    expect(producerEntryValid({ tier: 'B', comment: 'Great impact', evidence: '' })).toBe(false);
    expect(producerEntryValid({ tier: 'B', comment: 'Great impact', evidence: 'Ep 3 @ 12:34' })).toBe(true);
    expect(producerEntryValid({ tier: 'not_observed', comment: 'Great impact', evidence: '' })).toBe(true);
    expect(producerEntryValid({ tier: 'B', comment: '', evidence: '' })).toBe(true);
  });
});

describe('canGiveProducerFeedback', () => {
  it('is true only for the Story Producer and Leadership titles', () => {
    expect(canGiveProducerFeedback('story_producer')).toBe(true);
    expect(canGiveProducerFeedback('leadership')).toBe(true);
    expect(canGiveProducerFeedback('sound_designer')).toBe(false);
    expect(canGiveProducerFeedback(undefined)).toBe(false);
  });
});

describe('title catalog', () => {
  it('looks up a title by code in the given list', () => {
    const list = [{ code: 'REME', name: 'x', partner: 'p', ratio: 'Vr', languages: ['ja', 'en'] }];
    expect(catalogTitle('REME', list)?.languages).toEqual(['ja', 'en']);
    expect(catalogTitle('nope', list)).toBeUndefined();
    expect(catalogTitle('REME')).toBeUndefined();
  });
});

describe('AU file names', () => {
  const ok = { product: 'Ep31', story: 'PAMA', lang: '', mix: false, version: '6', note: '', signature: 'chau' };
  it('follows the AU spec examples', () => {
    expect(buildAuFilename(ok).name).toBe('Ep31_PAMA_AU_v6_chau');
    expect(buildAuFilename({ ...ok, mix: true, version: '7' }).name).toBe('Ep31_PAMA_AU_MIX_v7_chau');
    expect(buildAuFilename({ ...ok, product: 'Ep5-ExA1', lang: 'en', note: 'skyfix', signature: 'nguyen-van-a' }).name).toBe('Ep5-ExA1_PAMA_en_AU_v6_skyfix_nguyen-van-a');
  });
  it('builds stem names without AU, MIX or version', () => {
    expect(buildAuFilename({ ...ok, story: 'DADE', lang: 'ja', stem: 'DX', mix: true, version: '', note: 'x' }).name).toBe('Ep31_DADE_ja_DX_STEM');
    expect(buildAuFilename({ ...ok, story: 'SOLE', stem: 'ME' }).name).toBe('Ep31_SOLE_ME_STEM');
    expect(buildAuFilename({ ...ok, stem: 'FX', signature: '' }).name).toBe('Ep31_PAMA_FX_STEM');
    ['dx', 'D', 'Dialogue'].forEach(stem => expect(buildAuFilename({ ...ok, stem }).name).toBeNull());
  });
  it('rejects names the exporter would not recognise', () => {
    ['EP31', 'Ep 31', 'PAMA', '', 'Sn1', 'Sna1', 'Sn-A1', 'ExA1', 'Ep5-Ex', 'Ep5-ExA', 'Ep009', 'SnA03', 'Ep5-SnA1', 'Ep1z', 'Ep1-Z'].forEach(product => expect(buildAuFilename({ ...ok, product }).name).toBeNull());
    ['Ep31', 'EpS5', 'Ep5-Ex1', 'Ep5-ExA1', 'SnA1', 'SnB1-b', 'Ep1-z', 'Dm1', 'DmF1'].forEach(product => expect(buildAuFilename({ ...ok, product }).name).toContain(product + '_PAMA'));
    ['EN', 'es2', 'en-ja'].forEach(lang => expect(buildAuFilename({ ...ok, lang }).name).toBeNull());
    expect(buildAuFilename({ ...ok, lang: 'es-MX' }).name).toBe('Ep31_PAMA_es-MX_AU_v6_chau');
    ['v2', 'p12', 'p2-10', 'final', 'new'].forEach(note => expect(buildAuFilename({ ...ok, note }).name).toBeNull());
    expect(buildAuFilename({ ...ok, note: 'skyfix-from-v1' }).name).not.toBeNull();
    ['Chau', 'nguyen.van.a', 'châu', ''].forEach(signature => expect(buildAuFilename({ ...ok, signature }).name).toBeNull());
    ['06', 'v6', '6.1', '0', ''].forEach(version => expect(buildAuFilename({ ...ok, version }).name).toBeNull());
    expect(buildAuFilename({ ...ok, story: 'Pama' }).name).toBeNull();
    expect(buildAuFilename({ ...ok, note: 'châu' }).name).toBeNull();
    expect(buildAuFilename({ ...ok, note: 'x'.repeat(21) }).name).toBeNull();
  });
});

describe('product builder', () => {
  const base = { type: 'Ep' as const, episode: '', kind: '', order: '36', variant: '' };
  it('assembles the product block like the exporter destination screen', () => {
    expect(productOf(base)).toBe('Ep36');
    expect(productOf({ ...base, kind: 'S', order: '5' })).toBe('EpS5');
    expect(productOf({ ...base, type: 'Ex', episode: '5', kind: 'A', order: '1' })).toBe('Ep5-ExA1');
    expect(productOf({ ...base, type: 'Sn', kind: 'B', order: '1', variant: 'b' })).toBe('SnB1-b');
    expect(productOf({ ...base, variant: 'z' })).toBe('Ep36-z');
  });
});

describe('readable item addresses', () => {
  const item = (id: string, title: string, revisionOf?: string) => ({ id, title, revisionOf, type: 'checklist' }) as never;

  it('shortens titles, including Vietnamese ones', () => {
    expect(slugOf('Pro Tools Session Handoff Checklist')).toBe('pro-tools-session-handoff');
    expect(slugOf('[Audio] Đặt tên & Bàn giao')).toBe('dat-ten-ban-giao');
  });

  it('resolves slugs and old ids, keeping the id for revisions and duplicates', () => {
    const live = item('a1', 'Final Mix QC'), draft = item('a2', 'Final Mix QC', 'a1');
    const items = [live, draft];
    expect(itemKey(live, items)).toBe('final-mix-qc');
    expect(itemKey(draft, items)).toBe('a2');
    expect(findItem(items, 'checklist', 'final-mix-qc')).toBe(live);
    expect(findItem(items, 'checklist', 'a2')).toBe(draft);
    expect(findItem(items, 'sop', 'final-mix-qc')).toBeUndefined();
    expect(itemKey(live, [live, item('b', 'Final mix QC')])).toBe('a1');
  });
});

describe('section visibility', () => {
  const visible = (...a: [Parameters<typeof canSeeSection>[0], Parameters<typeof canSeeSection>[2]?]) =>
    (Object.keys(SECTIONS) as (keyof typeof SECTIONS)[]).filter(type => canSeeSection(a[0], type, a[1]));

  it('limits members, and producers with member access to SOPs', () => {
    expect(visible('member', 'story_producer')).toEqual(['sop']);
    expect(visible('member', 'sound_designer')).toEqual(['sop', 'checklist', 'resource']);
    expect(visible('admin', 'story_producer')).toHaveLength(6);
  });
});
