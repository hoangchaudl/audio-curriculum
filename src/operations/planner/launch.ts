// Launch Calendar -> deliverables. Reads with the signed-in person's own Google consent and
// only proposes changes; nothing is saved until they are picked. An event is matched by its id,
// never by name, and only calendar facts are written: owner, hours and notes stay.
import { Board, PlanError, Write, addDays, putTask, slug } from './model';
import { Item, closeDeliverable, listDeliverables, saveDeliverable, toDoc } from './deliverables';
import { CLIENT_ID, SheetError, googleToken } from './sheets';

export const CALENDAR_ID: string = import.meta.env.VITE_LAUNCH_CALENDAR_ID ?? '';
export const LAUNCH_DEMO = !CLIENT_ID;

export interface LaunchEvent { id: string; summary: string; date: string; time: string; link: string }
export interface Parsed { id: string; title: string; label: string; milestone: string; due: string; dueTime: string; link: string }

// "[C R1] Fog Land E65", "[F] Barbarian 4-5-6". No [stage] means it is not a delivery.
export const parseEvent = (e: LaunchEvent): Parsed | null => {
  const m = /^\s*\[([^\]]+)\]\s*(.+?)\s*$/.exec(e.summary);
  if (!m) return null;
  const tail = /^(.*?\S)\s+(E?\d+(?:\s*[-&,]\s*E?\d+)*)$/i.exec(m[2]);
  return {
    id: `cal.${e.id}`, title: (tail ? tail[1] : m[2]).slice(0, 200), label: (tail ? tail[2] : '').slice(0, 60),
    milestone: m[1].trim().slice(0, 40), due: e.date, dueTime: e.time, link: e.link.startsWith('https://') && e.link.length <= 500 ? e.link : '',
  };
};

export interface Change { id: string; kind: 'new' | 'changed' | 'removed' | 'duplicate'; next?: Parsed; old?: Item }
const same = (a: string, b: string) => slug(a) === slug(b);

export const planLaunch = (board: Board, events: LaunchEvent[], range: { from: string; to: string }) => {
  const all = listDeliverables(board);
  const parsed = events.map(parseEvent);
  const changes: Change[] = [];
  for (const next of parsed.filter((p): p is Parsed => !!p)) {
    const old = all.find(i => i.id === next.id);
    if (!old) {
      // Something entered by hand under the same name is left for a person to decide.
      const twin = all.find(i => !i.id.startsWith('cal.') && !i.cancelled && same(i.title, next.title) && same(i.label, next.label) && same(i.milestone, next.milestone));
      changes.push({ id: next.id, kind: twin ? 'duplicate' : 'new', next, old: twin });
    } else if (!old.cancelled && !old.delivered
      && (['title', 'label', 'milestone', 'due', 'dueTime'] as const).some(k => old[k] !== next[k])) {
      changes.push({ id: next.id, kind: 'changed', next, old });
    }
  }
  // An empty read proves nothing. Otherwise, a synced deadline inside the window with no event is gone.
  const seen = new Set(events.map(e => `cal.${e.id}`));
  if (events.length) for (const old of all) {
    if (old.id.startsWith('cal.') && !old.cancelled && !old.delivered && old.due >= range.from && old.due <= range.to && !seen.has(old.id)) {
      changes.push({ id: old.id, kind: 'removed', old });
    }
  }
  const order = (c: Change) => `${c.next?.due ?? c.old!.due} ${c.next?.title ?? c.old!.title}`;
  return { changes: changes.sort((a, b) => order(a).localeCompare(order(b))), skipped: events.filter((_, i) => !parsed[i]) };
};

export const applyLaunch = (board: Board, picked: Change[], today: string): Write[] => picked.flatMap(c => {
  const current = listDeliverables(board).find(i => i.id === c.id);
  if (c.kind === 'removed') return current ? closeDeliverable(board, current, { cancelled: true }, today) : [];
  const n = c.next!;
  const base = current ? toDoc(current) : {
    ownerId: '', priority: '' as const, delivered: '', cancelled: false, prerequisiteId: '', blocker: '', notes: '', link: n.link,
  };
  const writes = saveDeliverable(board, {
    ...base, id: n.id, titleId: (current && same(current.title, n.title) && current.titleId) || slug(n.title),
    title: n.title, label: n.label, milestone: n.milestone, due: n.due, dueTime: n.dueTime,
  });
  if (!writes.length) throw new PlanError('Nothing to save.');
  // Tasks under a renamed event follow the new name.
  const renamed = (current?.tasks ?? []).filter(t => t.title !== n.title || t.label !== n.label);
  for (const t of renamed) {
    const at = writes.findIndex(w => w.col === 'plannerTasks' && w.id === t.id);
    const write = putTask({ ...(at < 0 ? t : writes[at].data as typeof t), title: n.title, label: n.label });
    if (at < 0) writes.push(write); else writes[at] = write;
  }
  return writes;
});

export const launchRange = (today: string) => ({ from: addDays(today, -7), to: addDays(today, 90) });

export const readLaunch = async (range: { from: string; to: string }): Promise<LaunchEvent[]> => {
  if (!CALENDAR_ID) throw new SheetError('The Launch Calendar is not set up yet (VITE_LAUNCH_CALENDAR_ID).');
  // The token is used for this read only: never stored.
  const { token } = await googleToken('https://www.googleapis.com/auth/calendar.readonly');
  const out: LaunchEvent[] = [];
  let pageToken = '';
  do {
    const query = new URLSearchParams({
      singleEvents: 'true', maxResults: '2500', timeZone: 'Asia/Ho_Chi_Minh',
      timeMin: `${range.from}T00:00:00+07:00`, timeMax: `${addDays(range.to, 1)}T00:00:00+07:00`,
      fields: 'nextPageToken,items(id,summary,start,htmlLink,status)', ...(pageToken ? { pageToken } : {}),
    });
    let res: Response;
    try { res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CALENDAR_ID)}/events?${query}`, { headers: { Authorization: `Bearer ${token}` } }); }
    catch { throw new SheetError('Could not reach Google. Check the connection and try again.'); }
    if (res.status === 403 || res.status === 404) throw new SheetError('This Google account cannot read the Launch Calendar, or the Calendar API is not enabled.');
    if (!res.ok) throw new SheetError('The Launch Calendar could not be read. Try again.');
    const json = await res.json();
    for (const e of json.items ?? []) {
      const at: string = e.start?.date ?? e.start?.dateTime ?? '';
      if (e.status !== 'cancelled' && at) out.push({ id: e.id, summary: e.summary ?? '', date: at.slice(0, 10), time: e.start.dateTime ? at.slice(11, 16) : '', link: e.htmlLink ?? '' });
    }
    pageToken = json.nextPageToken ?? '';
  } while (pageToken);
  return out;
};

// Invented events, shown only while no OAuth client is configured. Matches the preview seed.
export const demoLaunch = (today: string): LaunchEvent[] => [
  ['[C R1] Fog Harbor E69', 2], ['[F] Silver Tails E56', 3], ['[int C R1] Moon Ferry 1-2-3', 3], ['[C R1] Copper Nanny E14', 8], ['Team lunch', 4],
].map(([summary, days], i) => ({ id: `demo${i}`, summary: String(summary), date: addDays(today, Number(days)), time: '', link: '' }));
