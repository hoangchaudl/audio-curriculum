// Pasted TSV/CSV: the deadline sheet, and Production Tracker snapshots.
// Read-only adapters; nothing here talks to Google or the Tracker.
import {
  Board, Booking, Day, KINDS, Kind, PlanError, Person, STAGES, SheetInfo, Stage, Task, Write, addDays, addTasks, dayId, deaccent, isDate, newId, putTask,
  slug, shortens, taskIdOf, isWeekend,
} from './model';

export const parseTable = (text: string): string[][] => {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const sep = src.split('\n', 2).join('\n').includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell.trim());
  rows.push(row);
  return rows.filter(r => r.some(Boolean));
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: number, m: number, d: number) => {
  const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isDate(s) ? s : '';
};

export type ParsedDate = { date: string; assumedYear?: boolean; error?: string };
// The calendar date as written; no time zone shifting. A missing year is
// guessed as the one closest to `today` and must be confirmed by the user.
export const parseDate = (raw: string, today: string, order: 'mdy' | 'dmy' = 'mdy'): ParsedDate => {
  const s = raw.trim();
  if (!s) return { date: '' }; // unknown, not an error
  const bad = { date: '', error: `Unreadable date: ${s}` };
  if (isDate(s)) return { date: s };
  if (/^\d{5}(\.\d+)?$/.test(s)) return { date: addDays('1899-12-30', Math.floor(Number(s))) }; // Sheets date serial
  let y = 0, m = 0, d = 0;
  let x = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(s);
  if (x) {
    [m, d] = order === 'mdy' ? [+x[1], +x[2]] : [+x[2], +x[1]];
    y = x[3] ? (x[3].length === 2 ? 2000 + +x[3] : +x[3]) : 0;
  } else if ((x = /^(\d{1,2})[ -]([a-z]{3})[a-z]*(?:[ -,]+(\d{4}))?$/i.exec(s))) {
    d = +x[1]; m = MONTHS.indexOf(x[2].toLowerCase()) + 1; y = x[3] ? +x[3] : 0;
  } else if ((x = /^([a-z]{3})[a-z]* (\d{1,2})(?:,? (\d{4}))?$/i.exec(s))) {
    m = MONTHS.indexOf(x[1].toLowerCase()) + 1; d = +x[2]; y = x[3] ? +x[3] : 0;
  } else return bad;
  if (y) return iso(y, m, d) ? { date: iso(y, m, d) } : bad;
  const year = +today.slice(0, 4);
  const best = [year - 1, year, year + 1].map(v => iso(v, m, d)).filter(Boolean)
    .sort((a, b) => Math.abs(Date.parse(a) - Date.parse(today)) - Math.abs(Date.parse(b) - Date.parse(today)))[0];
  return best ? { date: best, assumedYear: true } : bad;
};

// ----- deadline sheet -----
export const DEADLINE_FIELDS = [
  { key: 'title', label: 'Title', col: 'A' }, { key: 'label', label: 'Trailer', col: 'B' }, { key: 'pod', label: 'Pod', col: 'F' },
  { key: 'voiceReady', label: 'Voice Ready', col: 'O' }, { key: 'internalCr1', label: 'Internal CR1', col: 'P' },
  { key: 'externalCr1', label: 'External CR1', col: 'Q' }, { key: 'final', label: 'Final', col: 'R' }, { key: 'batch', label: 'Delivery Batch', col: 'S' },
] as const;
export type DeadlineField = typeof DEADLINE_FIELDS[number]['key'];
export type Mapping = Partial<Record<string, number>>;

// Match header names first; a paste of the whole tab falls back to the column letters.
export const guessMapping = (rows: string[][], fields: readonly { key: string; label: string; col?: string }[]) => {
  const header = rows.findIndex(r => fields.filter(f => r.some(c => deaccent(c).startsWith(deaccent(f.label)))).length >= 2);
  const mapping: Mapping = {};
  for (const f of fields) {
    const byName = header < 0 ? -1 : rows[header].findIndex(c => deaccent(c).startsWith(deaccent(f.label)));
    const byLetter = f.col && (rows[header]?.length ?? 0) > 15 ? f.col.charCodeAt(0) - 65 : -1;
    const i = byName >= 0 ? byName : byLetter;
    if (i >= 0) mapping[f.key] = i;
  }
  return { header, mapping };
};

export interface DeadlineRow {
  line: number; title: string; titleId: string; label: string; due: string; voiceReady: string;
  pod: string; externalCr1: string; final: string; batch: string;
  assumedYear: boolean; errors: string[];
  status: 'new' | 'duplicate' | 'changed' | 'error';
  previousDue?: string;
}

export const readDeadlines = (
  rows: string[][], header: number, mapping: Mapping, board: Board, today: string, order: 'mdy' | 'dmy', stage: Stage,
  aliases: Record<string, string> = {}, // slug(sheet title) -> titleId, approved by a planner
): DeadlineRow[] => {
  const seen = new Set<string>();
  return rows.slice(header + 1).map((r, i) => {
    const at = (k: DeadlineField) => (mapping[k] === undefined ? '' : r[mapping[k]!] ?? '').trim();
    const cr1 = parseDate(at('internalCr1'), today, order);
    // Shown only, so text that isn't a date ("TBD") is kept as written.
    const info = (k: DeadlineField) => parseDate(at(k), today, order).date || at(k);
    const title = at('title'), label = at('label');
    const errors = [!title && 'Missing title', !label && 'Missing trailer', cr1.error].filter(Boolean) as string[];
    // Internal CR1 is the Creative Draft deadline only; never used for Revise, Mix or episodes.
    const due = stage === 'creative' ? cr1.date : '';
    const titleId = aliases[slug(title)] ?? slug(title);
    const id = taskIdOf(titleId, 'trailer', label, stage);
    const existing = board.tasks.find(t => t.id === id);
    const status = errors.length ? 'error' : seen.has(id) ? 'duplicate' : !existing ? 'new'
      : due && existing.sheetDue !== due ? 'changed' : 'duplicate';
    seen.add(id);
    return {
      line: header + 2 + i, title, titleId, label, due, voiceReady: info('voiceReady'), pod: at('pod'), externalCr1: info('externalCr1'), final: info('final'), batch: at('batch'), assumedYear: !!cr1.assumedYear && stage === 'creative', errors, status, previousDue: existing?.sheetDue };
  });
};

export const sheetInfo = (r: DeadlineRow): SheetInfo => ({ pod: r.pod, voiceReady: r.voiceReady, externalCr1: r.externalCr1, final: r.final, batch: r.batch });
// An empty cell or unmapped column never erases what an earlier read recorded.
const mergedInfo = (t: Task, r: DeadlineRow): SheetInfo =>
  Object.fromEntries(Object.entries(sheetInfo(r)).map(([k, v]) => [k, v || t.sheet?.[k as keyof SheetInfo] || ''])) as unknown as SheetInfo;

// A new sheet date replaces the sheet date; a hand-overridden due date (with a reason) stays.
// An emptied sheet cell keeps the last known date.
export const applyDeadlineChanges = (board: Board, rows: DeadlineRow[], stage: Stage): Write[] => rows.map(r => {
  const t = board.tasks.find(x => x.id === taskIdOf(r.titleId, 'trailer', r.label, stage));
  if (!t) throw new PlanError('This task no longer exists.');
  const sheet = mergedInfo(t, r);
  return putTask({ ...t, sheetDue: r.due || t.sheetDue, due: t.dueReason || !r.due ? t.due : r.due, ...(Object.values(sheet).some(Boolean) ? { sheet } : {}) });
});

// ----- deadline sheet read from Google -----
// Columns are found by header name only; a renamed or repeated header is reported, never guessed.
const headerName = (s: string) => deaccent(s).replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
export const mapSheetHeaders = (header: string[]) => {
  const mapping: Mapping = {};
  const missing: string[] = [], repeated: string[] = [];
  for (const f of DEADLINE_FIELDS) {
    const hits = header.flatMap((c, i) => (headerName(c) === headerName(f.label) ? [i] : []));
    if (hits.length === 1) mapping[f.key] = hits[0];
    else (hits.length ? repeated : missing).push(f.label);
  }
  return { mapping, missing, repeated };
};

export type DiffKind = 'conflict' | 'changed' | 'new' | 'missing' | 'invalid' | 'unchanged';
export interface Diff {
  key: string; // task id, so row order never matters
  kind: DiffKind; row: DeadlineRow; task?: Task;
  writable: boolean; // applying it would change something
  held: string; // Tracker or hand-set date that beats the sheet
  bookings: Booking[]; late: Booking[]; // late = after the date the task would be due
  signature: string; // what the user saw; apply refuses if it no longer matches
}

// `values` is the sheet range as read: header row first.
export const diffDeadlines = (values: string[][], board: Board, today: string, aliases: Record<string, string> = {}): Diff[] => {
  const { mapping } = mapSheetHeaders(values[0] ?? []);
  const rows = readDeadlines(values, 0, mapping, board, today, 'mdy', 'creative', aliases)
    // The range starts at sheet row 2.
    .map(r => ({ ...r, line: r.line + 1 }))
    .filter(r => r.title || r.label);
  const idOf = (r: DeadlineRow) => taskIdOf(r.titleId, 'trailer', r.label, 'creative');
  const count = new Map<string, number>();
  for (const r of rows) count.set(idOf(r), (count.get(idOf(r)) ?? 0) + 1);
  return rows.map(r => {
    const repeated = !!r.title && !!r.label && count.get(idOf(r))! > 1;
    const row = repeated ? { ...r, errors: [...r.errors, 'Same title and trailer on more than one row'] } : r;
    const key = row.errors.length ? `${idOf(row)}#${row.line}` : idOf(row);
    const task = row.errors.length ? undefined : board.tasks.find(t => t.id === key);
    const bookings = task ? board.bookings.filter(b => b.taskId === task.id && !b.removal) : [];
    const held = task ? task.trackerDue || (task.dueReason ? task.due : '') : '';
    const due = held || row.due || task?.due || '';
    const late = due ? bookings.filter(b => b.date > due) : [];
    const changed = !!task && ((!!row.due && row.due !== task.sheetDue)
      || Object.entries(sheetInfo(row)).some(([k, v]) => !!v && v !== task.sheet?.[k as keyof SheetInfo]));
    const kind: DiffKind = row.errors.length ? 'invalid'
      : task && held && row.due && held !== row.due ? 'conflict'
      : !row.due ? 'missing'
      : !task ? 'new' : changed ? 'changed' : 'unchanged';
    const writable = kind !== 'invalid' && (!task || changed);
    const signature = JSON.stringify([kind, row.due, sheetInfo(row), task && [task.due, task.sheetDue, task.trackerDue, task.dueReason], bookings.map(b => [b.id, b.date, b.memberId]).sort()]);
    return { key, kind, row, task, writable, held, bookings, late, signature };
  });
};

// `chosen` is task id -> signature from the preview. Recomputed against the board
// being written, so a change in between stops the apply instead of overwriting.
export const planSheetApply = (
  board: Board, values: string[][], today: string, aliases: Record<string, string>,
  chosen: Map<string, string>, estimateMinutes: number, mixMinutes: number,
): Write[] => {
  const diffs = diffDeadlines(values, board, today, aliases);
  const picked = [...chosen].map(([key, signature]) => {
    const d = diffs.find(x => x.key === key);
    if (!d || (d.writable && d.signature !== signature)) throw new PlanError('The board changed since this preview. Check the rows again, then apply.');
    return d;
  }).filter(d => d.writable); // already applied (a retry, or another tab): nothing to do
  const fresh = picked.filter(d => !d.task);
  return [
    ...(fresh.length ? addTasks(board, fresh.map(({ row }) => ({
      // An approved alias keeps the name already used on the board.
      title: board.tasks.find(t => t.titleId === row.titleId)?.title ?? row.title,
      titleId: row.titleId, kind: 'trailer' as const, label: row.label, stage: 'creative' as const,
      estimatedMinutes: estimateMinutes, due: row.due, sheetDue: row.due, sheet: sheetInfo(row),
    })), mixMinutes) : []),
    ...applyDeadlineChanges(board, picked.filter(d => d.task).map(d => d.row), 'creative'),
  ];
};

// ----- Tracker snapshot -----
export const TRACKER_FIELDS = [
  { key: 'externalId', label: 'ID' }, { key: 'type', label: 'Type' }, { key: 'title', label: 'Title' }, { key: 'kind', label: 'Kind' },
  { key: 'label', label: 'Episode' }, { key: 'stage', label: 'Stage' }, { key: 'member', label: 'Member' }, { key: 'date', label: 'Date' },
  { key: 'hours', label: 'Hours' }, { key: 'deadline', label: 'Deadline' }, { key: 'endDate', label: 'End date' },
] as const;
export const TRACKER_TEMPLATE = TRACKER_FIELDS.map(f => f.label).join('\t');

export interface SnapshotRow {
  line: number;
  type: 'booking' | 'pto' | 'wfh' | 'meeting' | 'office' | 'holiday' | 'cancel-pto' | 'cancel-wfh';
  endDate?: string; // inclusive, attendance rows only
  externalId: string; title: string; titleId: string; kind: Kind; label: string; stage: Stage;
  memberId: string; memberText: string; date: string; minutes: number; deadline: string;
  errors: string[];
}
export interface Snapshot {
  id: string; source: string; importedAt: string; dataUpdatedAt: string; from: string; to: string;
  memberIds: string[]; level: 'export' | 'manual'; rows: SnapshotRow[];
}

// Mix and Audio revisions are matched by exact name: "Mixing Note" and other teams' "Revise" are not Audio hours.
const MIX_STAGES = ['mix', 'master', 'mix master', 'mix / master', 'mix/master'];
const REVISE_STAGES = ['revise', 'revise sound', 'revise (sound designers)'];
const stageOf = (s: string): Stage | undefined => {
  const v = deaccent(s).trim().replace(/\s+/g, ' ');
  return MIX_STAGES.includes(v) ? 'mix' : REVISE_STAGES.includes(v) ? 'revise' : (['creative', 'internal'] as const).find(x => v.includes(x));
};

export const matchKey = (r: SnapshotRow) => r.externalId
  ? `x.${slug(r.externalId)}`
  : [r.titleId, r.kind, slug(r.label), r.stage, r.memberId, r.date].join('~');
export const readSnapshot = (
  rows: string[][], header: number, mapping: Mapping, people: Person[], today: string, order: 'mdy' | 'dmy',
  chosen: Record<string, string> = {}, // memberText -> memberId picked by the user
  aliases: Record<string, string> = {}, // slug(title) -> titleId, as approved on the deadline sheet
): SnapshotRow[] => {
  const seen = new Set<string>();
  return rows.slice(header + 1).map((r, i) => {
  const at = (k: string) => (mapping[k] === undefined ? '' : r[mapping[k]!] ?? '').trim();
  const errors: string[] = [];
  const t = deaccent(at('type'));
  // An unrecognised type is reported, never quietly booked as work.
  const type: SnapshotRow['type'] | undefined = /^cancel.*(pto|leave)/.test(t) ? 'cancel-pto' : /^cancel.*(wfh|work from home)/.test(t) ? 'cancel-wfh'
    : /^(pto|leave|paid leave|non.?paid leave)/.test(t) ? 'pto' : /^(wfh|work from home)/.test(t) ? 'wfh' : t.startsWith('meet') ? 'meeting'
    : /^(office|wfo)/.test(t) ? 'office' : t.startsWith('holiday') ? 'holiday' : /^(booking|work)?$/.test(t) ? 'booking' : undefined;
  if (!type) errors.push('Unknown type');
  const needsHours = !type || type === 'booking' || type === 'pto' || type === 'meeting';
  const memberText = at('member');
  // Exact email or exact full name only: similar names are never joined.
  const hits = people.filter(p => p.id === memberText.toLowerCase() || p.name.normalize('NFC').toLowerCase() === memberText.normalize('NFC').toLowerCase());
  const memberId = chosen[memberText] ?? (hits.length === 1 ? hits[0].id : '');
  if (!memberId) errors.push('Choose who this is');
  const d = parseDate(at('date'), today, order);
  if (!d.date) errors.push(d.error ?? 'Missing date');
  const h = at('hours') === '' && !needsHours ? 0 : Number(at('hours').replace(',', '.').replace(/h$/i, ''));
  const minutes = Math.round(h * 60);
  if (needsHours && !(minutes > 0 && minutes <= 1440)) errors.push('Hours must be above 0');
  const endDate = at('endDate') ? parseDate(at('endDate'), today, order).date : '';
  if (at('endDate') && (type === 'booking' || !endDate || endDate < d.date || endDate > addDays(d.date || today, 60))) errors.push('Check the end date');
  const title = at('title'), label = at('label');
  const stage = stageOf(at('stage'));
  if (type === 'booking') {
    if (!title) errors.push('Missing title');
    if (!stage) errors.push('Unknown stage');
  }
  const k = deaccent(at('kind'));
  const kind = KINDS.find(x => x === k) ?? (/^t\d|trailer/i.test(label) ? 'trailer' : /^e(p)?\d/i.test(label) ? 'episode' : 'other');
  const row: SnapshotRow = {
    line: header + 2 + i, type: type ?? 'booking', ...(endDate ? { endDate } : {}), externalId: at('externalId'), title, titleId: aliases[slug(title)] ?? slug(title), kind, label, stage: stage ?? 'internal',
    memberId, memberText, date: d.date, minutes, deadline: parseDate(at('deadline'), today, order).date, errors,
  };
  if (type === 'booking' && !errors.length) {
    if (seen.has(matchKey(row))) errors.push('Duplicate row: add the hours into one row');
    seen.add(matchKey(row));
  }
  return row;
  });
};

const trackerId = (r: SnapshotRow) => `tr_${matchKey(r)}`.slice(0, 500);

const sameWork = (b: Booking, r: SnapshotRow) => b.taskId === taskIdOf(r.titleId, r.kind, r.label, r.stage);

export interface Reconciled {
  matched: { row: SnapshotRow; booking: Booking }[];
  added: SnapshotRow[];
  conflicts: { row: SnapshotRow; candidates: Booking[] }[];
}

// Each Hub booking answers at most one Tracker row, so nothing counts twice.
export const reconcile = (board: Board, rows: SnapshotRow[]): Reconciled => {
  const out: Reconciled = { matched: [], added: [], conflicts: [] };
  const used = new Set<string>();
  const live = board.bookings.filter(b => !b.removal);
  // The second id is what a row had before its title was an alias.
  const identity = (b: Booking, r: SnapshotRow) => (!!r.externalId && b.externalId === r.externalId) || b.id === trackerId(r) || b.id === trackerId({ ...r, titleId: slug(r.title) });
  const same = (b: Booking, r: SnapshotRow) => b.memberId === r.memberId && b.date === r.date && b.minutes === r.minutes;

  // A shortened title ("Teenage Mer") may be the same work: never added without asking.
  const alike = (b: Booking, r: SnapshotRow) => b.memberId === r.memberId && b.date === r.date && b.stage === r.stage
    && (!b.label || !r.label || slug(b.label) === slug(r.label)) && shortens(slug(b.title), r.titleId);

  // Exact matches claim their booking first.
  const rest = rows.filter(r => r.type === 'booking' && !r.errors.length).filter(row => {
    const b = live.find(x => !used.has(x.id) && same(x, row) && (identity(x, row) || sameWork(x, row)));
    if (!b) return true;
    used.add(b.id);
    out.matched.push({ row, booking: b });
    return false;
  });
  // Once a person has verified a booking for a shortened title, the same row matches it from then on.
  const unsettled = rest.filter(row => {
    const b = live.find(x => !used.has(x.id) && x.state === 'verified' && same(x, row) && alike(x, row));
    if (!b) return true;
    used.add(b.id);
    out.matched.push({ row, booking: b });
    return false;
  });
  for (const row of unsettled) {
    // The Tracker still shows a booking we are taking off: nothing new to record.
    if (board.bookings.some(x => x.removal && same(x, row) && (identity(x, row) || sameWork(x, row)))) continue;
    const open = live.filter(b => !used.has(b.id));
    let candidates = open.filter(b => identity(b, row));
    // Same work moved to another day or person, or different hours (verified ones too): ask, don't add.
    if (!candidates.length) candidates = open.filter(b => sameWork(b, row) && (b.memberId === row.memberId || b.date === row.date));
    // A renamed or combined delivery: same person and day under the same title.
    if (!candidates.length) candidates = open.filter(b => b.memberId === row.memberId && b.date === row.date && b.taskId.startsWith(`${row.titleId}.`) && b.stage === row.stage);
    if (!candidates.length) candidates = open.filter(b => alike(b, row));
    if (candidates.length) out.conflicts.push({ row, candidates });
    else out.added.push(row);
  }
  return out;
};

const verified = (b: Booking, row: SnapshotRow): Write => ({
  col: 'plannerBookings', id: b.id,
  data: { ...b, memberId: row.memberId, date: row.date, minutes: row.minutes, state: 'verified', removal: '', locked: true, visible: true, externalId: row.externalId },
});

// A booking that moved keeps its old id, so a new row must not overwrite it.
const fromRow = (board: Board, r: SnapshotRow): Booking => ({
  id: board.bookings.some(b => b.id === trackerId(r)) ? `${trackerId(r)}_${newId()}` : trackerId(r), taskId: taskIdOf(r.titleId, r.kind, r.label, r.stage), title: r.title, label: r.label, stage: r.stage,
  scope: r.stage === 'internal' ? 'internal' : 'production', memberId: r.memberId, date: r.date, minutes: r.minutes, role: 'primary',
  source: 'tracker', state: 'verified', removal: '', locked: true, visible: true, externalId: r.externalId,
});

// Importing the same paste twice writes the same documents: no duplicates, and
// rows missing from a snapshot are left alone (missing is not cancelled).
export const applySnapshot = (board: Board, snap: Omit<Snapshot, 'id' | 'from' | 'to' | 'memberIds'>): Write[] => {
  const good = snap.rows.filter(r => !r.errors.length);
  if (!good.length) throw new PlanError('No usable rows to import.');
  const { matched, added } = reconcile(board, good);
  const writes: Write[] = [
    ...matched.map(m => verified(m.booking, m.row)),
    ...added.map(r => fromRow(board, r)).map(b => ({ col: 'plannerBookings' as const, id: b.id, data: b })),
  ];
  const days = new Map<string, Day>();
  const seenDay = new Map<string, number>();
  for (const r of good) {
    for (let date = r.date; date <= (r.endDate || r.date); date = addDays(date, 1)) {
      if (r.endDate && isWeekend(date)) continue;
      const id = dayId(r.memberId, date);
      const before = days.get(id) ?? board.days.find(d => d.id === id);
      // A booking row says nothing about the rest of the day, so it never confirms one.
      const day: Day = before ?? { id, memberId: r.memberId, date, capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 0, wfh: false, confirmed: false };
      if (r.type === 'booking') { days.set(id, day); continue; }
      // Two rows disagreeing about one day is a conflict, not a sum.
      const prior = seenDay.get(`${id}~${r.type}`);
      if (prior !== undefined && prior !== r.minutes) throw new PlanError('Two rows give different hours for the same person and day.');
      seenDay.set(`${id}~${r.type}`, r.minutes);
      const patch: Partial<Day> = r.type === 'pto' ? { ptoMinutes: r.minutes } : r.type === 'meeting' ? { meetingMinutes: r.minutes }
        : r.type === 'wfh' ? { wfh: true, office: false } : r.type === 'office' ? { wfh: false, office: true }
        : r.type === 'holiday' ? { capacityMinutes: 0 } : r.type === 'cancel-pto' ? { ptoMinutes: 0 } : { wfh: false };
      days.set(id, { ...day, ...patch, confirmed: true });
    }
  }
  writes.push(...[...days.values()].map(d => ({ col: 'plannerDays' as const, id: d.id, data: d })));
  for (const r of good) {
    const task = board.tasks.find(t => t.id === taskIdOf(r.titleId, r.kind, r.label, r.stage));
    if (r.type === 'booking' && task && r.deadline && task.trackerDue !== r.deadline) writes.push(putTask({ ...task, trackerDue: r.deadline }));
  }
  const dates = good.map(r => r.date).sort();
  const id = newId();
  writes.push({ col: 'plannerSnapshots', id, data: { ...snap, rows: good, id, from: dates[0], to: dates[dates.length - 1], memberIds: [...new Set(good.map(r => r.memberId))] } });
  return writes;
};

// The user decided the Tracker is right for this row: the chosen Hub booking takes its values.
export const keepTracker = (board: Board, row: SnapshotRow, bookingId: string): Write[] => {
  const b = board.bookings.find(x => x.id === bookingId);
  if (!b) throw new PlanError('This booking no longer exists.');
  return [verified(b, row)];
};
// ...or the Tracker row is separate work that should sit next to the draft.
export const addAsSeparate = (board: Board, row: SnapshotRow): Write[] => {
  const b = fromRow(board, row);
  return [{ col: 'plannerBookings', id: b.id, data: b }];
};
