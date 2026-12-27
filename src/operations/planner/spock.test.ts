// Fictional names only.
import { describe, expect, it, vi } from 'vitest';
import { parseCalendar, parseSummary } from '../../../api/_spock.js';
import { createHandler } from '../../../api/spock.js';
import { createCron, runSync } from '../../../api/spock-cron.js';
import { needsPlan } from './allocation';
import { Board, Day, Write, mixDemand, dayLoad, halfLabel, isConfirmed, planningPeople } from './model';
import { applyChanges, planSync, suggestMember } from './spock';
import { TRACKER_FIELDS, applySnapshot, readSnapshot } from './imports';

const AN = 'an@x.test', BINH = 'binh@x.test';
const people = planningPeople([
  { id: AN, email: AN, name: 'An Test', role: 'member', title: 'sound_designer', active: true },
  { id: BINH, email: BINH, name: 'Bình Test', role: 'member', title: 'sound_designer', active: true },
], []);
const board = (days: Day[] = [], bookings: Board['bookings'] = []): Board => ({ tasks: [], bookings, days, people });
const apply = (b: Board, writes: Write[]): Board => writes.reduce((x, w) => ({
  ...x, days: [...x.days.filter(d => d.id !== w.id), ...(w.data ? [w.data as Day] : [])],
}), b);

const event = (uid: string, summary: string, date: string, extra: string[] = []) =>
  ['BEGIN:VEVENT', `UID:${uid}`, `DTSTART;VALUE=DATE:${date}`, `SUMMARY:${summary}`, ...extra, 'END:VEVENT'];
const ics = (...events: string[][]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flat(), 'END:VCALENDAR'].join('\r\n');
const read = (text: string) => parseCalendar(text, { from: '2026-01-01', to: '2027-12-31' });
const config = { aliases: { 'an test': AN, 'bình test': BINH } };
const sync = async (b: Board, ...events: string[][]) => {
  const plan = planSync(b, await read(ics(...events)), config);
  return { plan, board: apply(b, applyChanges(b, plan.changes.filter(c => c.selected))) };
};
const meeting = (date: string): Day => ({ id: `${AN}_${date}`, memberId: AN, date, capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 60, wfh: false });

describe('summary and dates', () => {
  it('reads type and half, checking unpaid leave before paid leave', () => {
    expect(parseSummary('An Test - Non paid leave')).toMatchObject({ name: 'An Test', type: 'non paid leave', half: '' });
    expect(parseSummary('An Test: PAID LEAVE (pm)')).toMatchObject({ name: 'An Test', type: 'paid leave', half: 'pm' });
    // The live feed's shape: "Name - Type - All day" / "- PM only".
    expect(parseSummary('Lâm Test - Paid Leave - All day')).toMatchObject({ name: 'Lâm Test', type: 'paid leave', half: '' });
    expect(parseSummary('Lâm Test - Work From Home - PM only')).toMatchObject({ name: 'Lâm Test', type: 'work from home', half: 'pm' });
    expect(parseSummary('Lâm Test Work From Home AM')).toMatchObject({ name: 'Lâm Test', type: 'work from home', half: 'am' });
    expect(parseSummary('An Test Out of Office (Overtime)').type).toBe('out of office (overtime)');
    expect(parseSummary('An Test Sabbatical')).toMatchObject({ name: '', type: '' });
  });
  it('treats a date with no end as one day, DTEND as exclusive, and unfolds lines', async () => {
    const out = await read(ics(
      event('a', 'An Test - Paid\r\n  Leave', '20261230'),
      event('b', 'Bình Test - Work From Home', '20261228', ['DTEND;VALUE=DATE:20261230']),
    ));
    expect(out.map(e => `${e.name}|${e.date}|${e.half}`)).toEqual(['Bình Test|2026-12-28|full', 'Bình Test|2026-12-29|full', 'An Test|2026-12-30|full']);
    expect(JSON.stringify(out)).not.toContain('UID');
  });
  it('normalizes timed events to Vietnam and leaves odd hours for review', async () => {
    const timed = (uid: string, start: string, end: string) => ['BEGIN:VEVENT', `UID:${uid}`, `DTSTART:${start}`, `DTEND:${end}`, 'SUMMARY:An Test Paid Leave', 'END:VEVENT'];
    const out = await read(ics(timed('pm', '20261229T060000Z', '20261229T110000Z'), timed('odd', '20261230T030000Z', '20261230T080000Z')));
    expect(out.map(e => [e.date, e.half])).toEqual([['2026-12-29', 'pm'], ['2026-12-30', 'unclear']]);
  });
  it('expands recurrence with exceptions, and skips excluded dates', async () => {
    const out = await read(ics(
      event('r', 'An Test Work From Home', '20261228', ['RRULE:FREQ=DAILY;COUNT=4', 'EXDATE;VALUE=DATE:20261229']),
      event('r', 'An Test Work From Home', '20270105', ['RECURRENCE-ID;VALUE=DATE:20261230']),
    ));
    expect(out.map(e => e.date)).toEqual(['2026-12-28', '2026-12-31', '2027-01-05']);
    expect(new Set(out.map(e => e.key)).size).toBe(3);
  });
});

describe('capacity from the calendar', () => {
  const load = (b: Board, date: string) => dayLoad(b, b.people.find(p => p.id === AN)!, date);
  it('WFH keeps 8h; WFH AM + PTO PM + 1h meeting = 3h; full PTO = 0; no record = unknown', async () => {
    const { board: b } = await sync(board([meeting('2026-12-30')]),
      event('1', 'An Test Work From Home', '20261228'),
      event('2', 'An Test Work From Home AM', '20261230'),
      event('3', 'An Test Paid Leave PM', '20261230'),
      event('4', 'An Test Paid Leave', '20261231'));
    expect(load(b, '2026-12-28')).toMatchObject({ capacity: 480, wfh: true, status: 'free', pto: 0 });
    expect(load(b, '2026-12-30')).toMatchObject({ capacity: 180, wfh: true, pto: 240 });
    expect(load(b, '2026-12-31')).toMatchObject({ capacity: 0, status: 'pto' });
    expect(load(b, '2026-12-29').status).toBe('unknown');
    const day = b.days.find(d => d.date === '2026-12-30');
    expect([halfLabel(day, 'wfh'), halfLabel(day, 'pto')]).toEqual(['AM', 'PM']);
    const booked = { ...b, bookings: [{ id: 'x', memberId: AN, date: '2026-12-30', minutes: 240, removal: '' } as Board['bookings'][number]] };
    expect(load(booked, '2026-12-30').over).toBe(60);
  });
  it('a half day of WFH alone does not vouch for the other half', async () => {
    const { board: b } = await sync(board(), event('1', 'An Test Work From Home AM', '20261228'));
    expect(isConfirmed(b.days[0])).toBe(false);
  });
  it('never adds hand-entered and calendar leave together, and a planner can overrule the calendar', async () => {
    const manual = { ...meeting('2026-12-30'), meetingMinutes: 0, ptoMinutes: 240 };
    const { board: b } = await sync(board([manual]), event('1', 'An Test Paid Leave PM', '20261230'));
    expect(load(b, '2026-12-30').pto).toBe(240);
    expect(load(board([{ ...b.days[0], ptoMinutes: 0, spockOff: true }]), '2026-12-30')).toMatchObject({ pto: 0, capacity: 480 });
  });
});

describe('repeat reads', () => {
  const leave = (uid: string, date: string, extra: string[] = []) => event(uid, 'An Test Paid Leave', date, extra);
  it('is idempotent and counts the same event once', async () => {
    const first = await sync(board(), leave('1', '20261230'), leave('1', '20261230'), leave('2', '20261230'));
    expect(first.plan.months['2026-12'].pto).toBe(1);
    expect((await sync(first.board, leave('1', '20261230'), leave('2', '20261230'))).plan.changes).toEqual([]);
  });
  it('moves and cancels on proof, but only asks about a missing entry, and ignores an empty feed', async () => {
    const start = (await sync(board([meeting('2026-12-30')]), leave('1', '20261230'), leave('2', '20261228'))).board;
    const moved = await sync(start, leave('1', '20261231'), leave('2', '20261228'));
    expect(moved.plan.changes.map(c => [c.date, c.kind])).toEqual([['2026-12-30', 'remove'], ['2026-12-31', 'add']]);
    // The meeting on the old day survives the removal.
    expect(moved.board.days.find(d => d.date === '2026-12-30')).toEqual(meeting('2026-12-30'));
    const cancelled = await sync(start, leave('1', '20261230', ['STATUS:CANCELLED']), leave('2', '20261228'));
    expect(cancelled.plan.changes.map(c => c.kind)).toEqual(['remove']);
    const missing = await sync(start, leave('2', '20261228'), leave('3', '20270104'));
    expect(missing.plan.changes.find(c => c.date === '2026-12-30')).toMatchObject({ kind: 'missing', selected: false });
    expect(planSync(start, [], config).changes).toEqual([]);
  });
  it('flags WFH and leave on the same half', async () => {
    const { plan } = await sync(board(), leave('1', '20261230'), event('2', 'An Test Work From Home', '20261230'));
    expect(plan.changes[0]).toMatchObject({ kind: 'conflict', selected: false });
  });
  it('holds back unknown types and unconfirmed or colliding names', async () => {
    const { plan } = await sync(board(), event('1', 'Test Paid Leave', '20261230'), event('2', 'An Test Out of Office', '20261230'));
    expect(plan.unresolved.map(u => u.reason).sort()).toEqual(['name', 'type']);
    expect(plan.changes).toEqual([]);
    expect(suggestMember('Test', people)).toBe('');
    expect(suggestMember('Quân', [{ ...people[0], name: 'Quân' }, { ...people[1], name: 'Quân' }])).toBe('');
  });
});

describe('snapshot attendance rows', () => {
  const map = Object.fromEntries(TRACKER_FIELDS.map((f, i) => [f.key, i]));
  const row = (type: string, extra: Record<string, string> = {}) => TRACKER_FIELDS.map(f => ({ type, member: AN, date: '2026-12-28', ...extra } as Record<string, string>)[f.key] ?? '');
  const rows = (...r: string[][]) => readSnapshot([TRACKER_FIELDS.map(f => f.label), ...r], 0, map, people, '2026-12-26', 'mdy');
  const snap = (r: ReturnType<typeof rows>) => ({ source: 't', importedAt: '', dataUpdatedAt: '', level: 'manual' as const, rows: r });
  it('rejects unknown types instead of booking them', () => {
    expect(rows(row('Sick', { hours: '8' }))[0].errors).toContain('Unknown type');
  });
  it('handles ranges, corrections and conflicting duplicates', () => {
    const b = apply(board(), applySnapshot(board(), snap(rows(row('WFH', { endDate: '2027-01-01' })))).filter(w => w.col === 'plannerDays'));
    expect(b.days).toHaveLength(5);
    const cleared = apply(b, applySnapshot(b, snap(rows(row('Cancel WFH')))).filter(w => w.col === 'plannerDays'));
    expect(cleared.days.find(d => d.date === '2026-12-28')!.wfh).toBe(false);
    expect(() => applySnapshot(board(), snap(rows(row('PTO', { hours: '4' }), row('PTO', { hours: '8' }))))).toThrow(/different hours/);
  });
});

describe('server route', () => {
  const call = async (handler: ReturnType<typeof createHandler>, headers: Record<string, string> = { authorization: 'Bearer t' }) => {
    let body = '';
    const res = { statusCode: 0, setHeader: () => {}, end: (s: string) => { body = s; } };
    await handler({ method: 'POST', headers }, res);
    return { status: res.statusCode, body, json: JSON.parse(body) };
  };
  const secret = 'webcal://calendar.example.test/private-token';
  const feed = (text: string) => vi.fn(async () => new Response(text));
  it('refuses without a leader token and never reaches the feed', async () => {
    const fetchFeed = feed(ics());
    vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
    expect((await call(createHandler({ feedUrl: secret, fetchFeed }), {})).status).toBe(401);
    // Only a real refusal reads as "no permission".
    const as = (claims: object) => ({ authorization: `Bearer h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s` });
    const who = { user_id: 'u1', email: 'An@x.test', email_verified: true };
    const docs = (profile: [number, string?], ops: [number, string?, boolean?]) => vi.stubGlobal('fetch', async (url: string) => {
      const [status, role, active = true] = url.includes('/users/u1') ? profile : url.includes('/operationsMembers/an%40x.test') ? ops : [500];
      return new Response(JSON.stringify({ fields: { role: { stringValue: role }, active: { booleanValue: active } } }), { status });
    });
    const answer = async (claims = who) => (await call(createHandler({ feedUrl: secret, fetchFeed: feed(ics()) }), as(claims))).status;
    docs([200, 'admin'], [200, 'member']);
    expect(await answer()).toBe(200);
    docs([404], [200, 'leadership']);
    expect(await answer()).toBe(200);
    // An unverified address cannot borrow a membership.
    expect(await answer({ ...who, email_verified: false })).toBe(403);
    for (const [profile, ops, status] of [
      [[200, 'editor'], [200, 'member'], 403], [[404], [200, 'leadership', false], 403],
      [[401], [401], 401], [[429], [429], 502],
    ] as const) {
      docs([...profile], [...ops]);
      expect(await answer()).toBe(status);
    }
    expect((await call(createHandler({ feedUrl: secret, fetchFeed }))).status).toBe(401);
    expect(fetchFeed).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it('reads over https without redirects and never echoes the URL', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ fields: { role: { stringValue: 'admin' } } })));
    const leader = { authorization: `Bearer h.${Buffer.from('{"user_id":"u1"}').toString('base64url')}.s` };
    const fetchFeed = feed(ics(event('1', 'An Test Paid Leave', '20261230', ['DESCRIPTION:private reason'])));
    const ok = await call(createHandler({ feedUrl: secret, fetchFeed, now: () => new Date('2026-12-26T00:00:00Z') }), leader);
    expect(ok.json.events).toHaveLength(1);
    expect(ok.body).not.toMatch(/private|token/);
    expect(fetchFeed.mock.calls[0]).toMatchObject(['https://calendar.example.test/private-token', { redirect: 'error' }]);
    const failed = await call(createHandler({ feedUrl: secret, fetchFeed: async () => { throw new Error(`could not reach ${secret}`); } }), leader);
    expect(failed.json).toEqual({ error: 'feed_failed' });
    expect((await call(createHandler({ feedUrl: '', fetchFeed }), leader)).json.error).toBe('not_configured');
    vi.unstubAllGlobals();
  });
});

describe('completed work', () => {
  it('is not planned again', () => {
    const done = { id: 't', stage: 'mix', estimatedMinutes: 120, completedAt: '2026-12-28', due: '', trackerDue: '' } as Board['tasks'][number];
    const b = { ...board(), tasks: [done] };
    expect(needsPlan(b, done)).toBe(false);
    expect(mixDemand(b, '2026-12-28', '2027-01-03').unbooked).toBe(0);
  });
});

describe('daily job', () => {
  const enc = (v: any): any => typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v }
    : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
  const feed = async () => new Response(ics(event('1', 'An Test Paid Leave', '20261230')));
  // A stand-in for the Firestore REST API.
  const firestore = (config: object) => {
    const commits: any[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith(':commit')) { commits.push(JSON.parse(init!.body as string).writes); return Response.json({}); }
      if (url.endsWith('plannerMeta/spock')) return Response.json({ fields: enc(config).mapValue.fields });
      if (url.endsWith('plannerMeta/board')) return Response.json({ fields: { rev: { integerValue: '7' } }, updateTime: 't7' });
      if (url.includes('operationsMembers')) return Response.json({ documents: [{ name: `x/${AN}`, fields: { active: { booleanValue: true } } }] });
      return Response.json({});
    });
    return commits;
  };
  const run = () => runSync({ feedUrl: 'https://calendar.example.test/t', token: 't', firestore: 'http://x/v1/projects/p/databases/d/documents', fetchFeed: feed, now: () => new Date('2026-12-28T00:00:00Z') });

  it('runs only for Vercel cron with its secret', async () => {
    const status = async (secret: string | undefined, authorization: string) => {
      const res = { statusCode: 0, setHeader: () => {}, end: () => {} };
      await createCron({ secret })({ headers: { authorization } }, res);
      return res.statusCode;
    };
    expect(await status(undefined, 'Bearer undefined')).toBe(401);
    expect(await status('s', 'Bearer wrong')).toBe(401);
    expect(await status('s', 'Bearer s')).toBe(503);
  });
  it('only reads until daily apply is switched on, then writes under the board version', async () => {
    const off = firestore({ aliases: { 'an test': AN } });
    expect(await run()).toMatchObject({ status: 'read', applied: 0, review: 1 });
    expect(off).toHaveLength(1);
    expect(off[0][0].updateMask.fieldPaths).not.toContain('aliases');
    const on = firestore({ aliases: { 'an test': AN }, auto: true });
    expect(await run()).toMatchObject({ status: 'applied', applied: 1 });
    const [day, meta] = on[0];
    expect(day.update.name).toContain(`plannerDays/${AN}_2026-12-30`);
    expect(meta).toMatchObject({ update: { fields: { rev: { integerValue: '8' } } }, currentDocument: { updateTime: 't7' } });
    vi.unstubAllGlobals();
  });
});

describe('studio holidays', () => {
  it('closes the day for everyone, and only for the person it names', async () => {
    const all = await sync(board(), event('h', 'Studio Off', '20270101'));
    expect(all.board.days).toHaveLength(2);
    for (const p of people) expect(dayLoad(all.board, p, '2027-01-01')).toMatchObject({ capacity: 0, status: 'off', holiday: true, pto: 0 });
    const one = await sync(board(), event('h', 'An Test Public Holiday', '20270101'));
    expect(one.board.days.map(d => d.memberId)).toEqual([AN]);
  });
});
