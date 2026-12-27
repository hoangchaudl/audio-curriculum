// Daily attendance sync (vercel.json: 00:00 UTC, the 7 AM hour in Vietnam).
// Vercel calls it with Authorization: Bearer CRON_SECRET. It talks to Firestore
// with a service account, which bypasses firestore.rules, so it writes only:
// plannerDays.spock, the board version, one audit entry and its own status.
import { createSign } from 'node:crypto';
import { applyChanges, planSync } from './_sync.js';
import { readFeed } from './spock.js';

export const DATABASE = 'projects/gen-lang-client-0559782052/databases/ai-studio-c456c147-46b9-4e54-85ab-b4d0cb0f170c';

export const serviceToken = async (json, fetchImpl = fetch) => {
  const account = JSON.parse(json);
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: account.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 600,
  })}`;
  const signature = createSign('RSA-SHA256').update(body).sign(account.private_key, 'base64url');
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${signature}` }),
  });
  if (!res.ok) throw new Error('credentials');
  return (await res.json()).access_token;
};

// Firestore REST value format.
const encode = (v) => v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v }
  : Number.isInteger(v) ? { integerValue: String(v) } : typeof v === 'number' ? { doubleValue: v }
  : typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(encode) } }
  : v instanceof Date ? { timestampValue: v.toISOString() } : { mapValue: { fields: fields(v) } };
export const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, encode(v)]));
const decode = (v) => 'mapValue' in v ? plain(v.mapValue.fields) : 'arrayValue' in v ? (v.arrayValue.values ?? []).map(decode)
  : 'integerValue' in v ? Number(v.integerValue) : 'nullValue' in v ? null : Object.values(v)[0];
const plain = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, decode(v)]));

export const store = (base, token) => {
  const root = base.slice(base.indexOf('projects/'));
  const call = async (url, init = {}) => {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
    if (res.status === 404 && !init.method) return null;
    if (!res.ok) throw Object.assign(new Error('firestore'), { status: res.status });
    return res.json();
  };
  return {
    name: (path) => `${root}/${path}`,
    get: (path) => call(`${base}/${path}`),
    list: async (collection) => {
      const out = [];
      let page = '';
      do {
        const body = await call(`${base}/${collection}?pageSize=300${page && `&pageToken=${page}`}`);
        out.push(...(body?.documents ?? []).map((d) => ({ ...plain(d.fields), id: d.name.split('/').pop() })));
        page = body?.nextPageToken ?? '';
      } while (page);
      return out;
    },
    commit: (writes) => call(`${base}:commit`, { method: 'POST', body: JSON.stringify({ writes }) }),
  };
};

export const runSync = async ({ feedUrl, token, firestore, fetchFeed, now = () => new Date() }) => {
  const db = store(firestore, token);
  const configDoc = await db.get('plannerMeta/spock');
  const config = plain(configDoc?.fields);
  if (config.disabled) return { status: 'disabled' };
  const status = (patch) => db.commit([{
    update: { name: db.name('plannerMeta/spock'), fields: fields(patch) },
    updateMask: { fieldPaths: Object.keys(patch) },
  }]);
  const feed = await readFeed({ feedUrl, fetchFeed, now });
  if (feed.error) {
    await status({ error: feed.error });
    return { status: 'failed', error: feed.error };
  }
  const since = new Date(now().getTime() - 35 * 86400000).toISOString().slice(0, 10);
  for (let attempt = 0; attempt < 3; attempt++) {
    // Read the board version first: if anyone writes afterwards, the commit is refused.
    const meta = await db.get('plannerMeta/board');
    const rev = meta ? Number(meta.fields.rev.integerValue) : 0;
    const [days, members] = await Promise.all([db.list('plannerDays'), db.list('operationsMembers')]);
    const board = { tasks: [], bookings: [], days, people: members.filter((m) => m.active) };
    const plan = planSync(board, feed.events, config, since);
    const changes = config.auto ? plan.changes.filter((c) => c.selected).slice(0, 450) : [];
    const review = plan.changes.length - changes.length;
    const done = { readAt: feed.readAt, error: '', review, stats: plan.stats };
    if (!changes.length) {
      await status(done);
      return { status: 'read', applied: 0, review };
    }
    const writes = applyChanges(board, changes).map((w) => (w.data
      ? { update: { name: db.name(`${w.col}/${w.id}`), fields: fields(w.data) } }
      : { delete: db.name(`${w.col}/${w.id}`) }));
    writes.push(
      {
        update: { name: db.name('plannerMeta/board'), fields: fields({ rev: rev + 1 }) },
        currentDocument: meta ? { updateTime: meta.updateTime } : { exists: false },
      },
      {
        update: {
          name: db.name(`plannerAudit/spock-${now().getTime()}`),
          fields: fields({ by: 'spock-daily-sync', email: '', at: now(), action: 'Spock daily sync', reason: '', docs: writes.slice(0, 100).map((w) => w.delete ?? w.update.name) }),
        },
      },
    );
    try {
      await db.commit(writes);
    } catch (e) {
      if (e.status === 409 || e.status === 400) continue; // the board moved
      throw e;
    }
    await status({ ...done, appliedAt: now().toISOString(), appliedBy: 'daily sync' });
    return { status: 'applied', applied: changes.length, review };
  }
  await status({ error: 'board_busy' });
  return { status: 'failed', error: 'board_busy' };
};

export const createCron = ({ secret, account, feedUrl, firestore = `https://firestore.googleapis.com/v1/${DATABASE}/documents`, getToken = serviceToken, fetchFeed }) => async (req, res) => {
  const send = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  // Without a configured secret nobody may run it.
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return send(401, { error: 'unauthorized' });
  if (!account) return send(503, { error: 'no_service_account' });
  try {
    const result = await runSync({ feedUrl, token: await getToken(account), firestore, fetchFeed });
    console.log('spock sync', result.status, result.applied ?? '', result.error ?? '');
    return send(result.status === 'failed' ? 502 : 200, result);
  } catch {
    console.log('spock sync failed');
    return send(500, { error: 'sync_failed' });
  }
};

export default createCron({ secret: process.env.CRON_SECRET, account: process.env.FIREBASE_SERVICE_ACCOUNT, feedUrl: process.env.SPOCK_TEAM_ICAL_URL });
