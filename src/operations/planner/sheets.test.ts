// Deadline sheet diff, using the invented demo sheet. No Google, no Firebase.
import { describe, expect, it, vi } from 'vitest';
import { Board, Write, addTasks, allocate, approve, planningPeople, putTask, taskIdOf, taskWarnings } from './model';
import { Diff, diffDeadlines, mapSheetHeaders, planSheetApply } from './imports';
import { connect, demoSheet, disconnect, isConnected, readSheet } from './sheets';

const apply = (board: Board, writes: Write[]): Board => {
  const next = { ...board };
  for (const w of writes) {
    const key = w.col === 'plannerTasks' ? 'tasks' : 'bookings';
    (next as any)[key] = [...(next[key] as { id: string }[]).filter(x => x.id !== w.id), ...(w.data ? [w.data] : [])];
  }
  return next;
};

const TODAY = '2026-12-26';
const id = (title: string, label: string) => taskIdOf(title, 'trailer', label, 'creative');
const existing = (): Board => {
  let b: Board = { tasks: [], bookings: [], days: [], people: planningPeople([{ id: 'an@x.test', email: 'an@x.test', name: 'An', role: 'member', title: 'sound_designer', active: true }], []) };
  const add = (title: string, label: string, due: string) => {
    b = apply(b, addTasks(b, [{ title, kind: 'trailer', label, stage: 'creative', estimatedMinutes: 360, due, sheetDue: due }]));
  };
  add('Paper Lanterns', 'T1', '2026-12-31');
  add('Paper Lanterns', 'T2', '2027-01-07');
  add('Tidal Courier', 'T4', '2027-01-04');
  add('Tidal Courier', 'T4B', '');
  add('Night Orchard', 'T7', '2026-12-30');
  // T1, T7 already carry the sheet's other columns; T4 has a verified Tracker date.
  for (const d of diffDeadlines(demoSheet(), b, TODAY).filter(x => x.task && ['T1', 'T7', 'T4', 'T4B'].includes(x.row.label) && x.row.title !== 'Glass Harbor' && x.row.label !== 'T2')) {
    const { pod, voiceReady, externalCr1, final, batch } = d.row;
    b = apply(b, [putTask({ ...d.task!, sheet: { pod, voiceReady, externalCr1, final, batch }, ...(d.row.label === 'T4' ? { trackerDue: '2027-01-04', sheetDue: '2027-01-04' } : {}) })]);
  }
  return b;
};
const by = (diffs: Diff[]) => Object.fromEntries(diffs.map(d => [`${d.row.title} ${d.row.label}`, d.kind]));
const choose = (diffs: Diff[]) => new Map(diffs.filter(d => d.writable).map(d => [d.key, d.signature]));
const run = (b: Board, values = demoSheet(), chosen = choose(diffDeadlines(values, b, TODAY))) =>
  planSheetApply(b, values, TODAY, {}, chosen, 360, 120);

describe('deadline sheet', () => {
  it('maps by header name and reports missing or repeated headers', () => {
    const header = demoSheet()[0];
    expect(mapSheetHeaders(header)).toMatchObject({ mapping: { title: 0, label: 1, internalCr1: 15, batch: 18 }, missing: [], repeated: [] });
    expect(mapSheetHeaders(header.map(h => (h === 'Final' ? 'Internal CR1' : h)))).toMatchObject({ missing: ['Final'], repeated: ['Internal CR1'] });
  });

  it('classifies two new, one changed, one Tracker override, one undated and keeps T4B apart', () => {
    expect(by(diffDeadlines(demoSheet(), existing(), TODAY))).toEqual({
      'Paper Lanterns T1': 'unchanged', 'Paper Lanterns T2': 'changed', 'Tidal Courier T4': 'conflict',
      'Tidal Courier T4B': 'missing', 'Night Orchard T7': 'unchanged', 'Glass Harbor T1': 'new', 'Glass Harbor T2': 'new',
    });
  });

  it('keeps the Tracker date, the calendar date and T4 vs T4B; applying twice changes nothing', () => {
    const b = apply(existing(), run(existing()));
    const t = (title: string, label: string) => b.tasks.find(x => x.id === id(title, label))!;
    expect(t('paper-lanterns', 'T2')).toMatchObject({ due: '2027-01-05', sheetDue: '2027-01-05' });
    expect(t('tidal-courier', 'T4')).toMatchObject({ trackerDue: '2027-01-04', sheetDue: '2027-01-06' });
    expect(t('glass-harbor', 'T1')).toMatchObject({ due: '2027-01-12', assetsReady: false, actualMinutes: null });
    expect(t('glass-harbor', 'T1').sheet).toMatchObject({ voiceReady: '2026-12-28', externalCr1: '2027-01-11', batch: 'B2' });
    expect(b.tasks.filter(x => x.id === taskIdOf('glass-harbor', 'trailer', 'T1', 'mix'))).toHaveLength(1);
    expect(t('tidal-courier', 'T4B').due).toBe('');
    expect(run(b)).toEqual([]);
    // A retry of the same selection, made before the first apply landed.
    expect(run(b, demoSheet(), choose(diffDeadlines(demoSheet(), existing(), TODAY)))).toEqual([]);
  });

  it('gives the same result whatever the row order, and never deletes a task missing from the sheet', () => {
    const [header, ...rows] = demoSheet();
    const reversed = [header, ...rows.reverse()];
    const sorted = (w: Write[]) => [...w].sort((a, b) => a.id.localeCompare(b.id));
    expect(sorted(run(existing(), reversed))).toEqual(sorted(run(existing())));
    expect(run(existing(), [header, rows[0]]).every(w => w.data !== null)).toBe(true);
  });

  it('rolls December into January and asks to confirm a guessed year', () => {
    const values = demoSheet();
    values[1][15] = '3/1';
    const d = diffDeadlines(values, existing(), TODAY)[0];
    expect(d).toMatchObject({ kind: 'changed', row: { due: '2027-03-01', assumedYear: true } });
    expect(diffDeadlines(values, existing(), '2027-01-03')[0].row.due).toBe('2027-03-01');
  });

  it('flags a date pulled before a booking and moves nothing', () => {
    let b = existing();
    b = apply(b, allocate(b, { taskId: id('paper-lanterns', 'T2'), memberId: 'an@x.test', date: '2027-01-06', minutes: 120, role: 'primary' }, 'assets pending'));
    b = apply(b, approve(b, [b.bookings[0].id]));
    const d = diffDeadlines(demoSheet(), b, TODAY).find(x => x.row.label === 'T2' && x.row.title === 'Paper Lanterns')!;
    expect(d.late).toHaveLength(1);
    const writes = run(b);
    expect(writes.some(w => w.col === 'plannerBookings')).toBe(false);
    const after = apply(b, writes);
    expect(taskWarnings(after, after.tasks.find(x => x.id === d.key)!)).toContain('Booked after the due date');
  });

  it('refuses to apply when the board changed after the preview', () => {
    const b = existing();
    const chosen = choose(diffDeadlines(demoSheet(), b, TODAY));
    const moved = apply(b, [putTask({ ...b.tasks.find(x => x.id === id('paper-lanterns', 'T2'))!, due: '2027-01-02', dueReason: 'agreed with PO' })]);
    expect(() => run(moved, demoSheet(), chosen)).toThrow(/changed since this preview/);
  });

  it('marks duplicate and unreadable rows invalid, and follows an approved alias', () => {
    const values = demoSheet();
    values.push([...values[1]]);
    values[2][15] = 'soon';
    const kinds = diffDeadlines(values, existing(), TODAY).map(d => d.kind);
    expect(kinds[0]).toBe('invalid');
    expect(kinds[1]).toBe('invalid');
    expect(kinds[kinds.length - 1]).toBe('invalid');
    const renamed = demoSheet();
    renamed[6][0] = 'Glass Harbour (working title)';
    renamed[6][1] = 'T9';
    const d = diffDeadlines(renamed, existing(), TODAY, { 'glass-harbour-working-title': 'paper-lanterns' }).find(x => x.row.line === 8)!;
    expect(d).toMatchObject({ key: id('paper-lanterns', 'T9'), kind: 'new' });
    const writes = planSheetApply(existing(), renamed, TODAY, { 'glass-harbour-working-title': 'paper-lanterns' }, new Map([[d.key, d.signature]]), 360, 0);
    expect(writes).toMatchObject([{ data: { title: 'Paper Lanterns', label: 'T9' } }]);
  });
});

describe('google access', () => {
  const google = (reply: object) => vi.stubGlobal('window', { google: { accounts: { oauth2: {
    hasGrantedAllScopes: () => true, revoke: () => {},
    initTokenClient: (o: any) => ({ requestAccessToken: () => o.callback(reply) }),
  } } } });

  it('reports refusal, expiry, 403, 429 and offline, and forgets the token on disconnect', async () => {
    google({ error: 'access_denied' });
    await expect(connect()).rejects.toThrow(/not granted/);
    await expect(readSheet()).rejects.toThrow(/expired/);

    google({ access_token: 'fake', expires_in: 3600 });
    const answer = (status: number, body: object = {}) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }));
    await connect();
    answer(200, { values: [['Title', 46000]] });
    expect(await readSheet()).toEqual([['Title', '46000']]);
    for (const [status, message] of [[403, /cannot read/], [429, /limiting/], [404, /could not be read/], [401, /expired/]] as const) {
      answer(status);
      await expect(readSheet()).rejects.toThrow(message);
    }
    expect(isConnected()).toBe(false);
    await connect();
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
    await expect(readSheet()).rejects.toThrow(/Could not reach Google/);
    disconnect();
    expect(isConnected()).toBe(false);
    vi.unstubAllGlobals();
  });
});
