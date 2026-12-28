// Smart Matching: who can finish a task, and on what evidence. Pure (no Firebase, no clock,
// no AI) and read-only. The score is a relative task-fit index, never a rating of a person.
import { MASTERY_CRITERIA, MasteryId, EvalTier, OpsEvaluation } from '../model';
import { Credit, Format, Library, LibraryTitle, findTitle, liveCredits, nameKey, unverified } from './library';
import {
  Board, Person, Task, addDays, allocated, checkAllocation, creativeOf, dayLoad, effectiveDue, handoffReady,
  hours, isWeekend, isConfirmed, remaining, assetsHold
} from './model';

export type Msg = [string, Record<string, string | number>?];

// ----- configurable defaults -----
export type Component = 'S' | 'G' | 'T' | 'W';
export const COMPONENTS: Component[] = ['S', 'G', 'T', 'W'];
export const COMPONENT_LABEL: Record<Component, string> = { S: 'Skill evidence', G: 'Genre experience', T: 'Same-title familiarity', W: 'Workload room' };
export type Weights = Record<Component, number>;
export type Strategy = 'balanced' | 'creative' | 'load' | 'continuity';
export const STRATEGY_LABEL: Record<Strategy, string> = { balanced: 'Balanced', creative: 'Creative fit', load: 'Load balance', continuity: 'Continuity' };
export const STRATEGY_WEIGHTS: Record<Strategy, Weights> = {
  balanced: { S: 45, G: 20, T: 10, W: 25 }, creative: { S: 60, G: 20, T: 10, W: 10 },
  load: { S: 25, G: 10, T: 5, W: 60 }, continuity: { S: 30, G: 15, T: 35, W: 20 },
};

export const TIER_POINTS: Record<Exclude<EvalTier, 'not_observed'>, number> = { D: 20, C: 40, B: 60, A: 80, S: 100 };
export const MIN_COVERAGE = 0.6;

export type SkillWeights = Record<MasteryId, number>;
export type Preset = 'general' | 'action' | 'romance' | 'thriller' | 'comedy' | 'fantasy';
export const PRESET_LABEL: Record<Preset, string> = { general: 'General', action: 'Action', romance: 'Romance', thriller: 'Thriller / Horror', comedy: 'Comedy', fantasy: 'Fantasy' };
const row = (v: number[]) => Object.fromEntries(MASTERY_CRITERIA.map((c, i) => [c.id, v[i]])) as SkillWeights;
export const SKILL_PRESETS: Record<Preset, SkillWeights> = {
  general: row([15, 15, 10, 15, 15, 10, 10, 10]), action: row([10, 15, 10, 20, 20, 5, 10, 10]),
  romance: row([25, 15, 5, 5, 5, 10, 20, 15]), thriller: row([10, 20, 10, 15, 5, 20, 10, 10]),
  comedy: row([15, 25, 15, 5, 15, 5, 10, 10]), fantasy: row([10, 10, 10, 20, 10, 20, 10, 10]),
};
const GENRE_PRESET: Record<string, Preset> = { action: 'action', romance: 'romance', thriller: 'thriller', horror: 'thriller', comedy: 'comedy', fantasy: 'fantasy' };
export type Scope = '' | 'narrative' | 'sfx' | 'music';
export const SCOPES: Record<Exclude<Scope, ''>, { label: string; ids: MasteryId[] }> = {
  narrative: { label: 'Narrative (A1, A2)', ids: ['A1', 'A2'] },
  sfx: { label: 'SFX (B1–B4)', ids: ['B1', 'B2', 'B3', 'B4'] },
  music: { label: 'Music (C1, C2)', ids: ['C1', 'C2'] },
};

// Sum to 100, or null when nothing can be weighted.
export const normalize = <K extends string>(w: Record<K, number>): Record<K, number> | null => {
  const values = Object.values(w) as number[];
  const total = values.reduce((s, v) => s + v, 0);
  if (values.some(v => !Number.isFinite(v) || v < 0) || !total) return null;
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, ((v as number) * 100) / total])) as Record<K, number>;
};

// The mean of the presets the genres point to; General when none is supported.
export const presetsFor = (genres: string[]): Preset[] => {
  const found = [...new Set(genres.map(g => GENRE_PRESET[nameKey(g)] ?? 'general'))];
  return found.length ? found : ['general'];
};
export const skillWeightsFor = (presets: Preset[]) =>
  row(MASTERY_CRITERIA.map(c => presets.reduce((s, p) => s + SKILL_PRESETS[p][c.id], 0) / presets.length));

export interface SkillChoice { preset: Preset | ''; custom: SkillWeights | null; scope: Scope }
// null = skills are not measured for this task (Mix/Master, or nothing chosen for internal and revision work).
export const taskSkillWeights = (task: Task, genres: string[], c: SkillChoice): SkillWeights | null => {
  if (task.stage === 'mix') return null;
  const picked = c.custom ?? (c.preset ? SKILL_PRESETS[c.preset] : null);
  if (task.stage === 'internal') return picked && normalize(picked);
  const base = picked ?? skillWeightsFor(presetsFor(genres));
  if (task.stage !== 'revise' || c.custom) return normalize(base);
  if (!c.scope) return null;
  const ids = SCOPES[c.scope].ids;
  return normalize(row(MASTERY_CRITERIA.map(m => (ids.includes(m.id) ? base[m.id] : 0))));
};

export const ownTitle = (library: Library, task: Task): LibraryTitle | undefined =>
  findTitle(library.titles, task) ?? library.titles.find(t => !!t.namingCode && t.namingCode === task.title.trim());
export const requestedGenres = (library: Library | null, task: Task) => {
  const own = library ? ownTitle(library, task) : undefined;
  const seen = new Map<string, string>();
  for (const g of [...(own?.genreTags ?? []), ...task.genreTags, own?.category === 'Advertising' ? 'Advertising' : '']) if (g) seen.set(nameKey(g), g);
  return [...seen.values()];
};

// ----- request and result -----
export interface MatchRequest {
  board: Board;
  taskId: string;
  today: string; // injected, Asia/Ho_Chi_Minh
  start?: string; // a later start
  horizon?: string; // only for a manual simulation when there is no usable due date
  ignoreBooking?: string; // the booking being edited: left out of load and assigned minutes once
  library: Library | null; // null = not connected
  evaluations: OpsEvaluation[] | null; // null = not available
  strategy: Weights;
  skillWeights: SkillWeights | null; // null = skills are not part of this task
  staleData?: boolean;
  conflictIds?: Set<string>; // bookings that disagree with the Tracker
}

export interface Slot { date: string; minutes: number; free: number; confirmed: boolean }
export interface SkillEvidence { observed: { id: MasteryId; tier: EvalTier; weight: number }[]; missing: MasteryId[]; coverage: number; updatedAt: string }
export interface Candidate {
  person: Person;
  pool: 'editor' | 'engineer';
  group: 'suggested' | 'review' | 'unavailable';
  need: number;
  slots: Slot[];
  covered: number; // minutes the slots hold; below `need` means split support
  finish: string;
  confirmedFree: number;
  capacity: number; // confirmed net capacity in the window
  workingDays: number;
  confirmedDays: number;
  skill: SkillEvidence | null;
  sameTitle: Credit[];
  genreTitles: { genre: string; titles: string[] }[];
  alsoRecorded: Msg[];
  values: Record<Component, number | null>;
  used: Component[];
  score: number | null;
  tied: boolean;
  reasons: Msg[];
  tradeoff: Msg | null;
  problems: Msg[]; // why it is in review or unavailable
  warnings: Msg[];
}
export interface MatchResult {
  blocker: Msg | null;
  start: string;
  end: string;
  need: number;
  title: LibraryTitle | undefined;
  genres: string[];
  conditions: Msg[]; // make every preview conditional
  omitted: Record<Candidate['pool'], Msg[]>;
  candidates: Candidate[];
}

const floor15 = (m: number) => m - (m % 15);
const dates = (from: string, to: string) => {
  const out: string[] = [];
  // shortcut: one year is the widest window looked at.
  for (let d = from; d <= to && out.length < 366; d = addDays(d, 1)) out.push(d);
  return out;
};

const availability = (board: Board, person: Person, window: string[], ignore?: string) => window.map(date => {
  const load = dayLoad(board, person, date, ignore);
  // Only a recorded day counts. A booking on a day nobody confirmed does not make its free time known.
  const recorded = isConfirmed(board.days.find(d => d.memberId === person.id && d.date === date));
  return { date, capacity: load.capacity, free: floor15(load.free), confirmed: recorded || isWeekend(date) };
});

const fill = (days: ReturnType<typeof availability>, need: number): Slot[] => {
  const slots: Slot[] = [];
  let left = need;
  for (const d of days) {
    const minutes = Math.min(left, d.free);
    if (minutes > 0) { slots.push({ date: d.date, minutes, free: d.free, confirmed: d.confirmed }); left -= minutes; }
  }
  return slots;
};
const total = (xs: { minutes: number }[]) => xs.reduce((s, x) => s + x.minutes, 0);

// Would this Creative time leave the engineers too little for the Mix/Master still unbooked?
const mixPressure = (board: Board, today: string, person: Person, slots: Slot[]): { review: boolean; msg: Msg } | null => {
  const open = board.tasks.filter(t => t.stage === 'mix' && remaining(board, t) > 0 && effectiveDue(t) >= today);
  const engineers = board.people.filter(p => !p.excluded && p.eligibleStages.includes('mix'));
  for (const due of [...new Set(open.map(effectiveDue))].sort()) {
    const used = total(slots.filter(s => s.date <= due));
    if (!used) continue;
    const demand = open.filter(t => effectiveDue(t) <= due).reduce((s, t) => s + remaining(board, t), 0);
    const days = engineers.flatMap(p => availability(board, p, dates(today, due)));
    const sum = (xs: typeof days) => xs.reduce((s, d) => s + d.free, 0);
    if (sum(days.filter(d => d.confirmed)) - used >= demand) continue;
    const values = { date: due, hours: hours(demand) };
    return sum(days) - used >= demand
      ? { review: false, msg: ['Mix/Master due {date} ({hours}) relies on engineer days nobody has confirmed', values] }
      : { review: true, msg: ['Would leave too little engineer time for Mix/Master due {date} ({hours})', values] };
  }
  return null;
};

export const workloadRoom = (free: number, need: number, capacity: number) =>
  capacity && free >= need ? Math.min(100, Math.max(0, (100 * (free - need)) / capacity)) : null;

export const fitIndex = (values: Candidate['values'], used: Component[], strategy: Weights) => {
  const sum = used.reduce((s, k) => s + strategy[k], 0);
  return sum ? used.reduce((s, k) => s + strategy[k] * values[k]!, 0) / sum : null;
};

// Scores one group on the same basis. Low skill coverage moves a candidate to review.
// Also used by batch allocation (allocation.ts), so both share one formula.
export const compare = (group: Candidate[], weights: SkillWeights | null, picked: Weights, mixStage: boolean, workloadOnly: boolean): Msg[] => {
  const omitted: Msg[] = [];
  let compared = group;
  // Low skill coverage is reviewed apart, unless nobody has enough: then compare without skills.
  const enough = compared.filter(c => c.skill && c.skill.coverage >= MIN_COVERAGE - 1e-9);
  if (enough.length) {
    for (const c of compared.filter(x => !enough.includes(x))) {
      c.group = 'review';
      c.problems.push(['Skill evidence covers only {percent}% of this task: rate them on the Evaluation page or decide on schedule alone', { percent: Math.round(c.skill!.coverage * 100) }]);
    }
    compared = enough;
    const common = MASTERY_CRITERIA.map(c => c.id).filter(id => compared.every(c => c.skill!.observed.some(o => o.id === id)));
    const weight = common.reduce((s, id) => s + weights![id], 0);
    if (weight >= MIN_COVERAGE * 100 - 1e-9) {
      for (const c of compared) c.values.S = common.reduce((s, id) => s + weights![id] * TIER_POINTS[c.skill!.observed.find(o => o.id === id)!.tier as 'B'], 0) / weight;
      const left = MASTERY_CRITERIA.map(c => c.id).filter(id => weights![id] && !common.includes(id));
      if (left.length) omitted.push(['Skill compared on {used}% of the weight; left out: {ids}', { used: Math.round(weight), ids: left.join(', ') }]);
    } else omitted.push(['Skill left out: the criteria rated for everyone cover under 60%. See each card.']);
  } else if (weights && !mixStage && compared.length) omitted.push(['Skills not measured: nobody here has enough rated criteria. This compares availability and history only.']);

  // Only components everyone being compared has. Genre never applies to engineers.
  const strategy = workloadOnly ? { S: 0, G: 0, T: 0, W: 1 } : picked;
  const used = COMPONENTS.filter(k => strategy[k] > 0 && compared.length && compared.every(c => c.values[k] !== null));
  const engineersOnly = compared.every(c => c.pool === 'engineer');
  for (const k of COMPONENTS) {
    if (strategy[k] > 0 && compared.length && !used.includes(k) && !(k === 'G' && engineersOnly) && k !== 'S') {
      omitted.push(['{name} left out: not known for everyone compared', { name: COMPONENT_LABEL[k] }]);
    }
  }
  for (const c of compared) {
    c.used = used;
    c.score = fitIndex(c.values, used, strategy);
  }
  for (const c of compared) c.tied = c.score !== null && compared.some(o => o !== c && o.score!.toFixed(1) === c.score!.toFixed(1));
  return omitted;
};

const roleFor = (task: Task, c: Credit) => c.role === 'creative' || (c.role === 'sfx_support' && task.kind === 'sfx');

export const match = (r: MatchRequest): MatchResult => {
  const { board, library, today } = r;
  const task = board.tasks.find(t => t.id === r.taskId);
  const start0 = r.start && r.start > today ? r.start : today;
  const empty: MatchResult = {
    blocker: null, start: start0, end: '', need: 0, title: undefined, genres: [], conditions: [], omitted: { editor: [], engineer: [] }, candidates: [],
  };
  if (!task) return { ...empty, blocker: ['This task no longer exists.'] };
  const title = library ? ownTitle(library, task) : undefined;
  const genres = requestedGenres(library, task);
  const need = Math.max(0, task.estimatedMinutes - allocated(board, task.id, r.ignoreBooking));
  const base = { ...empty, need, title, genres };
  if (!(task.estimatedMinutes > 0)) return { ...base, blocker: ['Missing information: no estimate. Add one before matching.'] };
  if (!need) return { ...base, blocker: ['No remaining work to place.'] };

  const conditions: Msg[] = [];
  const due = effectiveDue(task);
  let start = start0, end = due;
  // Mix starts after the last booked Creative day.
  const creative = task.stage === 'mix' ? creativeOf(board, task) : undefined;
  if (creative && !handoffReady(board, task)) {
    const last = board.bookings.filter(b => b.taskId === creative.id && !b.removal).map(b => b.date).sort().pop();
    if (last && addDays(last, 1) > start) start = addDays(last, 1);
    conditions.push(['Creative v{n} is not handed off: hours are a tentative reservation, the final mix cannot start.', { n: creative.version }]);
    if (remaining(board, creative) > 0) conditions.push(['Creative still has {hours} unbooked, so delivery is uncertain.', { hours: hours(remaining(board, creative)) }]);
  }
  if (!due || due < start) {
    if (!r.horizon || r.horizon < start) {
      return { ...base, start, blocker: [due ? 'The due date has passed. Choose a date to simulate through.' : 'Missing information: no due date. Choose a date to simulate through.'] };
    }
    end = r.horizon;
    conditions.push(['Manual simulation through {date}: this is not the task deadline.', { date: end }]);
  }
  if (assetsHold(task)) conditions.push(['Assets are not ready yet.']);
  if (r.staleData) conditions.push(['Tracker data is missing or old, so free time may be overstated.']);

  const window = dates(start, end);
  const credits = library ? liveCredits(library.credits).filter(c => !unverified(c) && c.memberId) : [];
  const titles = new Map((library?.titles ?? []).map(t => [t.id, t]));
  const weights = r.skillWeights && normalize(r.skillWeights);
  const mixStage = task.stage === 'mix';
  const historyApplies = !mixStage && task.stage !== 'internal';

  const candidates: Candidate[] = board.people.filter(p => !p.excluded).map(person => {
    const pool: Candidate['pool'] = person.genrePolicy === 'skip' ? 'engineer' : 'editor';
    const eligible = person.eligibleStages.includes(task.stage);
    const days = availability(board, person, window, r.ignoreBooking);
    const known = days.filter(d => d.confirmed);
    const confirmedFree = known.reduce((s, d) => s + d.free, 0);
    const capacity = known.reduce((s, d) => s + d.capacity, 0);
    const problems: Msg[] = [], warnings: Msg[] = [];
    let group: Candidate['group'] = 'suggested';
    let slots = eligible ? fill(known, need) : [];

    if (!eligible) { group = 'unavailable'; problems.push(['Not set up for this stage']); }
    else if (total(slots) < need) {
      const withUnknown = fill(days, need);
      if (total(withUnknown) >= need) {
        group = 'review'; slots = withUnknown;
        problems.push(['Needs unconfirmed days: only {hours} of {need} is confirmed free', { hours: hours(total(fill(known, need))), need: hours(need) }]);
      } else {
        group = 'unavailable'; slots = withUnknown;
        problems.push(total(withUnknown)
          ? ['Short {hours} before {date}: needs a second person (split support)', { hours: hours(need - total(withUnknown)), date: end }]
          : ['No free time before {date}', { date: end }]);
      }
    }
    // Never suggest a slot the planner itself would refuse.
    if (eligible) {
      const refused = slots.flatMap(s => checkAllocation(board, { bookingId: r.ignoreBooking, taskId: task.id, memberId: person.id, date: s.date, minutes: s.minutes, role: 'primary' }).errors);
      if (refused.length) { group = 'unavailable'; problems.push([refused[0]]); slots = []; }
    }
    if (slots.some(s => s.date === due) && task.scope === 'production') warnings.push(['Uses the due date itself: no day left for review.']);
    const workingDays = days.filter(d => d.capacity > 0 || !d.confirmed).length;
    const confirmedDays = days.filter(d => d.confirmed && d.capacity > 0).length;
    if (eligible && confirmedDays < workingDays) warnings.push(['Availability confirmed for {done} of {total} working days', { done: confirmedDays, total: workingDays }]);
    if (eligible && board.bookings.some(b => b.memberId === person.id && r.conflictIds?.has(b.id) && window.includes(b.date))) {
      problems.push(['A booking in this window disagrees with the Tracker']);
      if (group === 'suggested') group = 'review';
    }
    if (eligible && !mixStage && person.eligibleStages.includes('mix') && slots.length) {
      const p = mixPressure(board, today, person, slots);
      if (p?.review) { problems.push(p.msg); if (group === 'suggested') group = 'review'; }
      else if (p) warnings.push(p.msg);
    }

    // Skill evidence: official ratings only; not observed or absent stays unknown.
    const evaluation = r.evaluations?.find(e => e.email === person.id);
    let skill: SkillEvidence | null = null;
    if (weights && !mixStage) {
      const observed: SkillEvidence['observed'] = [], missing: MasteryId[] = [];
      for (const c of MASTERY_CRITERIA) {
        if (!weights[c.id]) continue;
        const tier = evaluation?.mastery?.[c.id];
        if (tier && tier !== 'not_observed') observed.push({ id: c.id, tier, weight: weights[c.id] });
        else missing.push(c.id);
      }
      skill = { observed, missing, coverage: observed.reduce((s, o) => s + o.weight, 0) / 100, updatedAt: evaluation?.updatedAt ?? '' };
    }

    // History. No confirmed credit at all means unknown, never zero.
    const mine = credits.filter(c => c.memberId === person.id);
    const compatible = mine.filter(c => roleFor(task, c));
    const sameTitle = title ? mine.filter(c => c.titleId === title.id) : [];
    const genreTitles = genres.map(genre => ({
      genre,
      titles: [...new Set(compatible.filter(c => {
        const t = titles.get(c.titleId);
        return t && t.id !== title?.id && [...t.genreTags, t.category].some(g => nameKey(g) === nameKey(genre));
      }).map(c => c.titleId))].map(id => titles.get(id)!.name).sort(),
    }));
    const onlyUnknownRole = (list: Credit[]) => list.length > 0 && list.every(c => !c.role);
    let G: number | null = null, T: number | null = null;
    if (library && historyApplies && mine.length && !onlyUnknownRole(mine)) {
      if (genres.length && pool === 'editor') G = (100 * genreTitles.reduce((s, x) => s + Math.min(1, x.titles.length / 3), 0)) / genres.length;
    }
    if (library && historyApplies && title && mine.length && !onlyUnknownRole(sameTitle)) {
      const same = sameTitle.filter(c => roleFor(task, c));
      T = same.some(c => c.formats.includes(task.kind as Format)) ? 100 : same.length ? 60 : 0;
    }
    const count = (test: (c: Credit) => boolean) => new Set(mine.filter(test).map(c => c.titleId)).size;
    const alsoRecorded: Msg[] = ([
      ['SFX support titles: {count}', count(c => c.role === 'sfx_support')],
      ['Titles with unknown role: {count}', count(c => !c.role)],
      ['Pilot titles: {count}', count(c => c.formats.includes('pilot'))],
      ['Trailer titles: {count}', count(c => c.formats.includes('trailer'))],
      ['Episode titles: {count}', count(c => c.formats.includes('episode'))],
    ] as [string, number][]).filter(([, n]) => n).map(([k, n]) => [k, { count: n }]);

    const W = workloadRoom(confirmedFree, need, capacity);
    return {
      person, pool, group, need, slots, covered: total(slots), finish: total(slots) >= need ? slots[slots.length - 1].date : '',
      confirmedFree, capacity, workingDays, confirmedDays, skill, sameTitle, genreTitles, alsoRecorded,
      values: { S: null, G, T, W }, used: [], score: null, tied: false, reasons: [], tradeoff: null, problems, warnings,
    };
  });

  // Mix, and internal or revision work with no chosen requirements, compare on workload alone.
  const workloadOnly = mixStage || (!weights && (task.stage === 'internal' || task.stage === 'revise'));
  const omitted: MatchResult['omitted'] = { editor: [], engineer: [] };
  for (const pool of ['editor', 'engineer'] as const) {
    omitted[pool] = compare(candidates.filter(c => c.pool === pool && c.group === 'suggested'), weights, r.strategy, mixStage, workloadOnly);
  }

  candidates.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (a.finish || '9999').localeCompare(b.finish || '9999') || a.person.id.localeCompare(b.person.id));
  for (const c of candidates) explain(c, candidates, end, mixStage);
  return { blocker: null, start, end, need, title, genres, conditions, omitted, candidates };
};

const explain = (c: Candidate, all: Candidate[], end: string, mixStage: boolean) => {
  if (c.group === 'unavailable') return;
  c.reasons.push(c.finish && c.confirmedFree >= c.need
    ? ['{free} confirmed free by {date}: {need} needed, {spare} spare', { free: hours(c.confirmedFree), date: end, need: hours(c.need), spare: hours(c.confirmedFree - c.need) }]
    : ['{free} confirmed free by {date}, {need} needed', { free: hours(c.confirmedFree), date: end, need: hours(c.need) }]);
  const unsure = c.slots.some(s => !s.confirmed);
  const genre = [...c.genreTitles].sort((a, b) => b.titles.length - a.titles.length)[0];
  if (unsure) c.reasons.push(['Could finish {date}, only if the unconfirmed days are really free', { date: c.finish }]);
  else if (c.values.T === 100) c.reasons.push(['Recorded work on this title in the same role and format']);
  else if (c.values.T === 60) c.reasons.push(['Recorded work on this title in the same role, another format']);
  else if (genre?.titles.length) c.reasons.push(['{count} other {genre} titles recorded', { count: genre.titles.length, genre: genre.genre }]);
  else if (c.values.S !== null) c.reasons.push(['Skill evidence {value}/100 on the compared criteria', { value: c.values.S.toFixed(1) }]);
  else c.reasons.push(['Can finish on {date}', { date: c.finish }]);

  const weak = c.skill?.observed.filter(o => o.tier === 'D' || o.tier === 'C').sort((a, b) => b.weight - a.weight)[0];
  const earliest = all.filter(x => x.pool === c.pool && x.group === 'suggested').map(x => x.finish).sort()[0];
  c.tradeoff = weak ? ['{id} is rated {tier}', { id: weak.id, tier: weak.tier }]
    : c.skill?.missing.length ? ['No rating yet for {ids}', { ids: c.skill.missing.join(', ') }]
      : c.group === 'suggested' && c.finish > earliest ? ['Finishes later than the earliest option ({date})', { date: earliest }]
        : c.pool === 'engineer' && !mixStage ? ['Uses engineer time that Mix/Master may need']
          : null;
};
