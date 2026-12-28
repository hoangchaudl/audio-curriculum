// Vercel function: reads the Production Tracker's report API for Audio Hub leadership
// and admins. Read-only, stores nothing. The key never leaves the server.
import { FILES, toRows } from './_tracker.js';
import { FIRESTORE, checkLeader } from './spock.js';

const REPORT = 'https://tracker-dashboard-opal.vercel.app/api/report';
// shortcut: the Tracker allows 60 reads an hour and one load is 5, so each warm server
// instance keeps its answer for 10 minutes. Store it in Firestore if 429s show up.
const KEEP_MS = 10 * 60 * 1000;

export const createHandler = ({ key, firestore = FIRESTORE, fetchReport = fetch, now = () => new Date() }) => {
  let cache;
  const load = async () => {
    const token = (key ?? '').trim();
    if (!token) return { error: 'not_configured' };
    if (cache && now() - cache.at < KEEP_MS) return cache.body;
    try {
      const files = Object.fromEntries(await Promise.all(FILES.map(async (file) => {
        const res = await fetchReport(`${REPORT}?file=${file}`, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(res.status === 429 ? 'rate_limited' : 'report_failed');
        const { rows } = await res.json();
        if (!Array.isArray(rows)) throw new Error('report_failed');
        return [file, rows];
      })));
      cache = { at: now(), body: { readAt: now().toISOString(), ...toRows(files, now()) } };
      return cache.body;
    } catch (e) {
      return { error: e?.message === 'rate_limited' ? 'rate_limited' : 'report_failed' };
    }
  };

  return async (req, res) => {
    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST') return send(405, { error: 'method' });
    const authorization = req.headers.authorization ?? '';
    if (!/^Bearer \S+$/.test(authorization)) return send(401, { error: 'unauthorized' });
    try {
      const status = await checkLeader(firestore, authorization);
      if (status !== 200) return send(status, { error: { 401: 'unauthorized', 403: 'forbidden' }[status] ?? 'auth_unavailable' });
    } catch {
      return send(502, { error: 'auth_unavailable' });
    }
    const out = await load();
    return send(out.error ? (out.error === 'not_configured' ? 503 : out.error === 'rate_limited' ? 429 : 502) : 200, out);
  };
};

export default createHandler({ key: process.env.TRACKER_API_KEY });
