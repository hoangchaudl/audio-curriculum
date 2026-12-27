// Operations workspace data model. Pure (no Firebase), so it's unit-tested.
// Kept apart from the Curriculum types on purpose: Operations access never
// reads or changes the Curriculum Role enum.

export type OpsRole = 'member' | 'leadership' | 'editor' | 'admin';
export type OpsAccess = OpsRole | 'none';

// A member's job function, for filtering the Evaluation page. Separate from
// OpsRole, which is their Audio Hub access level, not what they do.
export type OpsTitle = 'sound_designer' | 'audio_engineer' | 'leadership' | 'story_producer';
export const OPS_TITLES: OpsTitle[] = ['sound_designer', 'audio_engineer', 'leadership', 'story_producer'];
export const OPS_TITLE_LABEL: Record<OpsTitle, string> = {
  sound_designer: 'Sound Designer', audio_engineer: 'Audio Engineer', leadership: 'Audio Lead', story_producer: 'Story Producer',
};

// operationsMembers/{lowercased email}. Admin-managed; see firestore.rules.
export interface OpsMember {
  id: string; // = email
  email: string;
  name?: string;
  role: OpsRole;
  title?: OpsTitle;
  active: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

// ===== Sound Designer Proficiency Framework (SDPF) evaluation =====
// Leadership/admin-only rating of Audio Hub members against the SDPF doc
// (8 Mastery criteria, Reliability, Handoff standards, Technical baseline).
// operationsEvaluations/{lowercased email}; see firestore.rules.
export type EvalTier = 'not_observed' | 'D' | 'C' | 'B' | 'A' | 'S';
export const TIERS: EvalTier[] = ['not_observed', 'D', 'C', 'B', 'A', 'S'];
export const TIER_LABEL: Record<EvalTier, string> = {
  not_observed: 'Not observed', D: 'D - Developing', C: 'C - Cursory', B: 'B - Basic', A: 'A - Advanced', S: 'S - Storytelling',
};
export const TIER_GUIDE: { tier: EvalTier; label: string }[] = [
  { tier: 'not_observed', label: "The sample didn't expose this skill - never scored as D." },
  { tier: 'D', label: 'Contradicts or undermines the story beat, the craft intent, or the handoff.' },
  { tier: 'C', label: 'Covers the obvious case but misses nuance, a reveal or a transition.' },
  { tier: 'B', label: 'Solid, appropriate work that supports the scene without distracting from it.' },
  { tier: 'A', label: 'Deliberate, cohesive craft with a clear, specific identity and no redundant emphasis.' },
  { tier: 'S', label: "A specific, corroborated moment that deepens the viewer's understanding or feeling." },
];
// Shared between the official SDPF ratings and the producer's own advisory tier.
export const TIER_BADGE: Record<EvalTier, string> = {
  D: 'bg-red-100 text-red-700', C: 'bg-orange-100 text-orange-700', B: 'bg-yellow-100 text-yellow-800',
  A: 'bg-green-100 text-green-700', S: 'bg-purple-100 text-purple-700', not_observed: 'bg-gray-100 text-gray-600',
};

export const MASTERY_CRITERIA = [
  { id: 'A1', group: 'Narrative', label: 'Narrative and emotional intent' },
  { id: 'A2', group: 'Narrative', label: 'Pacing, emphasis and restraint' },
  { id: 'B1', group: 'Sound Design', label: 'Sound selection and adaptation' },
  { id: 'B2', group: 'Sound Design', label: 'Layering and designed effects' },
  { id: 'B3', group: 'Sound Design', label: 'Sync and motion support' },
  { id: 'B4', group: 'Sound Design', label: 'Ambience, space and world continuity' },
  { id: 'C1', group: 'Music', label: 'Music selection' },
  { id: 'C2', group: 'Music', label: 'Music editing and continuity' },
] as const;
export type MasteryId = typeof MASTERY_CRITERIA[number]['id'];

export type ReliabilityStatus = 'not_yet' | 'pass' | 'concern';
// Three plain levels; stored values are unchanged (concern / not_yet / pass) so rules and old data keep working.
export const RELIABILITY_LABEL: Record<ReliabilityStatus, string> = { concern: 'Not passed', not_yet: 'Sometimes', pass: 'Passed' };
export const RELIABILITY_CRITERIA = [
  { id: 'consistency', label: 'Consistency' },
  { id: 'problemSolving', label: 'Problem-solving' },
  { id: 'discipline', label: 'Discipline' },
  { id: 'collaboration', label: 'Collaboration' },
  { id: 'influence', label: 'Influence (Senior only)' },
] as const;
export type ReliabilityId = typeof RELIABILITY_CRITERIA[number]['id'];

export type HandoffStatus = 'pending' | 'pass' | 'fail';
export const HANDOFF_LABEL: Record<HandoffStatus, string> = { fail: 'Not passed', pending: 'Sometimes', pass: 'Passed' };
export const HANDOFF_STANDARDS = [
  { id: 'P1', label: 'Dialogue level' },
  { id: 'P2', label: 'Clean edits' },
  { id: 'P3', label: 'Session organization' },
  { id: 'P4', label: 'Complete delivery' },
] as const;
export type HandoffId = typeof HANDOFF_STANDARDS[number]['id'];

export type BaselineStatus = 'not_yet' | 'supported' | 'independent' | 'na';
export const BASELINE_LABEL: Record<BaselineStatus, string> = {
  not_yet: 'Not good yet', supported: 'Sometimes makes mistakes', independent: 'Good', na: 'Not applicable',
};
export const TECHNICAL_BASELINE = [
  { id: 'proTools', label: 'Pro Tools operation' },
  { id: 'dialoguePrep', label: 'Dialogue preparation' },
  { id: 'dialogueLevel', label: 'Dialogue level' },
  { id: 'sfx', label: 'SFX and asset handling' },
  { id: 'musicEditing', label: 'Music editing' },
  { id: 'processing', label: 'Creative processing' },
  { id: 'pictureVersion', label: 'Picture and version control' },
  { id: 'delivery', label: 'Delivery and recovery' },
] as const;
export type BaselineId = typeof TECHNICAL_BASELINE[number]['id'];

export type SdpfLevel = '' | 'below_baseline' | 'junior' | 'mid1' | 'mid2' | 'senior';
export const SDPF_LEVEL_LABEL: Record<SdpfLevel, string> = {
  '': 'Not yet recorded', below_baseline: 'Below Junior', junior: 'Junior', mid1: 'Mid I', mid2: 'Mid II', senior: 'Senior',
};

export interface OpsEvaluation {
  id: string; // = email
  email: string;
  mastery: Partial<Record<MasteryId, EvalTier>>;
  reliability: Partial<Record<ReliabilityId, ReliabilityStatus>>;
  handoff: Partial<Record<HandoffId, HandoffStatus>>;
  baseline: Partial<Record<BaselineId, BaselineStatus>>;
  capstoneCorroborated: boolean;
  level: SdpfLevel;
  notes?: string;
  // Plain-text remarks from production (not part of the SDPF rating itself).
  producerNotes?: string;
  updatedAt?: string;
  updatedBy?: string;
}
export const emptyEvaluation = (email: string): OpsEvaluation => (
  { id: email, email, mastery: {}, reliability: {}, handoff: {}, baseline: {}, capstoneCorroborated: false, level: '' }
);

// One rating of a single sample (name + link, e.g. "EP 24 Uno") by a sound designer.
// operationsSampleEvaluations/{auto id}; leadership/admin only.
export interface OpsSampleEvaluation {
  id: string;
  email: string;
  sample: string;
  link: string;
  mastery: Partial<Record<MasteryId, EvalTier>>;
  reliability: Partial<Record<ReliabilityId, ReliabilityStatus>>;
  handoff: Partial<Record<HandoffId, HandoffStatus>>;
  baseline: Partial<Record<BaselineId, BaselineStatus>>;
  notes?: string;
  updatedAt?: string;
  updatedBy?: string;
}

// Per-designer roll-up of their rated samples: how often each tier was given
// per criterion (not_observed left out) and handoff passes out of those rated.
export const sampleStats = (samples: Pick<OpsSampleEvaluation, 'mastery' | 'handoff'>[]) => ({
  mastery: MASTERY_CRITERIA.map(c => ({
    id: c.id, label: c.label,
    counts: TIERS.filter(t => t !== 'not_observed')
      .map(tier => ({ tier, n: samples.filter(s => s.mastery[c.id] === tier).length })).filter(x => x.n > 0),
  })),
  handoff: HANDOFF_STANDARDS.map(h => {
    const judged = samples.filter(s => s.handoff[h.id] !== undefined);
    return { id: h.id, label: h.label, pass: judged.filter(s => s.handoff[h.id] === 'pass').length, total: judged.length };
  }),
});

const TIER_RANK: Record<EvalTier, number> = { not_observed: -1, D: 0, C: 1, B: 2, A: 3, S: 4 };
export const hasCapstone = (mastery: Partial<Record<MasteryId, EvalTier>>) => MASTERY_CRITERIA.some(c => mastery[c.id] === 'S');
export const reliabilityGatesMet = (reliability: Partial<Record<ReliabilityId, ReliabilityStatus>>) =>
  RELIABILITY_CRITERIA.every(c => reliability[c.id] === 'pass');

// Section 6 (LEVELS): depth (tiers reached) and breadth (count at/above a
// threshold), not an average. A computed hint only - the doc has the final
// level confirmed by a person (debate, a second rating, a challenged result).
export const suggestedLevel = (
  mastery: Partial<Record<MasteryId, EvalTier>>,
  reliability: Partial<Record<ReliabilityId, ReliabilityStatus>>,
  capstoneCorroborated: boolean,
): SdpfLevel => {
  const ranks = MASTERY_CRITERIA.map(c => TIER_RANK[mastery[c.id] ?? 'not_observed']);
  if (ranks.some(r => r === 0)) return 'below_baseline'; // any criterion at D
  if (ranks.some(r => r < 0)) return ''; // not every criterion observed yet
  const atLeast = (min: number) => ranks.filter(r => r >= min).length;
  const base: SdpfLevel = ranks.every(r => r >= 2) && atLeast(3) >= 4 ? 'mid2' : atLeast(2) >= 6 ? 'mid1' : 'junior';
  return base === 'mid2' && capstoneCorroborated && hasCapstone(mastery) && reliabilityGatesMet(reliability) ? 'senior' : base;
};

// Peak tier a criterion was given across a set of samples (SDPF: a level is
// the best work reliably shown, not an average).
const peakTier = (samples: Pick<OpsSampleEvaluation, 'mastery'>[], id: MasteryId): EvalTier =>
  samples.reduce<EvalTier>((best, s) => {
    const t = s.mastery[id] ?? 'not_observed';
    return TIER_RANK[t] > TIER_RANK[best] ? t : best;
  }, 'not_observed');

// Level suggested from a designer's rated samples, so evaluators never pick one.
// A Capstone needs the same criterion at S in two samples; a Reliability gate
// passes only if every sample says Pass.
export const levelFromSamples = (samples: Pick<OpsSampleEvaluation, 'mastery' | 'reliability'>[]): SdpfLevel => {
  if (!samples.length) return '';
  const mastery = Object.fromEntries(MASTERY_CRITERIA.map(c => [c.id, peakTier(samples, c.id)])) as Partial<Record<MasteryId, EvalTier>>;
  const capstone = MASTERY_CRITERIA.some(c => samples.filter(s => s.mastery[c.id] === 'S').length >= 2);
  const reliability: Partial<Record<ReliabilityId, ReliabilityStatus>> = {};
  for (const c of RELIABILITY_CRITERIA) reliability[c.id] = samples.every(s => s.reliability?.[c.id] === 'pass') ? 'pass' : 'not_yet';
  return suggestedLevel(mastery, reliability, capstone);
};

// Per-criterion tier for the skill matrix: the recorded evaluation's rating
// where an admin gave one, else the peak tier from that member's samples.
export const effectiveMastery = (
  ev: Pick<OpsEvaluation, 'mastery'> | undefined,
  samples: Pick<OpsSampleEvaluation, 'mastery'>[],
): Record<MasteryId, EvalTier> =>
  Object.fromEntries(MASTERY_CRITERIA.map(c => [c.id, ev?.mastery[c.id] ?? peakTier(samples, c.id)])) as Record<MasteryId, EvalTier>;

// Worst-to-best order for the three plain-level axes, so the skill matrix can
// take a peak the same way mastery does. 'na' (baseline) is deliberately left
// off the scale - it means the criterion doesn't apply, not a demonstrated level.
const RELIABILITY_ORDER: ReliabilityStatus[] = ['concern', 'not_yet', 'pass'];
const HANDOFF_ORDER: HandoffStatus[] = ['fail', 'pending', 'pass'];
const BASELINE_ORDER: BaselineStatus[] = ['not_yet', 'supported', 'independent'];
const peakStatus = <Id extends string, T extends string>(samples: Partial<Record<Id, T>>[], id: Id, order: readonly T[]): T | undefined =>
  samples.reduce<T | undefined>((best, s) => {
    const v = s[id];
    if (v === undefined || !order.includes(v)) return best;
    return best === undefined || order.indexOf(v) > order.indexOf(best) ? v : best;
  }, undefined);

export const effectiveReliability = (
  ev: Pick<OpsEvaluation, 'reliability'> | undefined,
  samples: Pick<OpsSampleEvaluation, 'reliability'>[],
): Partial<Record<ReliabilityId, ReliabilityStatus>> => Object.fromEntries(RELIABILITY_CRITERIA.map(c =>
  [c.id, ev?.reliability[c.id] ?? peakStatus(samples.map(s => s.reliability ?? {}), c.id, RELIABILITY_ORDER)]));

export const effectiveHandoff = (
  ev: Pick<OpsEvaluation, 'handoff'> | undefined,
  samples: Pick<OpsSampleEvaluation, 'handoff'>[],
): Partial<Record<HandoffId, HandoffStatus>> => Object.fromEntries(HANDOFF_STANDARDS.map(c =>
  [c.id, ev?.handoff[c.id] ?? peakStatus(samples.map(s => s.handoff ?? {}), c.id, HANDOFF_ORDER)]));

export const effectiveBaseline = (
  ev: Pick<OpsEvaluation, 'baseline'> | undefined,
  samples: Pick<OpsSampleEvaluation, 'baseline'>[],
): Partial<Record<BaselineId, BaselineStatus>> => Object.fromEntries(TECHNICAL_BASELINE.map(c =>
  [c.id, ev?.baseline[c.id] ?? peakStatus(samples.map(s => s.baseline ?? {}), c.id, BASELINE_ORDER)]));

// ===== Producer feedback =====
// Evidence-tagged tier + plain-language notes from a Story Producer or
// Leadership about a designer's Mastery criteria. Supplements the audio
// lead's SDPF rating; it never writes to OpsEvaluation.mastery/reliability/
// handoff - the producer's tier is advisory context only, not the record.
// Six criteria get a full entry (tier + comment + evidence); B1 only needs a
// short note (craft-level nuance a non-engineer can't tier). B3 is dropped -
// sync/motion support isn't something a producer can judge either way.
export const PRODUCER_CRITERIA: MasteryId[] = ['A1', 'A2', 'B2', 'B4', 'C1', 'C2'];
export const PRODUCER_LIGHT_CRITERIA: MasteryId[] = ['B1'];
export const PRODUCER_QUESTION: Record<MasteryId, string> = {
  A1: 'Does the story beat and the character’s emotion land for the audience?',
  A2: 'Does the pacing - the build-up and the impact moment - feel right?',
  B1: 'Do the sound choices fit the scene? (short note)',
  B2: 'Does the impact/action land with enough weight?',
  B3: 'Short note only, if anything stands out.',
  B4: 'Is the world (space, ambience) consistent and does it feel right?',
  C1: 'Does the music’s tone, mood and identity fit the title?',
  C2: 'Does the music build and pay off with the scene?',
};
export interface ProducerFeedbackEntry {
  tier: EvalTier; // same D/C/B/A/S/not_observed scale the audio engineer rates with; advisory, never merged into the official evaluation
  comment: string;
  evidence: string; // e.g. "Ep 3 @ 12:34" - required whenever a comment is given and tier isn't 'not_observed'
}
export const emptyProducerEntry: ProducerFeedbackEntry = { tier: 'not_observed', comment: '', evidence: '' };
// A comment needs evidence to be usable (Section: Evidence-Based) unless the tier is Not observed.
export const producerEntryValid = (e: ProducerFeedbackEntry) => e.tier === 'not_observed' || e.comment.trim() === '' || e.evidence.trim() !== '';

// operationsProducerFeedback/{producerEmail}__{memberEmail}; see firestore.rules.
export interface OpsProducerFeedback {
  id: string;
  producerEmail: string;
  memberEmail: string;
  criteria: Partial<Record<MasteryId, ProducerFeedbackEntry>>; // keys: PRODUCER_CRITERIA
  light: Partial<Record<MasteryId, string>>; // keys: PRODUCER_LIGHT_CRITERIA
  updatedAt?: string;
  updatedBy?: string;
}
// Story Producers and Leadership give plain-language feedback; separate from
// OpsRole (access level), which an evaluator title holder may or may not have.
export const canGiveProducerFeedback = (title: OpsTitle | undefined) => title === 'story_producer' || title === 'leadership';

export type ContentType = 'sop' | 'checklist' | 'schedule' | 'resource' | 'workshop' | 'naming';
export type ContentStatus = 'draft' | 'published' | 'archived';
export interface OpsLink { label: string; url: string }

// operationsContent/{id}: one model for every section, told apart by type.
export interface OpsLogin { username: string; password: string }
export const loginsOf = (c?: { logins?: OpsLogin[]; username?: string; password?: string }): OpsLogin[] =>
  c?.logins?.length ? c.logins : c?.username || c?.password ? [{ username: c.username ?? '', password: c.password ?? '' }] : [];

export interface OpsContent {
  id: string;
  type: ContentType;
  status: ContentStatus;
  title: string;
  namingCode?: string;
  namingPattern?: string;
  assignees?: string; // One email per line; title assignment, not access control.
  summary?: string;
  body: string; // Markdown
  category?: string;
  workflows?: string[];
  owner?: string;
  effectiveDate?: string; // YYYY-MM-DD
  links?: OpsLink[];
  items?: string[]; // checklist steps
  // Shared logins for a Tools resource. Plain text: anyone who can read the document can read them.
  logins?: OpsLogin[];
  // The single login saved before `logins` existed; read through loginsOf.
  username?: string;
  password?: string;
  // Client-only: true when the document lives in operationsLeadership (leadership and admins only).
  restricted?: boolean;
  // A draft that will replace this published document when an admin publishes it.
  revisionOf?: string;
  createdBy: string;
  createdAt?: string;
  updatedBy: string;
  updatedAt?: string;
  publishedBy?: string;
  publishedAt?: string;
}

export const WORKFLOWS = ['Shared', 'WEBTOON', 'Audible'];
export const CHECKLIST_KINDS = ['Handoff', 'Delivery'];
export const RESOURCE_KINDS = ['Session templates', 'Reference', 'Shared folders', 'Tools'];
// Display only: saved documents already hold the RESOURCE_KINDS value.
export const categoryLabel = (c: string) => (c === 'Session templates' ? 'Session Template' : c);

export const SECTIONS: Record<ContentType, { path: string; label: string; singular: string; blurb: string }> = {
  sop: { path: 'sops', label: 'SOPs & Standards', singular: 'SOP', blurb: 'Standard operating procedures and quality standards.' },
  checklist: { path: 'checklists', label: 'Handoff & QC', singular: 'Checklist', blurb: 'Checklist templates for handoffs and deliveries.' },
  schedule: { path: 'schedule', label: 'Schedule', singular: 'Schedule Link', blurb: 'Links to the production schedules the team already uses.' },
  workshop: { path: 'workshops', label: 'Workshops', singular: 'Workshop', blurb: 'Team workshops with embedded YouTube videos.' },
  naming: { path: 'titles', label: 'Title Assignments', singular: 'Title Assignment', blurb: 'Assign titles and configure filename patterns for the Naming Builder.' },
  resource: { path: 'resources', label: 'Resources & Templates', singular: 'Resource', blurb: 'Session templates, reference material, shared folders and tools.' },
};
// Sections members don't get in the menu, Home or by URL. Presentation only: firestore.rules still lets them
// read published documents (the Naming Builder needs title assignments).
// A Story Producer with plain member access gets SOPs and Evaluation only.
export const isProducerView = (a: OpsAccess, title?: OpsTitle) => a === 'member' && title === 'story_producer';
export const canSeeSection = (a: OpsAccess, type: ContentType, title?: OpsTitle) =>
  isProducerView(a, title) ? type === 'sop' : a !== 'member' || !['workshop', 'naming', 'schedule'].includes(type);
// Sound designers and audio engineers get no Training Program link. Presentation only.
export const isCraftTitle = (title?: OpsTitle) => title === 'sound_designer' || title === 'audio_engineer';
// The Resource Planner is the Audio Lead's alone for now. Menu and URL only: firestore.rules is unchanged.
export const canSeePlanner = (email: string) => email === 'chau@story.co'
  // The demo account of `npm run preview:planner`; no build or real project has this flag.
  || (import.meta.env?.VITE_FIREBASE_EMULATORS === 'true' && email === 'planner@preview.test');
// Left out of the menu and Home for everyone. Their pages still open by URL, and the data stays
// (the Naming Builder reads title assignments). Remove a type here to bring it back.
export const HIDDEN_SECTIONS: ContentType[] = ['schedule', 'workshop', 'naming'];
export const TYPE_BY_PATH = Object.fromEntries(Object.entries(SECTIONS).map(([t, s]) => [s.path, t])) as Record<string, ContentType>;

// Mirrors firestore.rules opsRoleIs(): Curriculum admins administer
// Operations; everyone else needs an active membership with a valid role.
// Verified email is required because memberships are keyed by email.
// No Training Program profile is needed: Hub-only people sign in with Google.
export const opsAccessFor = (curriculumRole: string | undefined, member: Partial<OpsMember> | null): OpsAccess => {
  if (curriculumRole === 'admin') return 'admin';
  if (!member || member.active !== true) return 'none';
  return member.role === 'member' || member.role === 'leadership' || member.role === 'editor' || member.role === 'admin' ? member.role : 'none';
};
// Leadership/admins plus the audio engineers who evaluate samples. Keep in
// step with isOpsEvaluator() in firestore.rules.
export const EVALUATOR_EMAILS = ['tuxedo@story.co', 'duyly@story.co'];
export const canEvaluate = (a: OpsAccess, email: string) => canSeeLeadership(a) || (a !== 'none' && EVALUATOR_EMAILS.includes(email.toLowerCase()));
export const canEdit = (a: OpsAccess) => a === 'editor' || a === 'admin';
// Leadership-only documents: read by leadership, authored and managed by admins only.
export const canSeeLeadership = (a: OpsAccess) => a === 'leadership' || a === 'admin';

// Links are typed one per line as "Label | https://..." (or a bare URL).
// Only http(s) links are kept, so a stored link can never run script.
export const isHttpUrl = (s: string) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(s.trim());
// A Miro board/frame link ("Copy link to frame" keeps ?moveToWidget=) as its view-only
// live-embed URL, so only that frame shows. Anything else (or another host) gives ''.
export const miroEmbedUrl = (url: string): string => {
  try {
    const u = new URL(url.trim());
    const id = /^\/app\/(?:board|live-embed)\/([^/]+)/.exec(u.pathname)?.[1];
    if (u.protocol !== 'https:' || !/^(www\.)?miro\.com$/.test(u.hostname) || !id) return '';
    const e = new URL(`https://miro.com/app/live-embed/${id}/`);
    const frame = u.searchParams.get('moveToWidget') ?? u.searchParams.get('focusWidget');
    if (frame) e.searchParams.set('moveToWidget', frame);
    e.searchParams.set('embedMode', 'view_only_without_ui');
    return e.toString();
  } catch { return ''; }
};
// A Google Sheets link as its embeddable /preview URL (keeps ?gid= so the tab shows).
// Sheet must be shared "anyone with the link"; otherwise Google shows a sign-in inside the frame.
export const sheetsEmbedUrl = (url: string): string => {
  try {
    const u = new URL(url.trim());
    const id = /^\/spreadsheets\/d\/([\w-]+)/.exec(u.pathname)?.[1];
    if (u.protocol !== 'https:' || u.hostname !== 'docs.google.com' || !id) return '';
    const e = new URL(`https://docs.google.com/spreadsheets/d/${id}/preview`);
    const gid = /gid=(\d+)/.exec(u.search + u.hash)?.[1];
    if (gid) e.searchParams.set('gid', gid);
    return e.toString();
  } catch { return ''; }
};
// A Google Drive single-file share link ("Anyone with the link" view access)
// as its direct-download URL, so clicking it downloads the file instead of
// opening Drive's preview page. Folder links, and anything else, give ''.
export const driveDownloadUrl = (url: string): string => {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'https:' || !/^(www\.)?drive\.google\.com$/.test(u.hostname)) return '';
    const id = /^\/file\/d\/([^/]+)/.exec(u.pathname)?.[1] ?? u.searchParams.get('id');
    return id ? `https://drive.google.com/uc?export=download&id=${id}` : '';
  } catch { return ''; }
};
export const parseLinks = (text: string): { links: OpsLink[]; bad: string[] } => {
  const links: OpsLink[] = [];
  const bad: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const bar = line.lastIndexOf('|');
    const url = (bar >= 0 ? line.slice(bar + 1) : line).trim();
    const label = (bar >= 0 ? line.slice(0, bar) : '').trim() || url;
    if (isHttpUrl(url)) links.push({ label: label.slice(0, 200), url });
    else bad.push(line);
  }
  return { links, bad };
};
export const linksToText = (links: OpsLink[] = []) => links.map(l => (l.label && l.label !== l.url ? `${l.label} | ${l.url}` : l.url)).join('\n');
export const parseItems = (text: string) => text.split('\n').map(s => s.trim()).filter(Boolean);

export interface Draft {
  title: string; summary: string; body: string; category: string; workflows: string[];
  owner: string; effectiveDate: string; linksText: string; itemsText: string;
  namingCode?: string; namingPattern?: string; assignees?: string;
  logins?: OpsLogin[];
}

// Form validation; mirrors the size limits in firestore.rules.

export const validateDraft = (type: ContentType, d: Draft): string[] => {
  const errors: string[] = [];
  if (!d.title.trim()) errors.push('Add a title.');
  if (d.title.length > 200) errors.push('Keep the title under 200 characters.');
  if (d.summary.length > 500) errors.push('Keep the summary under 500 characters.');
  if (d.body.length > 100000) errors.push('The content is too long.');
  if (d.effectiveDate && !/^\d{4}-\d{2}-\d{2}$/.test(d.effectiveDate)) errors.push('Effective date must be a date.');
  const { links, bad } = parseLinks(d.linksText);
  if (bad.length) errors.push(`These links need a full http(s) address: ${bad.join(', ')}`);
  if (links.length > 50) errors.push('Use 50 links or fewer.');
  const items = parseItems(d.itemsText);
  if (type === 'checklist' && items.length === 0) errors.push('Add at least one checklist item.');
  if ((d.logins ?? []).length > 10) errors.push('Use 10 logins or fewer.');
  if ((d.logins ?? []).some(l => l.username.length > 200 || l.password.length > 200)) errors.push('Keep the login and password under 200 characters.');
  if (items.length > 200 || items.some(i => i.length > 500)) errors.push('Use up to 200 checklist items of 500 characters each.');
  if ((type === 'schedule' || type === 'resource') && links.length === 0) errors.push('Add at least one link.');
  if (type === 'workshop' && !links.some(l => workshopVideoId(l.url))) errors.push('Add at least one valid YouTube video link.');
  if (type === 'naming') {
    if (!safeFilenamePart(d.namingCode ?? '')) errors.push('Add a filename-safe title code.');
    if (!validNamingPattern(d.namingPattern ?? '')) errors.push('Add a filename pattern using placeholders such as {title} and {episode}.');
    const emails = assignedEmails(d.assignees ?? '');
    if (!emails.length || (d.assignees ?? '').length > 5000 || emails.some(e => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) errors.push('Add valid assignee emails, one per line (up to 5000 characters).');
  }
  return errors;
};

// The content fields a save writes (authorship/status are added by the caller).
export const draftFields = (type: ContentType, d: Draft) => {
  const fields: Record<string, unknown> = {
    type, title: d.title.trim(), summary: d.summary.trim(), body: d.body,
    category: d.category.trim(), workflows: d.workflows, owner: d.owner.trim(),
    effectiveDate: d.effectiveDate, links: parseLinks(d.linksText).links,
    ...(type === 'naming' ? { namingCode: d.namingCode?.trim() ?? '', namingPattern: d.namingPattern?.trim() ?? '', assignees: assignedEmails(d.assignees ?? '').join('\n') } : {}),
    items: type === 'checklist' ? parseItems(d.itemsText) : [],
    // Always written for resources, so leaving the Tools category clears the saved login.
    ...(type === 'resource' ? {
      logins: d.category === 'Tools' ? (d.logins ?? []).map(l => ({ username: l.username.trim(), password: l.password })).filter(l => l.username || l.password) : [],
      username: '', password: '',
    } : {}),
  };
  return fields;
};

export const draftOf = (c?: OpsContent): Draft => ({
  title: c?.title ?? '', summary: c?.summary ?? '', body: c?.body ?? '', category: c?.category ?? '',
  workflows: c?.workflows ?? [], owner: c?.owner ?? '', effectiveDate: c?.effectiveDate ?? '',
  namingCode: c?.namingCode ?? '', namingPattern: c?.namingPattern ?? '', assignees: c?.assignees ?? '',
  logins: loginsOf(c),
  linksText: linksToText(c?.links), itemsText: (c?.items ?? []).join('\n'),
});

export const byUpdatedDesc = (a: OpsContent, b: OpsContent) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');

export const matchesFilters = (c: OpsContent, f: { q: string; category: string; workflow: string; status: string }) =>
  (!f.q || c.title.toLowerCase().includes(f.q.toLowerCase())) &&
  (!f.category || c.category === f.category) &&
  (!f.workflow || (c.workflows ?? []).includes(f.workflow)) &&
  (!f.status || c.status === f.status);

// Readable address for an item: "Pro Tools Session Handoff Checklist" -> "pro-tools-session-handoff".
export const slugOf = (title: string) => title.replace(/^\[audio\]/i, '').replace(/đ/gi, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').replace(/-(checklist|sop)$/, '');

// The slug is used only while it names exactly one item of the type; revision
// drafts share their original's title, so they (and duplicates) keep the id.
export const itemKey = (c: OpsContent, items: OpsContent[]) => {
  const slug = slugOf(c.title);
  const unique = !c.revisionOf && !items.some(x => x.id !== c.id && !x.revisionOf && x.type === c.type && slugOf(x.title) === slug);
  return slug && unique ? slug : c.id;
};

// Ids first, so links shared before slugs existed keep working.
export const findItem = (items: OpsContent[], type: ContentType, key: string) =>
  items.find(x => x.id === key) ?? items.find(x => x.type === type && itemKey(x, items) === key);

// Hash routes: #/, #/handoff/<tab>/<guideline section>, #/sops, #/sops/<id>, #/edit/<id>, #/new/<type>, #/access, #/evaluation, #/planner.
// A checklist id, 'guidelines' or 'edit'; the page falls back to the first checklist.
export type HandoffTab = string;
const GUIDE_SECTIONS = ['return-to-sd', 'return-to-ae', 'general'] as const;
export type Route =
  | { page: 'handoff'; tab: HandoffTab; section?: typeof GUIDE_SECTIONS[number] }
  | { page: 'home' } | { page: 'access' } | { page: 'naming' } | { page: 'evaluation' } | { page: 'planner' } | { page: 'library' }
  | { page: 'list'; type: ContentType }
  | { page: 'detail'; type: ContentType; id: string }
  | { page: 'edit'; id: string }
  | { page: 'new'; type: ContentType };
export const parseRoute = (hash: string): Route => {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'naming') return { page: 'naming' };
  if (parts[0] === 'planner') return { page: 'planner' };
  if (parts[0] === 'handoff') return {
    page: 'handoff', tab: parts[1] ?? '',
    section: parts[1] === 'guidelines' ? GUIDE_SECTIONS.find(s => s === parts[2]) : undefined,
  };
  if (parts[0] === 'library') return { page: 'library' };
  if (parts[0] === 'access') return { page: 'access' };
  // "producer-feedback" is kept as an alias so an old bookmark still lands somewhere useful.
  if (parts[0] === 'evaluation' || parts[0] === 'producer-feedback') return { page: 'evaluation' };
  if (parts[0] === 'edit' && parts[1]) return { page: 'edit', id: parts[1] };
  if (parts[0] === 'new' && parts[1] && parts[1] in SECTIONS) return { page: 'new', type: parts[1] as ContentType };
  const type = TYPE_BY_PATH[parts[0]];
  if (type) return parts[1] ? { page: 'detail', type, id: parts[1] } : { page: 'list', type };
  return { page: 'home' };
};

// Only allow genuine YouTube hosts and video IDs in embedded content.
export const workshopVideoId = (value: string): string | null => {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol)) return null;
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'].includes(url.hostname)) return null;
    const id = url.hostname === 'youtu.be' ? url.pathname.slice(1)
      : url.pathname === '/watch' ? url.searchParams.get('v')
      : url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)$/)?.[1];
    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  } catch { return null; }
};

export const assignedEmails = (text: string) => [...new Set(text.split('\n').map(e => e.trim().toLowerCase()).filter(Boolean))];
export const namingTokens = (pattern: string) => [...new Set(Array.from(pattern.matchAll(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g), m => m[1]))];
export const safeFilenamePart = (value: string, maxLength = 100) => !!value.trim() && value.length <= maxLength && !/[<>:"/\\|?*\x00-\x1f{}]/.test(value) && !/[. ]$/.test(value) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value);
export const validNamingPattern = (pattern: string) => pattern.length <= 200 && namingTokens(pattern).length > 0 && safeFilenamePart(pattern.replace(/\{[a-zA-Z][a-zA-Z0-9_]*\}/g, 'x'), 200);
export const buildFilename = (pattern: string, values: Record<string, string>): string | null => {
  if (!validNamingPattern(pattern) || namingTokens(pattern).some(k => !Object.hasOwn(values, k) || typeof values[k] !== 'string' || !safeFilenamePart(values[k]))) return null;
  const result = pattern.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (_, key: string) => values[key].trim());
  return safeFilenamePart(result, 240) ? result : null;
};

// AU file naming (specs "Yêu cầu đối với tệp AU" + "Animator Naming & Folder convention"):
// <Product>_<Story>[_<Lang>]_AU[_MIX]_v<N>[_<Note>]_<Signature>
// Product = Type(Ep|Sn|Dm) [Kind A-Z] Order, Extra only after Ep (-Ex[Kind]Order), optional Variant (-a). Sn needs a Kind.
const PRODUCT = /^(?:Ep[A-Z]{0,2}[1-9]\d*(?:-Ex[A-Z]{0,2}[1-9]\d*)?|Sn[A-Z]{1,2}[1-9]\d*|Dm[A-Z]{0,2}[1-9]\d*)(?:-[a-z]{1,2})?$/;
export type ProductType = 'Ep' | 'Ex' | 'Sn' | 'Dm'; // Ex = Extra of an episode
export interface ProductParts { type: ProductType; episode: string; kind: string; order: string; variant: string }
export const productOf = (p: ProductParts) =>
  (p.type === 'Ex' ? `Ep${p.episode}-Ex` : p.type) + p.kind + p.order + (p.variant ? `-${p.variant}` : '');
export const STEMS = ['DX', 'MX', 'FX', 'ME'] as const; // dialogue, music, effects, music + effects (M&E)
// With stem set: <Product>_<Title>[_lang]_<Stem>_<signature>, no AU, MIX or version (stems ship once the episode is final).
export interface AuInput { product: string; story: string; lang: string; mix: boolean; version: string; note: string; signature: string; stem?: string }
export const auSignature = (email: string) => email.split('@')[0].toLowerCase().replace(/\./g, '-');
export function buildAuFilename(i: AuInput): { name: string | null; errors: string[] } {
  const sig = i.signature, errors: string[] = [];
  if (!PRODUCT.test(i.product)) errors.push('Product must look like Ep31, Ep5-ExA1, SnA1 or Ep1-z (Sn needs a Kind letter; no leading zeros).');
  if (!/^[A-Z]{4}$/.test(i.story)) errors.push('Title code must be 4 capital letters.');
  if (i.lang && !/^[a-z]{2}(-[A-Z]{2}|-\d{3})?$/.test(i.lang)) errors.push('Language must be lowercase like en or es-MX.');
  if (i.stem && !(STEMS as readonly string[]).includes(i.stem)) errors.push('Stem must be DX, MX, FX or ME.');
  if (!i.stem && !/^[1-9]\d*$/.test(i.version)) errors.push('Version is a whole number without leading zeros, for example 6.');
  if (!i.stem && i.note && (!/^[A-Za-z0-9-]{1,20}$/.test(i.note) || /^(v\d+|p\d+(-\d+)?|final|new)$/i.test(i.note))) errors.push('Note: Latin letters, digits and - only, up to 20 characters, and not like a version (v2), a range (p12) or final/new.');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(sig)) errors.push('Signature is lowercase letters and digits, joined by - (for example nguyen-van-a).');
  if (errors.length) return { name: null, errors };
  if (i.stem) return { name: [i.product, i.story, i.lang, i.stem, sig].filter(Boolean).join('_'), errors };
  return { name: [i.product, i.story, i.lang, 'AU', i.mix ? 'MIX' : '', `v${i.version}`, i.note, sig].filter(Boolean).join('_'), errors };
}
