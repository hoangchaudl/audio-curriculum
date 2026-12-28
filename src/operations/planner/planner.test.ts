// Fake people and titles only.
import { describe, expect, it } from 'vitest';
import type { OpsMember } from '../model';
import {
  Allocation, Board, Write, addTasks, allocate, allocated, approve, checkAllocation, dayLoad, formatChanges, markEntered, mondayOf,
  pendingChanges, planningPeople, putTask, remaining, setLocked, taskIdOf, taskWarnings, todayInVietnam, trackerQueue, unallocate, handoffReady,
  holidayOn, studioClosed, studioDays, workdays,
} from './model';
import { addAsSeparate, applySnapshot, guessMapping, keepTracker, parseDate, parseTable, readDeadlines, readSnapshot, reconcile, DEADLINE_FIELDS, TRACKER_FIELDS, TRACKER_TEMPLATE } from './imports';
import { readHistory, titlesPerGenre } from './history';
import { undoWrites } from './data';

const member = (id: string, name: string, title?: OpsMember['title'], active = true): OpsMember => ({ id, email: id, name, role: 'member', title, active });
const MEMBERS = [
  member('an@x.test', 'An Test', 'sound_designer'), member('binh@x.test', 'Bình Test', 'sound_designer'),
  member('eng1@x.test', 'Kỹ sư Một', 'audio_engineer'), member('eng2@x.test', 'Kỹ sư Hai', 'audio_engineer'),
  member('po@x.test', 'Producer', 'story_producer'), member('gone@x.test', 'Gone', 'sound_designer', false),
];
const empty = (): Board => ({ tasks: [], bookings: [], days: [], people: planningPeople(MEMBERS, []) });

const apply = (board: Board, writes: Write[]): Board => {
  const next = { ...board };
  for (const w of writes) {
    const key = w.col === 'plannerTasks' ? 'tasks' : w.col === 'plannerBookings' ? 'bookings' : w.col === 'plannerDays' ? 'days' : null;
    if (!key) continue;
    const rest = (next[key] as { id: string }[]).filter(x => x.id !== w.id);
    (next as any)[key] = w.data ? [...rest, w.data] : rest;
  }
  return next;
};

// Week of 2026-12-28 (Monday).
const MON = '2026-12-28', TUE = '2026-12-29', WED = '2026-12-30', THU = '2026-12-31';
const creative = taskIdOf('fake-saga', 'trailer', 'T4', 'creative');
const mix = taskIdOf('fake-saga', 'trailer', 'T4', 'mix');
const withTask = (over: Partial<{ estimatedMinutes: number; due: string }> = {}) => {
  const b = apply(empty(), addTasks(empty(), [{ title: 'Fake Saga', kind: 'trailer', label: 'T4', stage: 'creative', estimatedMinutes: 360, due: '2027-01-04', ...over }], 120));
  return apply(b, b.tasks.filter(t => t.stage === 'creative').map(t => putTask({ ...t, assetsReady: true })));
};
const alloc = (b: Board, a: Partial<Allocation>, reason = '') =>
  apply(b, allocate(b, { taskId: creative, memberId: 'an@x.test', date: MON, minutes: 240, role: 'primary', ...a }, reason));
const errorsOf = (b: Board, a: Partial<Allocation>) => checkAllocation(b, { taskId: creative, memberId: 'an@x.test', date: MON, minutes: 60, role: 'primary', ...a }).errors;

describe('roster', () => {
  it('lists active makers; engineers take Creative and Mix and skip genre', () => {
    const people = empty().people;
    expect(people.map(p => p.id)).not.toContain('po@x.test');
    expect(people.map(p => p.id)).not.toContain('gone@x.test');
    for (const id of ['eng1@x.test', 'eng2@x.test']) {
      const p = people.find(x => x.id === id)!;
      expect(p).toMatchObject({ primaryStage: 'mix', genrePolicy: 'skip' });
      expect(p.eligibleStages).toEqual(expect.arrayContaining(['creative', 'mix']));
      expect(errorsOf(withTask(), { memberId: id })).toEqual([]);
    }
  });
});

describe('capacity', () => {
  it('splits 6h as 4 + 2 and returns hours to the backlog', () => {
    let b = alloc(withTask(), {});
    b = alloc(b, { date: TUE, minutes: 120 });
    const task = b.tasks.find(t => t.id === creative)!;
    expect(remaining(b, task)).toBe(0);
    expect(errorsOf(b, { date: WED })).toContain('More than the task estimate.');
    b = apply(b, unallocate(b, b.bookings[0].id));
    expect(remaining(b, task)).toBeGreaterThan(0);
  });
  it('subtracts half-day PTO and meetings once, not WFH', () => {
    const b = withTask();
    b.days = [{ id: `an@x.test_${MON}`, memberId: 'an@x.test', date: MON, capacityMinutes: null, ptoMinutes: 240, meetingMinutes: 60, wfh: true }];
    const load = dayLoad(b, b.people.find(p => p.id === 'an@x.test')!, MON);
    expect(load).toMatchObject({ capacity: 180, free: 180, wfh: true, status: 'free' });
    expect(errorsOf(b, { minutes: 240 })).toContain('Not enough free hours that day.');
    b.days[0].ptoMinutes = 480;
    expect(errorsOf(b, {})).toContain('This person is on PTO that day.');
  });
  it('keeps Unknown, Not planned and Free apart', () => {
    const b = withTask(), p = b.people.find(x => x.id === 'an@x.test')!;
    expect(dayLoad(b, p, MON).status).toBe('unknown');
    expect(dayLoad(b, p, '2027-01-02').status).toBe('off'); // Saturday
  });
  it('leaves 3h when 5h of mix is held on an 8h day', () => {
    let b = apply(empty(), addTasks(empty(), [{ title: 'Fake Saga', kind: 'trailer', label: 'T4', stage: 'mix', estimatedMinutes: 300, due: '2027-01-04' }, { title: 'Other', kind: 'other', label: '', stage: 'creative', estimatedMinutes: 480 }]));
    b = alloc(b, { taskId: mix, memberId: 'eng1@x.test', minutes: 300 });
    expect(dayLoad(b, b.people.find(p => p.id === 'eng1@x.test')!, MON).free).toBe(180);
  });
  it('rejects odd steps, designers on mix, and asks a reason past the due date', () => {
    const b = withTask({ due: TUE });
    expect(errorsOf(b, { minutes: 20 })).toContain('Hours must be positive, in 15 minute steps.');
    expect(errorsOf(b, { minutes: -15 })).toHaveLength(1);
    expect(errorsOf(b, { taskId: mix })).toContain('This person is not set up for this stage.');
    expect(() => alloc(b, { date: WED })).toThrow('Write a reason');
    expect(alloc(b, { date: WED }, 'client moved').bookings).toHaveLength(1);
  });
});

describe('studio day off by hand', () => {
  it('closes the date for everyone and reopens it to usual hours', () => {
    const put = (b: Board, closed: boolean) => apply(b, studioDays(b, MON, closed).map(d => ({ col: 'plannerDays' as const, id: d.id, data: d })));
    const off = put(empty(), true);
    expect(studioClosed(off, MON)).toBe(true);
    expect([holidayOn(off, MON), holidayOn(off, TUE)]).toEqual([true, false]);
    expect(workdays('2026-12-31', '2027-01-04')).toEqual(['2026-12-31', '2027-01-01', '2027-01-04']);
    expect(off.people.map(p => dayLoad(off, p, MON).status)).toEqual(off.people.map(() => 'off'));
    const back = put(off, false);
    expect(studioClosed(back, MON)).toBe(false);
    expect(dayLoad(back, back.people[0], MON)).toMatchObject({ capacity: 480, status: 'unknown' });
  });
});

describe('mix handoff', () => {
  it('creates one linked mix task, and never a second one', () => {
    const b = withTask();
    expect(b.tasks.map(t => t.stage).sort()).toEqual(['creative', 'mix']);
    expect(() => addTasks(b, [{ title: 'Fake Saga', kind: 'trailer', label: 'T4', stage: 'creative', estimatedMinutes: 360 }], 120)).toThrow('already exist');
    expect(taskIdOf('fake-saga', 'trailer', 'T4B', 'creative')).not.toBe(creative);
  });
  it('stays waiting until the right version is handed off, and flags moves without moving anything', () => {
    let b = alloc(withTask(), {});
    b = alloc(b, { taskId: mix, memberId: 'eng1@x.test', date: WED, minutes: 120 }, 'mix date not set yet');
    const task = () => b.tasks.find(t => t.id === mix)!;
    const c = () => b.tasks.find(t => t.id === creative)!;
    expect(handoffReady(b, task())).toBe(false);
    expect(handoffReady(apply(b, [putTask({ ...c(), completedAt: WED })]), task())).toBe(false); // delivered, but the client has not approved
    b = apply(b, [putTask({ ...c(), handoffVersion: 1 })]);
    expect(handoffReady(b, task())).toBe(false); // a trailer needs the recorded Producer approval
    b = { ...b, trailers: [{ id: c().deliverableId, version: 1, sent: 1, approved: 1, mixDone: 0, history: [] }] };
    expect(handoffReady(b, task())).toBe(true);
    b = apply(b, [putTask({ ...c(), version: 2 })]);
    expect(handoffReady(b, task())).toBe(false);
    expect(taskWarnings(b, task())).toContain('Creative version changed after handoff');
    b = alloc(b, { date: THU, minutes: 60 }); // creative slips past the mix day
    expect(taskWarnings(b, task())).toContain('Creative finishes on or after the first mix day');
    expect(b.bookings.find(x => x.taskId === mix)!.date).toBe(WED);
  });
});

describe('review and Tracker queue', () => {
  it('approve -> needs Tracker -> entered; a later move keeps the old one until removed', () => {
    let b = alloc(withTask(), {});
    b = apply(b, approve(b, pendingChanges(b).map(x => x.id)));
    expect(trackerQueue(b)).toHaveLength(1);
    expect(b.bookings[0]).toMatchObject({ state: 'approved', visible: false });
    b = apply(b, markEntered(b, [b.bookings[0].id]));
    expect(b.bookings[0].state).toBe('entered');
    const oldId = b.bookings[0].id;
    b = alloc(b, { bookingId: oldId, memberId: 'binh@x.test', date: TUE });
    expect(pendingChanges(b)).toHaveLength(2);
    expect(allocated(b, creative)).toBe(240); // not double counted
    b = apply(b, approve(b, pendingChanges(b).map(x => x.id)));
    expect(formatChanges(b, trackerQueue(b))).toContain('REMOVE\tAn Test');
    b = apply(b, markEntered(b, [oldId]));
    expect(b.bookings).toHaveLength(1);
  });
  it('confirms internal work in the Hub and shows it to the member', () => {
    let b = apply(empty(), addTasks(empty(), [{ title: 'Library upload', kind: 'other', label: '', stage: 'internal', estimatedMinutes: 120 }]));
    b = alloc(b, { taskId: b.tasks[0].id, minutes: 120 });
    b = apply(b, approve(b, [b.bookings[0].id]));
    expect(b.bookings[0]).toMatchObject({ state: 'confirmed', visible: true });
    expect(trackerQueue(b)).toHaveLength(0);
  });
  it('refuses to move a locked booking', () => {
    let b = alloc(withTask(), {});
    b = apply(b, setLocked(b, b.bookings[0].id, true));
    expect(errorsOf(b, { bookingId: b.bookings[0].id })).toContain('This booking is locked. Unlock it first.');
    expect(() => unallocate(b, b.bookings[0].id)).toThrow('locked');
  });
  it('undoes only when nothing changed since', () => {
    const before = withTask();
    const writes = allocate(before, { taskId: creative, memberId: 'an@x.test', date: MON, minutes: 60, role: 'primary' });
    const after = apply(before, writes);
    const undo = { label: 'x', writes: writes.map(w => ({ ...w, data: null })), expect: writes };
    expect(apply(after, undoWrites(undo)(after)).bookings).toHaveLength(0);
    const moved = apply(after, setLocked(after, after.bookings[0].id, true));
    expect(() => undoWrites(undo)(moved)).toThrow('Nothing was undone');
  });
});

const snapshotRows = (lines: string[], b: Board, aliases: Record<string, string> = {}) => {
  const rows = parseTable([TRACKER_TEMPLATE, ...lines].join('\n'));
  const { header, mapping } = guessMapping(rows, TRACKER_FIELDS);
  return readSnapshot(rows, header, mapping, b.people, '2026-12-26', 'mdy', {}, aliases);
};
// ID, Type, Title, Kind, Episode, Stage, Member, Date, Hours, Deadline
const line = (member: string, date: string, hrs: string, extra: { type?: string; label?: string; deadline?: string; title?: string } = {}) =>
  ['', extra.type ?? '', extra.title ?? 'Fake Saga', 'trailer', extra.label ?? 'T4', 'Creative', member, date, hrs, extra.deadline ?? ''].join('\t');
const snap = (b: Board, lines: string[]) => applySnapshot(b, { source: 'test', importedAt: '2026-12-26T00:00:00Z', dataUpdatedAt: '2026-12-26T00:00:00Z', level: 'manual', rows: snapshotRows(lines, b) });

describe('import -> draft -> approve -> reconcile -> verified', () => {
  it('verifies in place, imports twice without duplicates, never counts twice', () => {
    let b = alloc(withTask(), {});
    b = apply(b, approve(b, [b.bookings[0].id]));
    const lines = [line('An Test', MON, '4'), line('binh@x.test', TUE, '2', { label: 'T5' })];
    b = apply(b, snap(b, lines));
    b = apply(b, snap(b, lines));
    expect(b.bookings).toHaveLength(2);
    expect(b.bookings.every(x => x.state === 'verified' && x.locked && x.visible)).toBe(true);
    expect(dayLoad(b, b.people.find(p => p.id === 'an@x.test')!, MON).booked).toBe(240);
    // A later snapshot without a row does not cancel it.
    b = apply(b, snap(b, [lines[1]]));
    expect(b.bookings).toHaveLength(2);
  });
  it('asks about a shortened title instead of adding the hours twice, and remembers the answer', () => {
    let b = alloc(withTask(), {});
    const rows = snapshotRows([line('An Test', MON, '4', { title: 'Fake Sag' })], b);
    expect(reconcile(b, rows)).toMatchObject({ added: [], matched: [], conflicts: [{ candidates: [{ id: b.bookings[0].id }] }] });
    b = apply(b, keepTracker(b, rows[0], b.bookings[0].id));
    expect(reconcile(b, rows)).toMatchObject({ added: [], conflicts: [], matched: [{ booking: { id: b.bookings[0].id } }] });
    // Other work of the same person is not mistaken for it.
    expect(reconcile(b, snapshotRows([line('An Test', MON, '4', { title: 'Other Show' })], b)).added).toHaveLength(1);
  });
  it('reads a title approved as an alias on the deadline sheet as that title', () => {
    const b = alloc(withTask(), {});
    const rows = snapshotRows([line('An Test', MON, '4', { title: 'The FS' })], b, { 'the-fs': 'fake-saga' });
    expect(reconcile(b, rows)).toMatchObject({ added: [], conflicts: [], matched: [{ booking: { id: b.bookings[0].id } }] });
  });
  it('raises a conflict instead of adding when the day or person differs, until the planner chooses', () => {
    let b = alloc(withTask(), {});
    const rows = snapshotRows([line('An Test', TUE, '4')], b);
    expect(reconcile(b, rows)).toMatchObject({ added: [], matched: [] });
    b = apply(b, snap(b, [line('An Test', TUE, '4')]));
    expect(b.bookings).toHaveLength(1);
    expect(b.bookings[0].date).toBe(MON);
    b = apply(b, keepTracker(b, rows[0], b.bookings[0].id));
    expect(b.bookings).toHaveLength(1);
    expect(b.bookings[0]).toMatchObject({ date: TUE, state: 'verified' });
    expect(reconcile(b, rows).conflicts).toHaveLength(0);
    expect(addAsSeparate(b, rows[0])).toHaveLength(1);
  });
  it('asks before adding when a verified booking seems to have moved, and never overwrites it', () => {
    let b = withTask();
    b = apply(b, snap(b, [line('An Test', MON, '4')]));
    const moved = snapshotRows([line('An Test', TUE, '4')], b);
    expect(reconcile(b, moved)).toMatchObject({ added: [], conflicts: [{ row: { date: TUE } }] });
    b = apply(b, keepTracker(b, moved[0], b.bookings[0].id));
    // New work on the old day has the moved booking's original identity.
    const again = snapshotRows([line('An Test', MON, '4')], b);
    b = apply(b, addAsSeparate(b, again[0]));
    expect(b.bookings.map(x => x.date).sort()).toEqual([MON, TUE]);
    expect(reconcile(b, snapshotRows([line('An Test', MON, '4'), line('An Test', TUE, '4')], b))).toMatchObject({ added: [], conflicts: [] });
  });
  it('rejects two rows for the same work and day, and ignores a row we are removing', () => {
    const rows = snapshotRows([line('An Test', MON, '2'), line('An Test', MON, '3')], empty());
    expect(rows[1].errors[0]).toContain('Duplicate row');
    let b = alloc(withTask(), {});
    b = apply(b, approve(b, [b.bookings[0].id]));
    b = apply(b, unallocate(b, b.bookings[0].id));
    expect(reconcile(b, snapshotRows([line('An Test', MON, '4')], b))).toEqual({ added: [], matched: [], conflicts: [] });
  });
  it('records PTO and a Tracker deadline, and flags the difference from the sheet', () => {
    const b0 = withTask();
    const c = b0.tasks.find(t => t.id === creative)!;
    let b = apply(b0, [putTask({ ...c, sheetDue: '2027-01-04' })]);
    b = apply(b, snap(b, [line('An Test', MON, '2', { deadline: '2027-01-06' }), ['', 'PTO', '', '', '', '', 'An Test', TUE, '4', ''].join('\t')]));
    const task = b.tasks.find(t => t.id === creative)!;
    expect(task).toMatchObject({ due: '2027-01-04', trackerDue: '2027-01-06' });
    expect(taskWarnings(b, task)).toContain('Tracker deadline differs from the sheet');
    expect(dayLoad(b, b.people.find(p => p.id === 'an@x.test')!, TUE)).toMatchObject({ capacity: 240, pto: 240 });
  });
  it('never guesses a similar name', () => {
    expect(snapshotRows([line('An', MON, '1')], empty())[0].errors).toContain('Choose who this is');
  });
});

describe('deadline import', () => {
  it('reads dates as calendar dates, across the year end', () => {
    expect(parseDate('2027-01-04', '2026-12-26')).toEqual({ date: '2027-01-04' });
    expect(parseDate('46386', '2026-12-26')).toEqual({ date: '2026-12-30' });
    expect(parseDate('1/4', '2026-12-26')).toEqual({ date: '2027-01-04', assumedYear: true });
    expect(parseDate('Dec 30', '2027-01-03')).toEqual({ date: '2026-12-30', assumedYear: true });
    expect(parseDate('4/1/2027', '2026-12-26', 'dmy')).toEqual({ date: '2027-01-04' });
    expect(parseDate('', '2026-12-26')).toEqual({ date: '' });
    expect(parseDate('2/30/2027', '2026-12-26').error).toBeTruthy();
  });
  it('previews new, duplicate, changed and broken rows', () => {
    const rows = parseTable('Deadlines\nTitle,Trailer,Voice Ready,Internal CR1\n"Fake, Saga",T1,,12/31/2026\n"Fake, Saga",T1,,12/31/2026\nFake Saga,T4,,1/8/2027\n,T9,,x');
    const { header, mapping } = guessMapping(rows, DEADLINE_FIELDS);
    expect(header).toBe(1);
    const b = withTask();
    const c = b.tasks.find(t => t.id === creative)!;
    b.tasks = b.tasks.map(t => (t.id === creative ? { ...c, sheetDue: '2027-01-04' } : t));
    const out = readDeadlines(rows, header, mapping, b, '2026-12-26', 'mdy', 'creative');
    expect(out.map(r => r.status)).toEqual(['new', 'duplicate', 'changed', 'error']);
    expect(out[0].due).toBe('2026-12-31');
    expect(readDeadlines(rows, header, mapping, empty(), '2026-12-26', 'mdy', 'mix')[0].due).toBe('');
  });
  it('uses the Vietnam calendar for "today"', () => {
    expect(todayInVietnam(new Date('2026-12-31T18:00:00Z'))).toBe('2027-01-01');
    expect(mondayOf('2027-01-01')).toBe('2026-12-28');
  });
});

describe('title history adapter', () => {
  it('uses approved ids only and counts a title once per genre', () => {
    const rec = { member: 'An Test', title: 'Fake Saga', format: 'Episode + Trailer', genre: 'Fantasy | Romance' };
    const { experience, unmatched } = readHistory([rec, { ...rec, format: 'Chưa rõ' }, { ...rec, member: 'An' }], { 'An Test': 'an@x.test' });
    expect(unmatched).toEqual(['An']);
    expect(experience.map(e => e.format)).toEqual(['episode', 'trailer', 'unknown']);
    expect(titlesPerGenre(experience)).toEqual({ Fantasy: 1, Romance: 1 });
  });
});

describe('Tracker stage names', () => {
  it('only the Mix milestone and the Audio revision count as Audio hours', () => {
    const rows = [['Stage'], ...['Mix Master', 'Mix / Master', 'Mixing Note', 'Audio Creative', 'Revise (Sound Designers)', 'Revise (Animators)'].map(x => [x])];
    expect(readSnapshot(rows, 0, { stage: 0 }, [], '2026-12-28', 'mdy').map(r => (r.errors.includes('Unknown stage') ? '' : r.stage)))
      .toEqual(['mix', 'mix', '', 'creative', 'revise', '']);
  });
});
