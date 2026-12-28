// Daily Launch Calendar sync. An Apps Script (docs/schedule-v3/launch-push.gs) reads the
// calendar as a person who can see it and posts the events here, so the calendar is never
// shared with a service account. Saves only new and changed events, the ones the Sync button
// ticks by itself. Removed events and possible duplicates wait for a person. The service
// account bypasses firestore.rules, so it writes only: deliverables, their tasks, the deadline
// copied onto those tasks' bookings, the board version and one audit entry.
import { DATABASE, fields, serviceToken, store } from './spock-cron.js';
import { LaunchEvent, applyLaunch, launchRange, planLaunch, toLaunchEvents } from '../src/operations/planner/launchPlan.js';
import { stampBookings, todayInVietnam } from '../src/operations/planner/model.js';
import type { Board, Write } from '../src/operations/planner/model.js';

interface Options { token: string; events: LaunchEvent[]; firestore: string; now?: () => Date }

export const runLaunchSync = async ({ token, events, firestore, now = () => new Date() }: Options) => {
  const db = store(firestore, token);
  const today = todayInVietnam(now());
  const range = launchRange(today);
  for (let attempt = 0; attempt < 3; attempt++) {
    // Read the board version first: if anyone writes afterwards, the commit is refused.
    const meta = await db.get('plannerMeta/board');
    const rev = meta ? Number(meta.fields.rev.integerValue) : 0;
    const [tasks, deliverables, bookings] = await Promise.all([db.list('plannerTasks'), db.list('plannerDeliverables'), db.list('plannerBookings')]);
    const board: Board = { tasks, deliverables, bookings, days: [], people: [] };
    const pending = planLaunch(board, events, range).changes.filter(c => c.kind === 'new' || c.kind === 'changed');
    const writes: Write[] = [];
    let applied = 0, skipped = 0;
    for (const change of pending) {
      // shortcut: one commit holds 500 writes; whatever is left over goes in the next run.
      if (writes.length >= 400) break;
      try { writes.push(...applyLaunch(board, [change], today)); applied++; }
      catch { skipped++; } // one bad event must not stop the rest
    }
    if (!writes.length) return { status: 'read', applied: 0, skipped };
    // The JSON round trip drops undefined values, which Firestore cannot store.
    const commit: object[] = stampBookings(board, writes).map(w => ({
      update: { name: db.name(`${w.col}/${w.id}`), fields: fields(JSON.parse(JSON.stringify(w.data))) },
    }));
    commit.push(
      {
        update: { name: db.name('plannerMeta/board'), fields: fields({ rev: rev + 1 }) },
        currentDocument: meta ? { updateTime: meta.updateTime } : { exists: false },
      },
      {
        update: {
          name: db.name(`plannerAudit/launch-${now().getTime()}`),
          fields: fields({ by: 'launch-daily-sync', email: '', at: now(), action: 'Launch Calendar daily sync', reason: '', docs: writes.slice(0, 100).map(w => db.name(`${w.col}/${w.id}`)) }),
        },
      },
    );
    try {
      await db.commit(commit);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 409 || status === 400) continue; // the board moved
      throw e;
    }
    return { status: 'applied', applied, skipped };
  }
  return { status: 'failed', error: 'board_busy' };
};

// What arrives is untrusted: ids become document names, so anything odd is dropped.
export const readPush = (body: any): LaunchEvent[] | null => {
  if (!Array.isArray(body?.items) || body.items.length > 5000) return null;
  return toLaunchEvents(body.items.filter((e: any) => e && typeof e.id === 'string' && /^[\w-]{1,200}$/.test(e.id)))
    .filter(e => typeof e.summary === 'string' && typeof e.link === 'string'
      && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && /^(\d{2}:\d{2})?$/.test(e.time));
};

export default async function handler(req: any, res: any) {
  const send = (status: number, body: object) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  const { LAUNCH_PUSH_SECRET: secret, FIREBASE_SERVICE_ACCOUNT: account } = process.env;
  if (req.method !== 'POST') return send(405, { error: 'post_only' });
  // Without a configured secret nobody may run it.
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return send(401, { error: 'unauthorized' });
  if (!account) return send(503, { error: 'no_service_account' });
  const events = readPush(req.body);
  if (!events) return send(400, { error: 'bad_request' });
  try {
    const result = await runLaunchSync({ token: await serviceToken(account), events, firestore: `https://firestore.googleapis.com/v1/${DATABASE}/documents` });
    console.log('launch sync', result.status, result.applied ?? '', result.skipped ?? '');
    return send(result.status === 'failed' ? 502 : 200, result);
  } catch (e) {
    console.log('launch sync failed', (e as Error).message, (e as { status?: number }).status ?? '');
    return send(500, { error: 'sync_failed' });
  }
}
