// Title & Experience Library: types, import planning and read models. Pure (no Firebase).
// History says who reported working on what. It says nothing about hours, skill or current ownership.
import { isHttpUrl } from '../model';
import { formatOf, genresOf } from './history';
import { Booking, KIND_LABEL, Task, TimeLog, slug } from './model';

export type Format = 'episode' | 'trailer' | 'pilot' | 'sfx';
export const FORMATS: Format[] = ['episode', 'trailer', 'pilot', 'sfx'];
export const FORMAT_LABEL: Record<Format | 'unknown', string> = { episode: 'Episode', trailer: 'Trailer', pilot: 'Pilot', sfx: 'SFX', unknown: 'Unknown' };
export type Role = 'creative' | 'sfx_support' | 'mix' | '';
export const ROLE_LABEL: Record<Role, string> = { creative: 'Audio Creative', sfx_support: 'SFX support', mix: 'Mix / Master', '': 'Unknown' };
export type WorkStatus = 'done' | 'in_progress' | '';
export const STATUS_LABEL: Record<WorkStatus, string> = { done: 'Completed', in_progress: 'In progress', '': 'Unknown' };
export const COMPLEXITY = ['', 'low', 'medium', 'high'] as const;
export const COMPLEXITY_LABEL: Record<string, string> = { '': 'Unknown', low: 'Low', medium: 'Medium', high: 'High' };

// The row as it was in the file. Kept untouched next to the normalized fields.
export interface SourceRecord {
  member: string; title: string; alias: string; format: string; scope: string; role: string; status: string; genre: string;
  source: string; review: string; row: number | null; slot: number | null; needsReview: boolean; inputOnly: boolean; origin: string;
}
export interface Credit {
  id: string;
  memberId: string; // '' = waiting for an account
  memberName: string;
  titleId: string;
  role: Role;
  status: WorkStatus;
  formats: Format[]; // empty = unknown
  scope: string;
  note: string;
  archived: boolean;
  edited: boolean; // changed by hand: imports never overwrite it
  src: SourceRecord | null;
  v: number;
}
export interface LibraryTitle {
  id: string;
  name: string;
  aliases: string[];
  genreTags: string[];
  category: string; // "Advertising" is a project category, not a narrative genre
  sources: string[];
  namingCode: string; // link to the Naming Builder catalog; never changes its assignments
  complexity: string;
  musicDirection: string;
  soundDirection: string;
  references: string[];
  reviewed: boolean;
  v: number;
}
export interface Mapping { members: Record<string, string>; titles: Record<string, string> }
export const PENDING = 'pending', EXCLUDE = 'exclude';
export const emptyMapping = (): Mapping => ({ members: {}, titles: {} });

export interface Library { titles: LibraryTitle[]; credits: Credit[]; mapping: Mapping }

export const blankTitle = (id: string, name: string): LibraryTitle => ({
  id, name, aliases: [], genreTags: [], category: '', sources: [], namingCode: '',
  complexity: '', musicDirection: '', soundDirection: '', references: [], reviewed: false, v: 1,
});

export const stable = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x);

// Same name, ignoring case and Unicode form. Accents still count.
export const nameKey = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
const uniq = <T,>(a: T[]) => [...new Set(a)];

// ----- reading the file -----
export interface ParsedRow { index: number; record?: SourceRecord; errors: string[] }
export const MAX_ROWS = 2000;

export const parseHistory = (text: string): { rows: ParsedRow[]; error: string } => {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { rows: [], error: 'This file is not valid JSON.' }; }
  if (!Array.isArray(data)) return { rows: [], error: 'The file must contain a list of records.' };
  if (!data.length || data.length > MAX_ROWS) return { rows: [], error: 'The file is empty or has too many records.' };
  return {
    error: '',
    rows: data.map((x: any, i) => {
      const errors: string[] = [];
      if (!x || typeof x !== 'object' || Array.isArray(x)) return { index: i + 1, errors: ['Not a record'] };
      const str = (k: string, max: number, required = false) => {
        const v = x[k] ?? '';
        if (typeof v !== 'string' || v.length > max) { errors.push(`Bad value: ${k}`); return ''; }
        if (required && !slug(v)) errors.push(`Missing: ${k}`);
        return v;
      };
      const int = (k: string) => {
        const v = x[k] ?? null;
        if (v !== null && !Number.isInteger(v)) { errors.push(`Bad value: ${k}`); return null; }
        return v as number | null;
      };
      const record: SourceRecord = {
        member: str('member', 100, true), title: str('title', 200, true), alias: str('alias', 200), format: str('format', 100),
        scope: str('scope', 500), role: str('role', 100), status: str('status', 100), genre: str('genre', 200),
        source: str('source', 500), review: str('review', 100), row: int('row'), slot: int('slot'),
        needsReview: x.needsReview === true, inputOnly: x.inputOnly === true, origin: str('origin', 100),
      };
      if (record.source && !(isHttpUrl(record.source) && /^https?:\/\//i.test(record.source))) errors.push('Unsafe source link');
      return { index: i + 1, record: errors.length ? undefined : record, errors };
    }),
  };
};

export const roleOf = (raw: string): Role => ({ 'audio creative': 'creative', 'sfx support': 'sfx_support', 'mix / master': 'mix' } as Record<string, Role>)[nameKey(raw)] ?? '';
export const statusOf = (raw: string): WorkStatus => (nameKey(raw) === nameKey('Đã hoàn thành') ? 'done' : nameKey(raw) === nameKey('Đang làm') ? 'in_progress' : '');
export const formatsOf = (raw: string) => formatOf(raw).filter((f): f is Format => f !== 'unknown');
const scopeOf = (raw: string) => (nameKey(raw) === nameKey('Chưa có phạm vi tập') || nameKey(raw) === nameKey('Chưa rõ') ? '' : raw.trim());
const isAdvertising = (r: SourceRecord) => genresOf(r.genre).includes('Advertising') || nameKey(r.format).includes(nameKey('Quảng cáo'));

// Stable identity of a source row: never its position in the file. One form cell
// can hold many titles, so the title is part of it.
export const sourceId = (r: SourceRecord) => (r.row !== null && r.slot !== null
  ? `form.${r.row}.${r.slot}.${slug(r.title)}`
  : `manual.${slug(r.member)}.${slug(r.title)}.${formatsOf(r.format).join('-') || 'unknown'}.${roleOf(r.role) || 'unknown'}`);

// ----- title matching -----
export interface TitleMatch { key: string; name: string; titleId: string; choices: string[] } // titleId '' = the lead must choose

// Exact names and approved aliases match on their own. Anything that only looks alike is a question.
export const matchTitles = (lib: Library, records: SourceRecord[], picked: Record<string, string>) => {
  const known = lib.titles.map(t => ({ id: t.id, names: new Set([t.name, ...t.aliases].map(nameKey)), slugs: new Set([t.id, ...[t.name, ...t.aliases].map(slug)]) }));
  const incoming = new Map<string, { name: string; aliases: Set<string> }>();
  for (const r of records) {
    const key = nameKey(r.title);
    const x = incoming.get(key) ?? { name: r.title.trim(), aliases: new Set<string>() };
    if (r.alias.trim()) x.aliases.add(r.alias.trim());
    incoming.set(key, x);
  }
  const matches = new Map<string, TitleMatch>();
  const created = new Map<string, LibraryTitle>();
  const warnings: string[] = [];
  const aliasOwner = new Map<string, string>();
  for (const key of [...incoming.keys()].sort()) {
    const { name, aliases } = incoming.get(key)!;
    const names = [key, ...[...aliases].map(nameKey)];
    for (const a of names.slice(1)) {
      const owner = aliasOwner.get(a);
      if (owner && owner !== key) warnings.push(`${incoming.get(owner)!.name} / ${name}`);
      aliasOwner.set(a, key);
    }
    const exact = known.filter(k => k.names.has(key));
    const near = uniq(known.filter(k => names.some(n => k.names.has(n) || k.slugs.has(slug(n)))).map(k => k.id));
    const saved = picked[key] ?? lib.mapping.titles[key];
    let titleId = '';
    if (saved && known.some(k => k.id === saved)) titleId = saved;
    else if (exact.length === 1) titleId = exact[0].id;
    else if (saved === 'new' || !near.length) {
      const base = slug(name);
      let id = base;
      for (let n = 2; known.some(k => k.id === id); n++) id = `${base}-${n}`;
      created.set(id, blankTitle(id, name));
      known.push({ id, names: new Set([key]), slugs: new Set([id]) });
      titleId = id;
    }
    matches.set(key, { key, name, titleId, choices: near });
  }
  return { matches, created, warnings };
};

// ----- preview -----
export type Result = 'new' | 'unchanged' | 'changed' | 'unmatched' | 'conflict' | 'invalid' | 'excluded';
export const RESULT_LABEL: Record<Result, string> = {
  new: 'New', unchanged: 'Unchanged', changed: 'Possible change', unmatched: 'Unmatched', conflict: 'Conflict', invalid: 'Invalid', excluded: 'Excluded',
};
export interface PreviewRow {
  index: number; result: Result; record?: SourceRecord; notes: string[];
  key: string; // stable handle for the lead's choice
  apply: boolean; // applied without asking
  optional: boolean; // applied only when the lead ticks it
  target?: Credit; // the stored credit it would update
}

export const planImport = (lib: Library, parsed: ParsedRow[], picks: Mapping) => {
  const members = { ...lib.mapping.members, ...picks.members };
  const records = parsed.flatMap(p => (p.record && members[p.record.member] !== EXCLUDE ? [p.record] : []));
  const titles = matchTitles(lib, records, picks.titles);
  const stored = new Map(lib.credits.filter(c => c.src).map(c => [sourceId(c.src!), c]));
  const inFile = new Map<string, SourceRecord>();
  const fileIds = new Set(records.map(sourceId));
  const claimed = new Set<string>();

  const rows: PreviewRow[] = parsed.map(p => {
    const r = p.record;
    const base = { index: p.index, record: r, notes: [] as string[], key: r ? sourceId(r) : `row${p.index}`, apply: false, optional: false };
    if (!r) return { ...base, result: 'invalid', notes: p.errors };
    const account = members[r.member] ?? '';
    if (account === EXCLUDE) return { ...base, result: 'excluded' };
    const memberId = account === PENDING ? '' : account;
    const twin = inFile.get(base.key);
    if (twin) {
      return stable(twin) === stable(r)
        ? { ...base, result: 'invalid', notes: ['Repeated row in this file'] }
        : { ...base, result: 'conflict', notes: ['Two different rows share one source position'] };
    }
    inFile.set(base.key, r);
    if (!titles.matches.get(nameKey(r.title))!.titleId) return { ...base, result: 'conflict', notes: ['Choose which title this is'] };

    const same = stored.get(base.key);
    if (same) {
      claimed.add(same.id);
      const newlyMapped = !same.memberId && !!memberId;
      const sourceChanged = stable(same.src) !== stable(r);
      const remapped = !!same.memberId && !!memberId && same.memberId !== memberId;
      if (!sourceChanged && !newlyMapped && !remapped) return { ...base, result: 'unchanged', target: same };
      if (same.edited && (sourceChanged || remapped)) return { ...base, result: 'conflict', target: same, notes: ['Edited by hand: kept as it is'] };
      const automatic = !sourceChanged && newlyMapped;
      return { ...base, result: 'changed', target: same, apply: automatic, optional: !automatic };
    }
    // Looks like a stored credit that moved or was typed by hand: the lead decides.
    const alike = lib.credits.filter(c => !claimed.has(c.id) && !c.archived && (c.src
      ? !fileIds.has(sourceId(c.src)) && c.src.member === r.member &&
        ((r.row !== null && c.src.row === r.row && c.src.slot === r.slot) || slug(c.src.title) === slug(r.title))
      : c.titleId === titles.matches.get(nameKey(r.title))!.titleId && !!memberId && c.memberId === memberId));
    if (alike.length > 1) return { ...base, result: 'conflict', notes: ['Matches several stored credits'] };
    if (alike.length) {
      claimed.add(alike[0].id);
      return { ...base, result: 'changed', target: alike[0], optional: true, notes: [alike[0].src ? 'Looks like an earlier record' : 'Already added by hand'] };
    }
    return { ...base, result: memberId ? 'new' : 'unmatched', apply: true };
  });

  return { rows, ...titles };
};
export type Preview = ReturnType<typeof planImport>;

export const countRows = (rows: PreviewRow[]) => rows.reduce((m, r) => ({ ...m, [r.result]: (m[r.result] ?? 0) + 1 }), {} as Partial<Record<Result, number>>);

// Counts of the file itself, before any account is chosen.
export const fileSummary = (records: SourceRecord[]) => ({
  records: records.length,
  titles: new Set(records.map(r => nameKey(r.title))).size,
  contributors: new Set(records.map(r => r.member)).size,
  pairs: new Set(records.map(r => `${r.member}|${nameKey(r.title)}`)).size,
});

// ----- writes -----
export type LibCol = 'libraryTitles' | 'libraryCredits' | 'libraryMeta';
export interface LibWrite { col: LibCol; id: string; data: object | null }
export interface Change { col: LibCol; id: string; before: any; after: any }

const addTo = (t: LibraryTitle, r: SourceRecord): LibraryTitle => {
  const has = new Set([t.name, ...t.aliases].map(nameKey));
  const aliases = [...t.aliases];
  for (const a of [r.title, r.alias].map(x => x.trim())) if (a && !has.has(nameKey(a))) { has.add(nameKey(a)); aliases.push(a); }
  return {
    ...t, aliases,
    genreTags: uniq([...t.genreTags, ...genresOf(r.genre).filter(g => g !== 'Advertising')]),
    category: t.category || (isAdvertising(r) ? 'Advertising' : ''),
    sources: uniq([...t.sources, ...(r.source ? [r.source] : [])]),
  };
};

// `ticked` = the optional rows the lead agreed to. Nothing is ever deleted by an import.
export const importChanges = (lib: Library, preview: Preview, picks: Mapping, ticked: Set<string>): Change[] => {
  const members = { ...lib.mapping.members, ...picks.members };
  const titles = new Map(lib.titles.map(t => [t.id, t]));
  const touched = new Map<string, LibraryTitle>();
  const ids = new Set(lib.credits.map(c => c.id));
  const changes: Change[] = [];
  const titleMap = { ...lib.mapping.titles };
  for (const row of preview.rows) {
    const r = row.record;
    if (!r || !(row.apply || (row.optional && ticked.has(row.key)))) continue;
    const match = preview.matches.get(nameKey(r.title))!;
    titleMap[match.key] = match.titleId;
    const title = touched.get(match.titleId) ?? titles.get(match.titleId) ?? preview.created.get(match.titleId)!;
    touched.set(match.titleId, addTo(title, r));
    const account = members[r.member] ?? '';
    const memberId = account === PENDING ? '' : account;
    const old = row.target;
    let next: Credit;
    if (old && !old.src) next = { ...old, src: r, v: old.v + 1 }; // typed by hand: keep its values
    else if (old?.edited) next = { ...old, memberId: old.memberId || memberId, v: old.v + 1 };
    else {
      let id = old?.id ?? row.key;
      for (let n = 2; !old && ids.has(id); n++) id = `${row.key}.${n}`;
      ids.add(id);
      next = {
        id, memberId: memberId || old?.memberId || '', memberName: r.member.trim(), titleId: match.titleId,
        role: roleOf(r.role), status: statusOf(r.status), formats: formatsOf(r.format), scope: scopeOf(r.scope),
        note: old?.note ?? '', archived: old?.archived ?? false, edited: false, src: r, v: (old?.v ?? 0) + 1,
      };
    }
    changes.push({ col: 'libraryCredits', id: next.id, before: old ?? null, after: next });
  }
  for (const [id, after] of touched) {
    const before = titles.get(id) ?? null;
    if (before && stable(before) === stable(after)) continue;
    changes.push({ col: 'libraryTitles', id, before, after: before ? { ...after, v: before.v + 1 } : after });
  }
  // Remember every decision, including Skip, so the next import doesn't ask again.
  const mapping: Mapping = { members, titles: titleMap };
  if (changes.length || stable(mapping) !== stable(lib.mapping)) changes.push({ col: 'libraryMeta', id: 'mapping', before: null, after: mapping });
  return changes;
};

// Undo an import, leaving alone anything changed since and titles still in use.
export const undoChanges = (lib: Library, changes: Change[]) => {
  const writes: LibWrite[] = [];
  let kept = 0;
  const current = (c: Change) => (c.col === 'libraryCredits' ? lib.credits : lib.titles).find(x => x.id === c.id);
  const credits = new Map(lib.credits.map(c => [c.id, c]));
  for (const c of changes.filter(x => x.col === 'libraryCredits')) {
    if (stable(current(c)) !== stable(c.after)) { kept++; continue; }
    writes.push({ col: c.col, id: c.id, data: c.before ? { ...c.before, v: c.after.v + 1 } : null });
    if (c.before) credits.set(c.id, c.before); else credits.delete(c.id);
  }
  const used = new Set([...credits.values()].map(c => c.titleId));
  for (const c of changes.filter(x => x.col === 'libraryTitles')) {
    if (stable(current(c)) !== stable(c.after) || (!c.before && used.has(c.id))) { kept++; continue; }
    writes.push({ col: c.col, id: c.id, data: c.before ? { ...c.before, v: c.after.v + 1 } : null });
  }
  return { writes, kept };
};

// ----- read models -----
export const unverified = (c: Credit) => !!c.src?.needsReview;
export const unresolved = (c: Credit) => !c.memberId || unverified(c);
export const liveCredits = (credits: Credit[]) => credits.filter(c => !c.archived);
export const contributorKey = (c: Credit) => c.memberId || `name:${c.memberName}`;

export const findTitle = (titles: LibraryTitle[], task: { titleId?: string; title: string }) =>
  titles.find(t => t.id === task.titleId) ?? titles.find(t => [t.name, ...t.aliases].some(n => nameKey(n) === nameKey(task.title)));

export const memberStats = (lib: Library, credits: Credit[]) => {
  const mine = liveCredits(credits).filter(c => !unverified(c));
  const titleIds = uniq(mine.map(c => c.titleId));
  const genres = new Map<string, LibraryTitle[]>();
  for (const id of titleIds) {
    const t = lib.titles.find(x => x.id === id);
    for (const g of t?.genreTags ?? []) genres.set(g, [...(genres.get(g) ?? []), t!]);
  }
  const formats = [...FORMATS, 'unknown' as const].map(f => [f, mine.filter(c => (f === 'unknown' ? !c.formats.length : c.formats.includes(f))).length] as const);
  return {
    titles: titleIds.length, records: mine.length, formats,
    genres: [...genres].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])),
  };
};

export interface RelatedWork { credit: Credit; title: LibraryTitle; tags: string[] } // tags empty = same title
export const relatedExperience = (lib: Library, task: { titleId: string; title: string; genreTags: string[] }) => {
  const own = findTitle(lib.titles, task);
  const tags = uniq([...(own?.genreTags ?? []), ...task.genreTags]);
  const byId = new Map(lib.titles.map(t => [t.id, t]));
  const same: RelatedWork[] = [], similar: RelatedWork[] = [];
  for (const credit of liveCredits(lib.credits)) {
    const title = byId.get(credit.titleId);
    if (!title || unverified(credit)) continue;
    if (title.id === own?.id) { same.push({ credit, title, tags: [] }); continue; }
    const shared = title.genreTags.filter(g => tags.includes(g));
    if (shared.length) similar.push({ credit, title, tags: shared });
  }
  return { title: own, tags, same, similar };
};

// ----- credits from finished planner tasks -----
export interface Suggestion { credit: Credit; loadedV: number; newTitle: LibraryTitle | null }

// What finished work says each person did, that the library does not say yet. Nothing is written until a lead approves.
// One planner credit per person, title and role; its scope lists the task labels already decided on.
// shortcut: labels are compared as written, so a hand-rewritten scope ("68-69") is suggested again.
export const fromPlanner = (lib: Library, board: { tasks: Task[]; bookings: Booking[] }, logs: TimeLog[], nameOf: (memberId: string) => string): Suggestion[] => {
  const found = new Map<string, { memberId: string; title: LibraryTitle; isNew: boolean; role: Role; labels: string[]; formats: Format[] }>();
  for (const task of board.tasks) {
    const role: Role = task.stage === 'creative' ? 'creative' : task.stage === 'mix' ? 'mix' : '';
    if (!task.completedAt || task.scope === 'internal' || !role || !slug(task.title)) continue;
    // Logged time is who really worked; a task with none falls back to its agreed bookings.
    const logged = logs.filter(l => l.taskId === task.id).map(l => l.memberId);
    const who = uniq(logged.length ? logged : board.bookings.filter(b => b.taskId === task.id && b.state !== 'draft' && b.removal !== 'approved').map(b => b.memberId));
    const known = findTitle(lib.titles, task);
    const title = known ?? { ...blankTitle(slug(task.title), task.title.trim()), genreTags: task.genreTags };
    for (const memberId of who) {
      const id = `task.${slug(memberId)}.${title.id}.${role}`;
      const x = found.get(id) ?? { memberId, title, isNew: !known, role, labels: [], formats: [] };
      x.labels = uniq([...x.labels, (task.label || KIND_LABEL[task.kind]).replace(/,/g, ' ').trim()]);
      if (task.kind !== 'other') x.formats = uniq([...x.formats, task.kind]);
      found.set(id, x);
    }
  }
  return [...found].flatMap(([id, x]) => {
    const old = lib.credits.find(c => c.id === id);
    const had = old?.scope.split(',').map(s => s.trim()).filter(Boolean) ?? [];
    const added = x.labels.filter(l => !had.includes(l)).sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
    if (!added.length) return [];
    const credit: Credit = {
      id, memberId: x.memberId, memberName: nameOf(x.memberId), titleId: x.title.id, role: x.role, status: 'done',
      formats: uniq([...(old?.formats ?? []), ...x.formats]), scope: [...had, ...added].join(', ').slice(0, 500),
      note: old?.note ?? '', archived: false, edited: true, src: null, v: old?.v ?? 0,
    };
    return [{ credit, loadedV: old?.v ?? 0, newTitle: x.isNew ? x.title : null }];
  });
};

// ----- genre from a WEBTOON link -----
const WEBTOON_GENRE: Record<string, string> = {
  action: 'Action', comedy: 'Comedy', drama: 'Drama', fantasy: 'Fantasy', historical: 'Historical', horror: 'Horror', mystery: 'Mystery',
  romance: 'Romance', sf: 'Sci-fi', 'slice-of-life': 'Slice of life', sports: 'Sports', 'super-hero': 'Superhero', supernatural: 'Supernatural', thriller: 'Thriller',
};
// The genre is the path part of the link: webtoons.com/en/{genre}/{series}. Canvas links carry none.
export const genreFromUrl = (url: string): string => {
  try {
    const u = new URL(url);
    return /(^|\.)webtoons\.com$/.test(u.hostname) ? WEBTOON_GENRE[u.pathname.split('/')[2]] ?? '' : '';
  } catch { return ''; }
};
export const suggestedGenres = (links: string[], has: string[]) => {
  const mine = new Set(has.map(nameKey));
  return uniq(links.map(genreFromUrl).filter(g => g && !mine.has(nameKey(g))));
};
