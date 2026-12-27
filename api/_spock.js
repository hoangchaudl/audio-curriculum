// Spock team calendar -> minimal attendance events. Used by api/spock.js on the
// server and by the local .ics preview in the browser. DESCRIPTION, URL and every
// other field are never read, kept or logged.
import ICAL from 'ical.js';

// Order matters: "non paid leave" contains "paid leave".
const TYPES = [
  ['non paid leave', /non[\s-]*paid leave/i],
  ['paid leave', /paid leave/i],
  ['work from home', /work(?:ing)? from home/i],
  ['out of office (overtime)', /out of office\s*\(\s*overtime\s*\)/i],
  ['out of office', /out of office/i],
  // Company-wide closures. Last, so a personal leave type that mentions a holiday keeps its own.
  ['studio holiday', /studio (?:is )?(?:off|closed)|company (?:off|closed)|(?:public|company|national|bank)?\s*holiday|nghỉ lễ/i],
];
const HALF = /(?<![\p{L}\p{N}])(AM|PM)(?![\p{L}\p{N}])/giu;
const tidy = (s) => s.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—:|,;]+|[\s\-–—:|,;]+$/g, '');

export const parseSummary = (summary) => {
  const text = String(summary ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const halves = new Set((text.match(HALF) ?? []).map((h) => h.toLowerCase()));
  const half = halves.size === 1 ? [...halves][0] : '';
  // Spock ends titles with "- All day" or "- AM only"; neither is part of the name.
  const rest = text.replace(/\ball[\s-]?day\b/i, ' ').replace(/\b(AM|PM)\s+only\b/i, '$1').replace(HALF, ' ');
  const hit = TYPES.find(([, re]) => re.test(rest));
  // Unfamiliar type: the name can't be told apart from it, so keep the text for review.
  if (!hit) return { name: '', type: '', label: tidy(rest).slice(0, 80), half };
  return { name: tidy(rest.replace(hit[1], ' ')).replace(/\s+(is on|on|is)$/i, '').slice(0, 80), type: hit[0], label: hit[0], half };
};

const vietnam = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
const pad = (n) => String(n).padStart(2, '0');
const ymd = (t) => `${t.year}-${pad(t.month)}-${pad(t.day)}`;
const nextDay = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const local = (t) => (t.zone === ICAL.Timezone.localTimezone ? `${ymd(t)} ${pad(t.hour)}:${pad(t.minute)}` : vietnam.format(t.toJSDate()));

// [date, half] pairs. A date without DTEND is exactly that one day; DTEND is exclusive.
const spans = (start, end, half) => {
  const out = [];
  if (start.isDate) {
    const last = end ? ymd(end) : '';
    for (let d = ymd(start); out.length === 0 || (d < last && out.length < 370); d = nextDay(d)) out.push([d, half || 'full']);
    return out;
  }
  const [from, begins] = local(start).split(' ');
  const [to, ends] = local(end ?? start).split(' ');
  // shortcut: assumes a 9-to-6 day with a noon break; anything else is left for a person to judge.
  const guess = from !== to ? 'unclear' : begins >= '12:00' && ends > begins ? 'pm' : ends <= '13:00' && ends > begins ? 'am' : begins <= '09:30' && ends >= '17:00' ? 'full' : 'unclear';
  for (let d = from; d <= to && out.length < 370; d = nextDay(d)) out.push([d, half || guess]);
  return out;
};

const opaque = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
  .slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');

export const parseCalendar = async (ics, { from, to }) => {
  const root = new ICAL.Component(ICAL.parse(ics));
  if (root.name !== 'vcalendar') throw new Error('Not a calendar');
  for (const zone of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(zone);
  const groups = new Map();
  for (const v of root.getAllSubcomponents('vevent')) {
    const uid = v.getFirstPropertyValue('uid');
    if (uid && v.getFirstPropertyValue('dtstart')) groups.set(uid, [...(groups.get(uid) ?? []), v]);
  }
  const found = new Map();
  const add = async (keyText, item, start, end) => {
    const { name, type, label, half } = parseSummary(item.summary);
    const cancelled = String(item.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED';
    const key = await opaque(keyText);
    for (const [date, span] of spans(start, end, half)) {
      if (date >= from && date <= to) found.set(`${key} ${date}`, { key, name, type, label, half: span, date, ...(cancelled ? { cancelled: true } : {}) });
    }
  };
  // ical.js invents an end for a bare start; only trust one the feed wrote.
  const endOf = (item, end) => (item.component.hasProperty('dtend') || item.component.hasProperty('duration') ? end : null);
  for (const [uid, list] of groups) {
    const master = list.find((v) => !v.hasProperty('recurrence-id'));
    const changed = list.filter((v) => v.hasProperty('recurrence-id'));
    const event = master && new ICAL.Event(master, { exceptions: changed, strictExceptions: true });
    if (event?.isRecurring()) {
      const walk = event.iterator();
      for (let next = walk.next(), i = 0; next && ymd(next) <= to && i < 2000; next = walk.next(), i++) {
        const o = event.getOccurrenceDetails(next);
        await add(`${uid}|${o.recurrenceId}`, o.item, o.startDate, endOf(o.item, o.endDate));
      }
    } else {
      for (const v of list) {
        const e = new ICAL.Event(v);
        const recurrence = v.getFirstPropertyValue('recurrence-id');
        await add(recurrence ? `${uid}|${recurrence}` : uid, e, e.startDate, endOf(e, e.endDate));
      }
    }
  }
  return [...found.values()].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
};

export const feedWindow = (now = new Date()) => {
  const at = (days) => new Date(now.getTime() + days * 86400000).toISOString().slice(0, 10);
  return { from: at(-62), to: at(370) };
};
