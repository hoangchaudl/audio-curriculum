import { expect, it } from 'vitest';
import { episodes, toRows } from '../../../api/_tracker.js';
import { createHandler } from '../../../api/tracker.js';

const now = new Date('2027-01-06T03:00:00Z'); // 10:00 in Vietnam
const stage = (name: string, extra = {}) => ({ episode_id: 'e1', title: 'Red & Blue', format: 'Short Animation Trailer', episode: 2,
  stage: name, person: null, status: 'not started', first_started_at: null, finished_at: null, marked_done_at: null, last_press_at: null, ...extra });
const finished = { status: 'done', finished_at: '2027-01-04T02:00:00Z', last_press_at: '2027-01-04T02:00:00Z' };
const booking = (d: string) => ({ row_id: d, role: 'sound', tentative: false, stage: 'Audio Creative', person: 'An',
  title: 'Red and Blue', format: 'Short Animation Trailer', episode: '1-3', day: d });
const files = (stages: any[], days: string[], extra = {}) => ({ stages, bookings: days.map(booking), deadlines: [], blockers: [], time_log: [], ...extra });
const picture = [stage('Layout', finished), stage('Animate', finished), stage('Audio Creative')];
const status = (days: string[], stages = picture, extra = {}) => toRows(files(stages, days, extra), now).rows[0]?.info.status;

it('reads episode lists', () => {
  expect(episodes('4,5,6')).toEqual([4, 5, 6]);
  expect(episodes('4-6')).toEqual([4, 5, 6]);
  expect(episodes('Trailer 9')).toEqual([9]);
  expect([episodes('Ver 2'), episodes(null), episodes('Credit')]).toEqual([[], [], []]);
});

it('asks only after a booked day is over with picture ready', () => {
  expect(status(['2027-01-05'])).toBe('Ask Audio Creative');
  expect(status(['2027-01-06'])).toBe('Booked Today');
  expect(status(['2027-01-07'])).toBe('Shift Not Started');
  expect(status(['2027-01-03', '2027-01-07'])).toBe('Shift Not Started'); // booked before picture was ready
  expect(status(['2027-01-05'], [stage('Layout', finished), stage('Animate'), stage('Audio Creative', { person: 'An' })])).toBe('Waiting for Picture');
  expect(status(['2027-01-05'], picture, { blockers: [{ episode_id: 'e1', stage: 'Layout', waiting_on: 'B', next_status_at: null }] })).toBe('Blocked');
});

it('joins titles, deadlines and logged minutes; drops uploaded work; reports strays', () => {
  const out = toRows(files(picture, ['2027-01-07'], {
    deadlines: [{ title: 'Red and Blue', episode: '2', what: 'Final', source: 'trailer', due: '2027-01-08' }],
    time_log: [{ episode_id: 'e1', stage: 'Audio Creative', minutes_run: 90 }],
  }), now);
  expect(out.rows[0]).toMatchObject({ name: 'Red & Blue · T2', pic: 'An', due: '2027-01-08', logged: 1.5 });
  expect(out.unmatched).toEqual([]);
  const gone = toRows(files([...picture, stage('Upload', finished)], ['2027-01-07']), now);
  expect(gone.rows).toEqual([]);
  expect(toRows(files([], ['2027-01-07']), now).unmatched).toHaveLength(1);
});

it('refuses callers without a token and never reads the Tracker for them', async () => {
  let reads = 0;
  const handler = createHandler({ key: 'k', fetchReport: (async () => { reads++; return new Response('{}'); }) as any });
  const res = { statusCode: 0, setHeader() {}, end() {} };
  await handler({ method: 'POST', headers: {} } as any, res as any);
  expect([res.statusCode, reads]).toEqual([401, 0]);
});
