// Vercel function: reads the private Spock team feed for Audio Hub leadership and
// admins. Read-only, stores nothing. The feed URL never leaves the server.
import { feedWindow, parseCalendar } from './_spock.js';

export const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/gen-lang-client-0559782052/databases/ai-studio-c456c147-46b9-4e54-85ab-b4d0cb0f170c/documents';
const LIMIT = 5 * 1024 * 1024;

const readCapped = async (response) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > LIMIT) throw new Error('too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
};

// Returns { readAt, events } or { error }. The URL is never part of either.
export const readFeed = async ({ feedUrl, fetchFeed = fetch, now = () => new Date() }) => {
  const url = (feedUrl ?? '').trim().replace(/^webcal:\/\//i, 'https://');
  if (!url) return { error: 'not_configured' };
  if (!url.startsWith('https://')) return { error: 'bad_configuration' };
  let text;
  try {
    const response = await fetchFeed(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!response.ok) return { error: 'feed_failed', status: response.status };
    text = await readCapped(response);
  } catch (e) {
    // The cause can contain the URL, so it is neither logged nor returned.
    return { error: e?.message === 'too_large' ? 'too_large' : 'feed_failed' };
  }
  try {
    return { readAt: now().toISOString(), events: await parseCalendar(text, feedWindow(now())) };
  } catch {
    return { error: 'invalid_calendar' };
  }
};

// Same people as isOpsLeader() in firestore.rules, read with the caller's own
// token: nothing is granted unless Firestore accepted it and returned the role.
// Returns the HTTP status to answer with (200 = allowed).
export const checkLeader = async (firestore, authorization) => {
  let claims;
  try {
    claims = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return 401;
  }
  const read = async path => {
    const res = await fetch(`${firestore}/${path}`, { headers: { Authorization: authorization } });
    const fields = res.ok ? (await res.json()).fields : undefined;
    return { status: res.status, role: fields?.role?.stringValue, active: fields?.active?.booleanValue };
  };
  const profile = await read(`users/${encodeURIComponent(claims.user_id)}`);
  if (profile.role === 'admin') return 200;
  const ops = claims.email_verified === true ? await read(`operationsMembers/${encodeURIComponent(String(claims.email).toLowerCase())}`) : undefined;
  if (ops?.active === true && ['leadership', 'admin'].includes(ops.role)) return 200;
  const statuses = [profile.status, ops?.status];
  if (statuses.includes(401)) return 401;
  if (statuses.some(code => code !== undefined && ![200, 403, 404].includes(code))) {
    console.log('spock access check', ...statuses);
    return 502;
  }
  return 403;
};

export const createHandler = ({ feedUrl, firestore = FIRESTORE, fetchFeed = fetch, now = () => new Date() }) => async (req, res) => {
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

  const out = await readFeed({ feedUrl, fetchFeed, now });
  return send(out.error ? (out.error === 'not_configured' || out.error === 'bad_configuration' ? 503 : 502) : 200, out);
};

export default createHandler({ feedUrl: process.env.SPOCK_TEAM_ICAL_URL });
