// Turns the Production Tracker's report files into Readiness Lab rows.
// Pure: no network, no secrets. Days are Vietnam calendar days.

export const FILES = ['stages', 'bookings', 'deadlines', 'blockers', 'time_log'];

// "Romeo & Romeo" (deadlines) and "Romeo and Romeo" (stages) are one title.
const titleKey = (title) => String(title ?? '').normalize('NFC').toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();

// "4,5,6", "4-5", "7", "Trailer 9". Anything else ("Ver 2", "Credit") matches nothing.
export const episodes = (text) => {
  const s = String(text ?? '').trim().replace(/^trailer\s+/i, '');
  if (!/^\d+([\s,-]+\d+)*$/.test(s)) return [];
  return s.split(',').flatMap((part) => {
    const n = part.trim().split(/[\s-]+/).map(Number);
    const from = Math.min(...n), to = Math.max(...n);
    return Array.from({ length: Math.min(to - from + 1, 200) }, (_, i) => from + i);
  });
};

const day = (iso) => new Date(Date.parse(iso) + 7 * 3600e3).toISOString().slice(0, 10);
const shift = (date, n) => new Date(Date.parse(date) + n * 86400e3).toISOString().slice(0, 10);
const done = (s) => s?.status === 'done' || s?.status === 'marked done';
const begun = (s) => !!s && (s.status !== 'not started' || !!s.first_started_at);
const step = (s) => (done(s) ? 'Done' : begun(s) ? 'WIP' : 'Not Started');
const latest = (list) => list.filter(Boolean).sort().at(-1) ?? null;

export const toRows = ({ stages, bookings, deadlines, blockers, time_log }, now = new Date()) => {
  const today = day(now.toISOString());
  const byEpisode = Map.groupBy(stages, (s) => s.episode_id);
  const sound = bookings.filter((b) => b.role === 'sound' && !b.tentative);
  const matched = new Set();
  const rows = [];
  for (const [id, list] of byEpisode) {
    const { title, format, episode } = list[0];
    const trailer = /trailer/i.test(format);
    const of = (name) => list.find((s) => s.stage === name);
    const same = (x) => titleKey(x.title) === titleKey(title) && episodes(x.episode).includes(episode);
    const mine = sound.filter((b) => b.format === format && same(b));
    for (const b of mine) matched.add(b.row_id);
    const [layout, animate, audio, approval, mixing] = ['Layout', 'Animate', 'Audio Creative', 'Revise (Producers)', 'Mix Master'].map(of);
    // In production now: audio booked around today, or picture / audio pressed this week.
    const near = mine.some((b) => b.day >= shift(today, -7) && b.day <= shift(today, 14));
    const recent = [layout, animate, audio, mixing].some((s) => s?.last_press_at && day(s.last_press_at) >= shift(today, -7));
    if (done(of('Upload')) || !(near || recent)) continue;

    const creative = step(audio), mix = step(mixing);
    const ticks = Number(done(layout)) + Number(done(animate));
    const framelock = ticks === 2 ? 'Ready' : ticks || begun(layout) || begun(animate) ? 'WIP' : 'Not Started';
    const lockAt = ticks === 2 ? latest([layout.finished_at ?? layout.marked_done_at, animate.finished_at ?? animate.marked_done_at]) : null;
    const creativeDays = mine.filter((b) => !b.stage || b.stage === 'Audio Creative').map((b) => b.day).sort();
    const person = (s, stage) => s?.person ?? mine.find((b) => b.stage === stage)?.person ?? '';
    const pic = person(audio, 'Audio Creative') || (mine.find((b) => !b.stage)?.person ?? '');
    const open = blockers.find((b) => b.episode_id === id && !b.next_status_at);
    const stage = mix === 'Done' ? 2 : creative !== 'Done' ? 0 : mix === 'WIP' || done(approval) ? 2 : 1;
    const unstarted = framelock === 'Ready' && creative === 'Not Started';
    // No start times in the Tracker: a shift counts as missed only once its day is over.
    const lockDay = lockAt ? day(lockAt) : today;
    const missed = creativeDays.some((d) => d < today && d >= lockDay);
    const status = open ? 'Blocked'
      : stage === 2 ? (mix === 'Done' ? 'Ready to Send' : 'Approved')
      : stage === 1 ? 'Waiting for Producer'
      : creative === 'WIP' ? (audio.status === 'paused' ? 'Paused' : 'Time Logged')
      : !pic ? 'No Audio Creative'
      : framelock !== 'Ready' ? 'Waiting for Picture'
      : !creativeDays.length ? 'No Hours Booked'
      : missed ? 'Ask Audio Creative'
      : creativeDays.includes(today) ? 'Booked Today'
      : 'Shift Not Started';
    const what = trailer ? 'trailer' : 'audio ticket';
    const finals = deadlines.filter((d) => d.source === what && /^final/i.test(d.what) && same(d)).map((d) => d.due);
    const minutes = time_log.filter((e) => e.episode_id === id && e.stage === 'Audio Creative').reduce((n, e) => n + (e.minutes_run ?? 0), 0);
    const who = (...names) => names.map((n) => of(n)?.person).find(Boolean) ?? '';
    rows.push({
      id, name: `${title}${episode === null ? '' : ` · ${trailer ? 'T' : 'Ep '}${episode}`}`,
      producer: who('Creative Briefs', 'Sync Cut', 'Revise (Producers)', 'Anim Note'),
      animator: who('Animate', 'Layout'),
      engineer: person(mixing, 'Mix Master'),
      pic, stage, due: finals.sort()[0] ?? null,
      info: { status, framelock, creative, mix, unstarted },
      lockAt, layout: step(layout), animate: step(animate), syncCut: done(of('Sync Cut')),
      booked: creativeDays, startedAt: audio?.first_started_at ?? null,
      logged: Math.round(minutes / 6) / 10,
      blocker: open ? { stage: open.stage, waitingOn: open.waiting_on ?? open.waiting_on_dept ?? '' } : null,
    });
  }
  // Audio bookings from today on that no Tracker episode claims: worth telling Jimmy.
  const unmatched = [...new Set(sound.filter((b) => b.day >= today && !matched.has(b.row_id))
    .map((b) => `${b.title} · ${b.episode ?? '?'} (${b.format})`))];
  rows.sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.name.localeCompare(b.name));
  return { rows, unmatched };
};
