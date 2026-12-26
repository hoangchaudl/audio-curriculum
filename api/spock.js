// Vercel function: reads the private Spock team feed for Audio Hub leadership and
// admins. Read-only, stores nothing. The feed URL never leaves the server.
import { feedWindow, parseCalendar } from './_spock.js';

const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/gen-lang-client-0559782052/databases/ai-studio-c456c147-46b9-4e54-85ab-b4d0cb0f170c/documents';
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

// shortcut: temporary, for the production 403; remove once its cause is known.
// Logs what the rules look at (verified email, roles), never the token, email or uid.
const explainRefusal = async (firestore, authorization) => {
  try {
    const claims = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString('utf8'));
    const read = async path => {
      const res = await fetch(`${firestore}/${path}`, { headers: { Authorization: authorization } });
      const fields = res.ok ? (await res.json()).fields : undefined;
      return { status: res.status, role: fields?.role?.stringValue, active: fields?.active?.booleanValue };
    };
    console.log('spock access detail', JSON.stringify({
      project: claims.aud, verified: claims.email_verified, provider: claims.firebase?.sign_in_provider,
      profile: await read(`users/${encodeURIComponent(claims.user_id)}`),
      ops: await read(`operationsMembers/${encodeURIComponent(String(claims.email).toLowerCase())}`),
    }));
  } catch {
    console.log('spock access detail unavailable');
  }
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
    // Firestore verifies the token and applies firestore.rules: only leadership
    // and admins may list planner tasks. Anything but 200 is refused.
    const check = await fetch(`${firestore}/plannerTasks?pageSize=1&mask.fieldPaths=id`, { headers: { Authorization: authorization } });
    if (!check.ok) {
      // Only Firestore's code and reason are logged, never the token.
      const reason = (await check.json().catch(() => null))?.error?.message;
      console.log('spock access check', check.status, reason ?? '');
      if (check.status === 401) return send(401, { error: 'unauthorized' });
      if (check.status === 403) {
        await explainRefusal(firestore, authorization);
        return send(403, { error: 'forbidden' });
      }
      return send(502, { error: 'auth_unavailable' });
    }
  } catch {
    return send(502, { error: 'auth_unavailable' });
  }

  const out = await readFeed({ feedUrl, fetchFeed, now });
  return send(out.error ? (out.error === 'not_configured' || out.error === 'bad_configuration' ? 503 : 502) : 200, out);
};

export default createHandler({ feedUrl: process.env.SPOCK_TEAM_ICAL_URL });
