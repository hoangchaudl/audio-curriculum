// Spock events -> a preview of calendar changes per person and day. Shared by the
// app and the daily job, so both decide the same way. Pure; nothing here fetches
// or saves. Only days.spock is ever written, so hand-entered availability,
// meetings and bookings are left as they are.
export const DEFAULT_TYPES = { 'paid leave': 'pto', 'work from home': 'wfh', 'studio holiday': 'holiday' };
export const nameKey = (name) => name.normalize('NFC').toLowerCase().trim();
const dayId = (memberId, date) => `${memberId}_${date}`;

const parts = (d) => d && [d.ptoAm, d.ptoPm, d.wfhAm, d.wfhPm, !!d.offAm, !!d.offPm, d.keys];
const same = (a, b) => JSON.stringify(parts(a)) === JSON.stringify(parts(b));
const overlaps = (d) => (d.ptoAm && d.wfhAm) || (d.ptoPm && d.wfhPm);

export const planSync = (board, events, config, since = '') => {
  const types = { ...DEFAULT_TYPES, ...config.types };
  const unresolved = [];
  const wanted = new Map();
  const cancelled = new Set();
  for (const e of events) {
    if (e.cancelled) { cancelled.add(e.key); continue; }
    const type = types[e.label];
    const flag = (reason) => unresolved.push({ reason, name: e.name, label: e.label, date: e.date });
    if (type === 'ignore') continue;
    if (type !== 'pto' && type !== 'wfh' && type !== 'holiday') { flag('type'); continue; }
    const alias = config.aliases?.[nameKey(e.name)];
    if (alias === 'ignore') continue;
    const known = !!alias && board.people.some(p => p.id === alias);
    if (!known && type !== 'holiday') { flag('name'); continue; }
    if (e.half === 'unclear') { flag('half'); continue; }
    // A holiday naming nobody on the roster closes the studio: everyone gets it.
    const field = type === 'holiday' ? 'off' : type;
    for (const memberId of known ? [alias] : board.people.map(p => p.id)) {
      const id = dayId(memberId, e.date);
      const entry = wanted.get(id) ?? { memberId, date: e.date, day: { ptoAm: false, ptoPm: false, wfhAm: false, wfhPm: false, keys: [] } };
      // Two entries for one half count once.
      if (e.half !== 'pm') entry.day[`${field}Am`] = true;
      if (e.half !== 'am') entry.day[`${field}Pm`] = true;
      if (!entry.day.keys.includes(e.key)) entry.day.keys = [...entry.day.keys, e.key].sort();
      wanted.set(id, entry);
    }
  }

  const changes = [];
  // An empty read proves nothing, so it changes nothing.
  if (events.length) {
    const dates = events.map(e => e.date).sort(), from = dates[0], to = dates[dates.length - 1];
    const existing = new Map(board.days.map(d => [d.id, d]));
    const ids = new Set([...wanted.keys(), ...board.days.filter(d => d.spock && d.date >= from && d.date <= to).map(d => d.id)]);
    for (const id of ids) {
      const day = existing.get(id), next = wanted.get(id);
      const before = day?.spock ?? null, after = next?.day ?? null;
      const memberId = next?.memberId ?? day.memberId, date = next?.date ?? day.date;
      if (date < since || same(before, after)) continue;
      // A dropped entry is only removed on proof: cancelled, or the same entry now on another day.
      const gone = (before?.keys ?? []).filter(k => !after?.keys.includes(k));
      const proven = gone.every(k => cancelled.has(k) || [...wanted.values()].some(w => w.date !== date && w.day.keys.includes(k)));
      const kind = !proven ? 'missing' : after && overlaps(after) ? 'conflict' : !before ? 'add' : after ? 'update' : 'remove';
      changes.push({ id, memberId, date, before, after, kind, selected: kind !== 'missing' && kind !== 'conflict' });
    }
    changes.sort((a, b) => a.date.localeCompare(b.date) || a.memberId.localeCompare(b.memberId));
  }

  const records = [...wanted.values()];
  const count = (test) => new Set(records.filter(r => test(r.day)).map(r => r.memberId)).size;
  const dates = events.map(e => e.date).sort();
  const stats = {
    events: new Set(events.map(e => e.key)).size,
    identities: new Set(events.filter(e => e.name).map(e => nameKey(e.name))).size,
    confirmed: new Set(records.map(r => r.memberId)).size,
    withPto: count(d => d.ptoAm || d.ptoPm), withWfh: count(d => d.wfhAm || d.wfhPm),
    unresolved: unresolved.length, records: records.length,
    committed: records.filter(r => same(board.days.find(d => d.id === dayId(r.memberId, r.date))?.spock ?? null, r.day)).length,
    from: dates[0] ?? '', to: dates[dates.length - 1] ?? '',
  };
  // Days (half = 0.5) per month, to reconcile against the Spock web summary.
  const months = {};
  for (const { date, day } of records) {
    const m = (months[date.slice(0, 7)] ??= { pto: 0, wfh: 0 });
    m.pto += (Number(day.ptoAm) + Number(day.ptoPm)) / 2;
    m.wfh += (Number(day.wfhAm) + Number(day.wfhPm)) / 2;
  }
  return { changes, unresolved, stats, months };
};

const blank = (d) => d.confirmed === false && d.capacityMinutes === null && !d.ptoMinutes && !d.meetingMinutes && !d.wfh && !d.office && !d.spockOff;

export const applyChanges = (board, changes) => changes.flatMap((c) => {
  const day = board.days.find(d => d.id === c.id)
    ?? { id: c.id, memberId: c.memberId, date: c.date, capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 0, wfh: false, confirmed: false };
  if (c.after) return [{ col: 'plannerDays', id: c.id, data: { ...day, spock: c.after } }];
  if (!day.spock) return [];
  const { spock: _, ...rest } = day;
  return [{ col: 'plannerDays', id: c.id, data: blank(rest) ? null : rest }];
});
