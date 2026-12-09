import { useT } from './language';
import React, { useId, useState } from 'react';
import { card, input, primaryBtn, sectionTitle } from '../components/assessment/ui';
import {
  BASELINE_LABEL, BaselineId, BaselineStatus, EvalTier, HANDOFF_LABEL, HANDOFF_STANDARDS, HandoffId, HandoffStatus,
  MASTERY_CRITERIA, OPS_TITLES, OPS_TITLE_LABEL, OpsEvaluation, OpsMember, OpsProducerFeedback, OpsSampleEvaluation, OpsTitle,
  RELIABILITY_CRITERIA, RELIABILITY_LABEL, ReliabilityId, ReliabilityStatus,
  SDPF_LEVEL_LABEL, SdpfLevel, TECHNICAL_BASELINE, TIERS, TIER_BADGE, TIER_GUIDE, TIER_LABEL,
  effectiveBaseline, effectiveHandoff, effectiveMastery, effectiveReliability, emptyEvaluation, levelFromSamples, sampleStats, suggestedLevel,
} from './model';
import { deleteSampleEvaluation, friendlyError, saveEvaluation, saveSampleEvaluation, useOpsEvaluations, useOpsMembers, useOpsProducerFeedback, useOpsSampleEvaluations } from './data';
import { Banner, fmtDate } from './pages';
import { ProducerFeedbackEntries } from './ProducerFeedback';
import { BASELINE_GUIDE, BASELINE_NOTE, HANDOFF_GUIDE, HANDOFF_NOTE, MASTERY_GUIDE, RELIABILITY_GUIDE, RELIABILITY_NOTE, TierKey } from './sdpfGuide';

const MASTERY_GROUPS = [...new Set(MASTERY_CRITERIA.map(c => c.group))];

// Mastery criterion with the doc's full wording: every tier's meaning is
// visible up front as a radio list, so evaluators compare before choosing.
const MasteryField: React.FC<{ c: typeof MASTERY_CRITERIA[number]; value: EvalTier; onChange: (v: EvalTier) => void }> = ({ c, value, onChange }) => {
  const t = useT();
  const name = useId();
  const g = MASTERY_GUIDE[c.id];
  const rows: { tier: EvalTier; text: string }[] = [
    ...(['D', 'C', 'B', 'A', 'S'] as TierKey[]).map(k => ({ tier: k as EvalTier, text: g.tiers[k] })),
    { tier: 'not_observed', text: TIER_GUIDE[0].label },
  ];
  return (
    <div className="rounded-2xl border border-gray-200 bg-white/60 dark:bg-white/5 p-3.5">
      <div className="flex items-center gap-2">
        <span className="bg-navy text-white text-sm font-bold rounded-lg px-2.5 py-0.5">{c.id}</span>
        <h4 className="font-display font-bold text-lg text-gray-800">{t(c.label)}</h4>
      </div>
      <p className="text-sm text-gray-700 mt-1.5">{t(g.summary)}</p>
      {g.note && <p className="text-xs text-gray-500 mt-0.5 italic">{t(g.note)}</p>}
      <div role="radiogroup" aria-label={`${c.id} - ${t(c.label)}`} className="mt-3 space-y-1.5">
        {rows.map(r => (
          <label key={r.tier} className={`flex gap-2.5 items-start rounded-xl px-3 py-2 cursor-pointer border text-sm ${value === r.tier ? 'border-brand bg-brand/10 ring-1 ring-brand' : 'border-gray-200 hover:bg-gray-50'}`}>
            <input type="radio" name={name} checked={value === r.tier} onChange={() => onChange(r.tier)} className="mt-1" />
            <span className={`shrink-0 text-xs font-bold rounded-md px-2 py-0.5 mt-0.5 ${TIER_BADGE[r.tier]}`}>{t(TIER_LABEL[r.tier])}</span>
            <span className="text-gray-700">{t(r.text)}</span>
          </label>
        ))}
      </div>
    </div>
  );
};

const TONE = { bad: 'bg-red-100 text-red-700', mid: 'bg-yellow-100 text-yellow-800', good: 'bg-green-100 text-green-700' };
// Card with the three plain levels visible as radios (Not passed / Sometimes / Passed).
const LevelField: React.FC<{ badge?: string; title: string; hint: string; value: string; onChange: (v: string) => void; options: readonly { value: string; label: string; tone: keyof typeof TONE }[] }> = ({ badge, title, hint, value, onChange, options }) => {
  const t = useT();
  const name = useId();
  return (
    <div className="rounded-2xl border border-gray-200 bg-white/60 dark:bg-white/5 p-3.5">
      <div className="flex items-center gap-2">
        {badge && <span className="bg-navy text-white text-sm font-bold rounded-lg px-2.5 py-0.5">{badge}</span>}
        <h4 className="font-display font-bold text-lg text-gray-800">{title}</h4>
      </div>
      <p className="text-sm text-gray-700 mt-1.5">{t(hint)}</p>
      <div role="radiogroup" aria-label={title} className="mt-3 flex flex-wrap gap-1.5">
        {options.map(o => (
          <label key={o.value} className={`flex items-center gap-2 rounded-xl px-3 py-2 cursor-pointer border text-sm ${value === o.value ? 'border-brand bg-brand/10 ring-1 ring-brand' : 'border-gray-200 hover:bg-gray-50'}`}>
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span className={`text-xs font-bold rounded-md px-2 py-0.5 ${TONE[o.tone]}`}>{t(o.label)}</span>
          </label>
        ))}
        {value ? <button type="button" onClick={() => onChange('')} className="text-xs font-bold text-gray-500 hover:underline px-2">{t('Clear')}</button>
          : <span className="text-xs italic text-gray-400 self-center px-2">{t('Not rated')}</span>}
      </div>
    </div>
  );
};
// Set a key, or drop it when cleared (v === ''): absent means "not rated".
const withKey = <T extends string>(obj: Partial<Record<string, T>>, id: string, v: string) => {
  const next = { ...obj };
  if (v) next[id] = v as T; else delete next[id];
  return next;
};
const opts = <T extends string>(order: readonly T[], labels: Record<T, string>) =>
  order.map((v, i) => ({ value: v, label: labels[v], tone: (['bad', 'mid', 'good'] as const)[i] }));
const RELIABILITY_OPTS = opts(['concern', 'not_yet', 'pass'] as ReliabilityStatus[], RELIABILITY_LABEL);
const HANDOFF_OPTS = opts(['fail', 'pending', 'pass'] as HandoffStatus[], HANDOFF_LABEL);
const BASELINE_OPTS = opts(['not_yet', 'supported', 'independent'] as BaselineStatus[], BASELINE_LABEL);

const TierGuide: React.FC = () => {
  const t = useT();
  return (
  <ul className="bg-white/60 dark:bg-white/5 rounded-xl p-3 text-xs text-gray-600 space-y-1.5">
    {TIER_GUIDE.map(g => <li key={g.tier}><b>{t(TIER_LABEL[g.tier])}:</b> {t(g.label)}</li>)}
  </ul>
  );
};

// Recorded level, or (marked "suggested") the one computed from the samples.
const LevelBadge: React.FC<{ level?: SdpfLevel; auto: SdpfLevel }> = ({ level, auto }) => {
  const t = useT();
  const shown = level || auto;
  return <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-sky text-navy whitespace-nowrap">{t(SDPF_LEVEL_LABEL[shown])}{!level && auto && <span className="font-normal"> · {t('suggested')}</span>}</span>;
};
// One sample's own level, from its own ratings (blank until all 8 criteria are observed).
const sampleLevel = (s: Pick<OpsSampleEvaluation, 'mastery' | 'reliability'>) => suggestedLevel(s.mastery, s.reliability ?? {}, false);
const SampleLevel: React.FC<{ sample: Pick<OpsSampleEvaluation, 'mastery' | 'reliability'> }> = ({ sample }) => {
  const t = useT();
  const l = sampleLevel(sample);
  return <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-sky text-navy whitespace-nowrap">{l ? t(SDPF_LEVEL_LABEL[l]) : t('Needs all 8 criteria')}</span>;
};
const Chip: React.FC<{ className: string; children: React.ReactNode }> = ({ className, children }) => (
  <span className={`text-xs font-bold rounded-md px-2 py-0.5 whitespace-nowrap ${className}`}>{children}</span>
);

// Read-only ratings (overall evaluation or one sample). Unrated items say so.
const RatingsView: React.FC<{ r: Pick<OpsEvaluation, 'mastery' | 'reliability' | 'handoff' | 'baseline'> }> = ({ r }) => {
  const t = useT();
  const row = (key: string, label: string, chip: React.ReactNode) => (
    <li key={key} className="flex items-center justify-between gap-2 text-sm"><span className="text-gray-700">{label}</span>{chip}</li>
  );
  const level = (list: readonly { value: string; label: string; tone: keyof typeof TONE }[], v: string | undefined) => {
    const o = list.find(x => x.value === v);
    return o ? <Chip className={TONE[o.tone]}>{t(o.label)}</Chip> : <span className="text-xs italic text-gray-400">{t('Not rated')}</span>;
  };
  const groups: [string, React.ReactNode[]][] = [
    ['Mastery', MASTERY_CRITERIA.map(c => { const v = r.mastery[c.id] ?? 'not_observed'; return row(c.id, `${c.id} - ${t(c.label)}`, <Chip className={TIER_BADGE[v]}>{t(TIER_LABEL[v])}</Chip>); })],
    ['Reliability', RELIABILITY_CRITERIA.map(c => row(c.id, t(c.label), level(RELIABILITY_OPTS, r.reliability?.[c.id])))],
    ['Handoff standards', HANDOFF_STANDARDS.map(c => row(c.id, `${c.id} - ${t(c.label)}`, level(HANDOFF_OPTS, r.handoff?.[c.id])))],
    ['Technical baseline', TECHNICAL_BASELINE.map(c => row(c.id, t(c.label), level(BASELINE_OPTS, r.baseline?.[c.id])))],
  ];
  return <>{groups.map(([title, rows]) => (
    <div key={title}>
      <h4 className="font-bold text-sm text-gray-800 mb-1">{t(title)}</h4>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">{rows}</ul>
    </div>
  ))}</>;
};

// Saved overall evaluation, read-only. Only admins get the Edit button.
const EvaluationView: React.FC<{ ev: OpsEvaluation; sampleLevel: SdpfLevel; canEdit: boolean; onEdit: () => void }> = ({ ev, sampleLevel, canEdit, onEdit }) => {
  const t = useT();
  return (
    <div className={`${card} space-y-4 mt-2`}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className={`${sectionTitle} flex-1`}>{t('Overall evaluation')}</h3>
        <LevelBadge level={ev.level} auto={sampleLevel} />
        {canEdit && <button type="button" onClick={onEdit} className={primaryBtn}>{t('Edit')}</button>}
      </div>
      <RatingsView r={ev} />
      {ev.notes && <p className="text-sm text-gray-700 whitespace-pre-wrap bg-sky/40 rounded-xl p-3">{ev.notes}</p>}
      {ev.producerNotes && (
        <div>
          <h4 className="font-bold text-sm text-gray-800 mb-1">{t('Producer notes')}</h4>
          <p className="text-sm text-gray-700 whitespace-pre-wrap bg-sky/40 rounded-xl p-3">{ev.producerNotes}</p>
        </div>
      )}
      {ev.updatedAt && <p className="text-xs text-gray-500">{t('Last saved {date}', { date: fmtDate(ev.updatedAt) })}</p>}
    </div>
  );
};

// One saved sample, read-only. Only admins can edit or delete it.
const SampleView: React.FC<{ sample: OpsSampleEvaluation; canEdit: boolean; onEdit: () => void }> = ({ sample, canEdit, onEdit }) => {
  const t = useT();
  return (
    <div className={`${card} space-y-4 mt-2`}>
      <div className="flex flex-wrap items-center gap-3">
        <SampleLevel sample={sample} />
        <span className="flex-1" />
        {canEdit && <button type="button" onClick={onEdit} className={primaryBtn}>{t('Edit')}</button>}
      </div>
      <RatingsView r={{ ...sample, reliability: sample.reliability ?? {}, baseline: sample.baseline ?? {} }} />
      {sample.notes && <p className="text-sm text-gray-700 whitespace-pre-wrap bg-sky/40 rounded-xl p-3">{sample.notes}</p>}
      {sample.updatedAt && <p className="text-xs text-gray-500">{t('Last saved {date}', { date: fmtDate(sample.updatedAt) })}</p>}
    </div>
  );
};

const MemberEditor: React.FC<{ uid: string; email: string; existing?: OpsEvaluation; sampleLevel: SdpfLevel; canPickLevel: boolean; onSaved: () => void; onCancel?: () => void }> = ({ uid, email, existing, sampleLevel, canPickLevel, onSaved, onCancel }) => {
  const t = useT();
  // Level starts at what the samples suggest; the admin can change it.
  const [draft, setDraft] = useState<OpsEvaluation>(() => { const d = existing ?? emptyEvaluation(email); return { ...d, level: d.level || sampleLevel }; });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showGuide, setShowGuide] = useState(false);
  const suggestion = suggestedLevel(draft.mastery, draft.reliability, draft.capstoneCorroborated);

  const save = async () => {
    setBusy(true); setError('');
    try {
      await saveEvaluation(uid, email, {
        mastery: draft.mastery, reliability: draft.reliability, handoff: draft.handoff, baseline: draft.baseline,
        capstoneCorroborated: draft.capstoneCorroborated,
        level: draft.level === sampleLevel && sampleLevel ? '' : draft.level || suggestion, // blank = follow the samples
        notes: draft.notes ?? '', producerNotes: draft.producerNotes ?? '',
      });
      onSaved();
    } catch (err) { setError(friendlyError(err)); } finally { setBusy(false); }
  };

  return (
    <div className={`${card} space-y-5 mt-2`}>
      {error && <Banner tone="error">{t(error)}</Banner>}
      {MASTERY_GROUPS.map(group => (
        <div key={group}>
          <h3 className={sectionTitle}>{t(group)}</h3>
          <div className="grid grid-cols-1 gap-3 mt-2">
            {MASTERY_CRITERIA.filter(c => c.group === group).map(c => (
              <MasteryField key={c.id} c={c} value={draft.mastery[c.id] ?? 'not_observed'} onChange={v => setDraft(d => ({ ...d, mastery: { ...d.mastery, [c.id]: v as EvalTier } }))} />
            ))}
          </div>
        </div>
      ))}
      <div>
        <button type="button" onClick={() => setShowGuide(g => !g)} className="text-xs font-bold text-brand hover:underline">
          {showGuide ? t('Hide tier guide') : t('What does each tier mean?')}
        </button>
        {showGuide && <div className="mt-2"><TierGuide /></div>}
      </div>

      <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
        <input type="checkbox" checked={draft.capstoneCorroborated} onChange={e => setDraft(d => ({ ...d, capstoneCorroborated: e.target.checked }))} />
        {t('An S tier is corroborated by a second sample (Capstone)')}
      </label>

      <div>
        <h3 className={sectionTitle}>{t('Reliability')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(RELIABILITY_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {RELIABILITY_CRITERIA.map(c => (
            <LevelField key={c.id} title={t(c.label)} hint={RELIABILITY_GUIDE[c.id]} value={draft.reliability[c.id] ?? ''} onChange={v => setDraft(d => ({ ...d, reliability: withKey<ReliabilityStatus>(d.reliability, c.id, v) }))} options={RELIABILITY_OPTS} />
          ))}
        </div>
      </div>

      <div>
        <h3 className={sectionTitle}>{t('Handoff standards')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(HANDOFF_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {HANDOFF_STANDARDS.map(c => (
            <LevelField key={c.id} badge={c.id} title={t(c.label)} hint={HANDOFF_GUIDE[c.id]} value={draft.handoff[c.id] ?? ''} onChange={v => setDraft(d => ({ ...d, handoff: withKey<HandoffStatus>(d.handoff, c.id, v) }))} options={HANDOFF_OPTS} />
          ))}
        </div>
      </div>

      <div>
        <h3 className={sectionTitle}>{t('Technical baseline')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(BASELINE_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {TECHNICAL_BASELINE.map(c => (
            <LevelField key={c.id} title={t(c.label)} hint={BASELINE_GUIDE[c.id]} value={draft.baseline[c.id] ?? ''} onChange={v => setDraft(d => ({ ...d, baseline: withKey<BaselineStatus>(d.baseline, c.id, v) }))} options={BASELINE_OPTS} />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 bg-sky/40 rounded-2xl p-3">
        <span className="text-xs font-bold text-gray-600">{t('Computed suggestion:')}</span>
        <span className="font-bold text-navy">{t(SDPF_LEVEL_LABEL[suggestion])}</span>
        <span className="text-xs text-gray-500">{t('A hint, not a decision - the recorded level below is what counts.')}</span>
      </div>

      {canPickLevel && <label className="flex flex-col gap-1 text-xs font-semibold text-gray-700 max-w-xs">
        {t('Recorded level')}
        <select value={draft.level} onChange={e => setDraft(d => ({ ...d, level: e.target.value as SdpfLevel }))} className={`${input} !py-2 !text-sm`}>
          {(['', 'below_baseline', 'junior', 'mid1', 'mid2', 'senior'] as SdpfLevel[]).map(l => <option key={l} value={l}>{t(SDPF_LEVEL_LABEL[l])}</option>)}
        </select>
      </label>}

      <label className="flex flex-col gap-1 text-xs font-semibold text-gray-700">
        {t('Notes, evidence and development plan')}
        <textarea value={draft.notes ?? ''} onChange={e => setDraft(d => ({ ...d, notes: e.target.value }))} rows={4} maxLength={20000} className={`${input} !h-auto`} />
      </label>

      <label className="flex flex-col gap-1 text-xs font-semibold text-gray-700">
        {t('Producer notes')}
        <textarea value={draft.producerNotes ?? ''} onChange={e => setDraft(d => ({ ...d, producerNotes: e.target.value }))} rows={4} maxLength={20000} className={`${input} !h-auto`} />
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy} onClick={save} className={primaryBtn}>{busy ? t('Saving…') : t('Save evaluation')}</button>
        {onCancel && <button type="button" disabled={busy} onClick={onCancel} className="text-sm font-bold text-gray-600 hover:underline">{t('Cancel')}</button>}
        {existing?.updatedAt && <span className="text-xs text-gray-500">{t('Last saved {date}', { date: fmtDate(existing.updatedAt) })}</span>}
      </div>
    </div>
  );
};

// Rates one sample (e.g. "EP 24 Uno") by one sound designer: mastery tiers +
// reliability + handoff + technical baseline + notes (every SDPF criterion).
// Each sample is its own doc.
const SampleEditor: React.FC<{ uid: string; email: string; sample: OpsSampleEvaluation; onDone: () => void }> = ({ uid, email, sample, onDone }) => {
  const t = useT();
  const [draft, setDraft] = useState<OpsSampleEvaluation>({ ...sample, reliability: sample.reliability ?? {}, baseline: sample.baseline ?? {} });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); onDone(); } catch (err) { setError(friendlyError(err)); } finally { setBusy(false); }
  };
  return (
    <div className={`${card} space-y-5 mt-2`}>
      {error && <Banner tone="error">{t(error)}</Banner>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-xs font-semibold text-gray-700">
          {t('Sample name')}
          <input value={draft.sample} maxLength={200} placeholder={t('e.g. EP 24 Uno')} onChange={e => setDraft(d => ({ ...d, sample: e.target.value }))} className={`${input} !py-2 !text-sm`} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-gray-700">
          {t('Sample link')}
          <input type="url" value={draft.link} maxLength={2000} placeholder="https://" onChange={e => setDraft(d => ({ ...d, link: e.target.value }))} className={`${input} !py-2 !text-sm`} />
        </label>
      </div>
      <div>
        <h3 className={sectionTitle}>{t('Mastery (this sample)')}</h3>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {MASTERY_CRITERIA.map(c => (
            <MasteryField key={c.id} c={c} value={draft.mastery[c.id] ?? 'not_observed'} onChange={v => setDraft(d => ({ ...d, mastery: { ...d.mastery, [c.id]: v as EvalTier } }))} />
          ))}
        </div>
      </div>
      <div>
        <h3 className={sectionTitle}>{t('Reliability')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(RELIABILITY_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {RELIABILITY_CRITERIA.map(c => (
            <LevelField key={c.id} title={t(c.label)} hint={RELIABILITY_GUIDE[c.id]} value={draft.reliability[c.id] ?? ''} onChange={v => setDraft(d => ({ ...d, reliability: withKey<ReliabilityStatus>(d.reliability, c.id, v) }))} options={RELIABILITY_OPTS} />
          ))}
        </div>
      </div>
      <div>
        <h3 className={sectionTitle}>{t('Handoff standards')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(HANDOFF_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {HANDOFF_STANDARDS.map(c => (
            <LevelField key={c.id} badge={c.id} title={t(c.label)} hint={HANDOFF_GUIDE[c.id]} value={draft.handoff[c.id] ?? ''} onChange={v => setDraft(d => ({ ...d, handoff: withKey<HandoffStatus>(d.handoff, c.id, v) }))} options={HANDOFF_OPTS} />
          ))}
        </div>
      </div>
      <div>
        <h3 className={sectionTitle}>{t('Technical baseline')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(BASELINE_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {TECHNICAL_BASELINE.map(c => (
            <LevelField key={c.id} title={t(c.label)} hint={BASELINE_GUIDE[c.id]} value={draft.baseline[c.id] ?? ''} onChange={v => setDraft(d => ({ ...d, baseline: withKey<BaselineStatus>(d.baseline, c.id, v) }))} options={BASELINE_OPTS} />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 bg-sky/40 rounded-2xl p-3">
        <span className="text-xs font-bold text-gray-600">{t('Level of this sample:')}</span>
        <SampleLevel sample={draft} />
      </div>
      <label className="flex flex-col gap-1 text-xs font-semibold text-gray-700">
        {t('Notes and evidence')}
        <textarea value={draft.notes ?? ''} onChange={e => setDraft(d => ({ ...d, notes: e.target.value }))} rows={4} maxLength={20000} className={`${input} !h-auto`} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !draft.sample.trim() || !/^https?:\/\/\S+$/i.test(draft.link.trim())} className={primaryBtn}
          onClick={() => run(() => saveSampleEvaluation(uid, sample.id || undefined, { email, sample: draft.sample, link: draft.link.trim(), mastery: draft.mastery, reliability: draft.reliability, handoff: draft.handoff, baseline: draft.baseline, notes: draft.notes ?? '' }))}>
          {busy ? t('Saving…') : t('Save sample evaluation')}
        </button>
        {sample.id && <button type="button" disabled={busy} className="text-xs font-bold text-red-600 hover:underline"
          onClick={() => window.confirm(t('Delete this sample evaluation?')) && run(() => deleteSampleEvaluation(sample.id))}>{t('Delete')}</button>}
        {sample.updatedAt && <span className="text-xs text-gray-500">{t('Last saved {date}', { date: fmtDate(sample.updatedAt) })}</span>}
      </div>
    </div>
  );
};

// Inside an opened member: their rated samples (name + link) and a form to add one.
const MemberSamples: React.FC<{ uid: string; email: string; canEdit: boolean; samples: { items: OpsSampleEvaluation[]; loaded: boolean; error: string | null } }> = ({ uid, email, canEdit, samples }) => {
  const t = useT();
  const [openId, setOpenId] = useState(''); // sample id, or 'new'
  const [editId, setEditId] = useState(''); // sample being edited (admins only)
  const mine = samples.items.filter(s => s.email === email);
  const stats = sampleStats(mine);
  return (
    <div className={`${card} space-y-3 mt-2`}>
      <h3 className={sectionTitle}>{t('Samples')}</h3>
      {samples.error && <Banner tone="error">{t(samples.error)}</Banner>}
      {mine.length > 0 && (
        <div className="bg-sky/40 rounded-2xl p-3 text-sm space-y-3">
          <p className="font-bold text-gray-800">{t('Summary across {count} samples', { count: mine.length })}</p>
          <p className="text-gray-800"><b>{t('Suggested level from samples:')}</b> {t(SDPF_LEVEL_LABEL[levelFromSamples(mine)])}</p>
          <p className="text-xs text-gray-500">{t('Each badge is a tier that was given; ×N means N samples got that tier.')}</p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
            {stats.mastery.map(m => (
              <li key={m.id} className="flex items-center justify-between gap-2"><span className="text-gray-700">{m.id} - {t(m.label)}</span>
                <span className="flex gap-1 flex-wrap justify-end">{m.counts.length
                  ? m.counts.map(c => <Chip key={c.tier} className={TIER_BADGE[c.tier]}>{c.tier}{c.n > 1 ? ` ×${c.n}` : ''}</Chip>)
                  : <span className="text-xs italic text-gray-400">{t('Not rated')}</span>}</span></li>
            ))}
          </ul>
          <div>
            <p className="font-bold text-gray-800 mb-1">{t('Handoff standards')}</p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
              {stats.handoff.map(h => (
                <li key={h.id} className="flex items-center justify-between gap-2"><span className="text-gray-700">{h.id} - {t(h.label)}</span>
                  {h.total ? <Chip className={h.pass === h.total ? TONE.good : h.pass === 0 ? TONE.bad : TONE.mid}>{t('{pass}/{total} passed', { pass: h.pass, total: h.total })}</Chip>
                    : <span className="text-xs italic text-gray-400">{t('Not rated')}</span>}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <ul className="divide-y divide-gray-100">
        {samples.loaded && mine.length === 0 && <li className="py-2 text-sm text-gray-600">{t('No samples rated yet.')}</li>}
        {mine.map(s => (
          <li key={s.id} className="py-2">
            <div className="flex items-center gap-3">
              <button type="button" aria-expanded={openId === s.id} onClick={() => { setOpenId(openId === s.id ? '' : s.id); setEditId(''); }} className="flex-1 flex items-center gap-2 text-left font-bold text-gray-800">
                <span aria-hidden="true" className={`transition-transform ${openId === s.id ? 'rotate-90' : ''}`}>›</span>{s.sample}
              </button>
              <SampleLevel sample={s} />
              <a href={s.link} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-brand hover:underline">{t('Open sample')}</a>
            </div>
            {openId === s.id && (canEdit && editId === s.id
              ? <SampleEditor uid={uid} email={email} sample={s} onDone={() => setEditId('')} />
              : <SampleView sample={s} canEdit={canEdit} onEdit={() => setEditId(s.id)} />)}
          </li>
        ))}
      </ul>
      {openId === 'new'
        ? <SampleEditor uid={uid} email={email} sample={{ id: '', email, sample: '', link: '', mastery: {}, reliability: {}, handoff: {}, baseline: {} }} onDone={() => setOpenId('')} />
        : <button type="button" onClick={() => setOpenId('new')} className={primaryBtn}>{t('Add sample')}</button>}
    </div>
  );
};

// A plain-level cell (Reliability/Handoff/Technical baseline): a colored
// symbol, worst to best, with the full label as a tooltip. 'na' and an
// unrated criterion both show as a neutral dash/dot, never as "bad".
const STATUS_SYMBOL: Record<keyof typeof TONE, string> = { bad: '✕', mid: '●', good: '✓' };
const StatusCell: React.FC<{ value?: string; options: readonly { value: string; label: string; tone: keyof typeof TONE }[] }> = ({ value, options }) => {
  const t = useT();
  const o = options.find(x => x.value === value);
  const label = o ? t(o.label) : value === 'na' ? t('Not applicable') : t('Not rated');
  return (
    <span title={label} className={`inline-block text-xs font-bold rounded-md px-1.5 py-0.5 ${o ? TONE[o.tone] : 'bg-gray-100 text-gray-400'}`}>
      {o ? STATUS_SYMBOL[o.tone] : '–'}
    </span>
  );
};
// A column header rotated upright-to-vertical - short and legible without
// widening the matrix; the full description is still the cell's tooltip.
const VerticalHeader: React.FC<{ children: React.ReactNode; title: string }> = ({ children, title }) => (
  <th className="py-1 px-1 align-bottom" title={title}>
    <span className="inline-block [writing-mode:vertical-rl] rotate-180 whitespace-nowrap text-left">{children}</span>
  </th>
);

// Overview grid: every active member's rating per SDPF criterion (Mastery,
// Reliability, Handoff, Technical baseline), grouped the same way as the
// editor, plus their overall level - the "skill matrix" view of the same
// data as the list below.
const SkillMatrix: React.FC<{
  members: OpsMember[];
  evalOf: (email: string) => OpsEvaluation | undefined;
  samplesOf: (email: string) => OpsSampleEvaluation[];
}> = ({ members, evalOf, samplesOf }) => {
  const t = useT();
  return (
    <div className={`${card} overflow-x-auto`}>
      <h2 className={sectionTitle}>{t('Skill matrix')}</h2>
      <table className="w-full text-sm mt-2 border-collapse">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-gray-400">
            <th />
            {MASTERY_GROUPS.map(g => (
              <th key={g} colSpan={MASTERY_CRITERIA.filter(c => c.group === g).length} className="text-center font-bold pb-0.5">{t(g)}</th>
            ))}
            <th colSpan={RELIABILITY_CRITERIA.length} className="text-center font-bold pb-0.5">{t('Reliability')}</th>
            <th colSpan={HANDOFF_STANDARDS.length} className="text-center font-bold pb-0.5">{t('Handoff standards')}</th>
            <th colSpan={TECHNICAL_BASELINE.length} className="text-center font-bold pb-0.5">{t('Technical baseline')}</th>
            <th />
          </tr>
          <tr className="text-left text-xs text-gray-500">
            <th className="py-1 pr-3 align-bottom">{t('Member')}</th>
            {MASTERY_CRITERIA.map(c => <VerticalHeader key={c.id} title={`${t(c.label)} — ${t(MASTERY_GUIDE[c.id].summary)}`}>{c.id} · {t(c.label)}</VerticalHeader>)}
            {RELIABILITY_CRITERIA.map(c => <VerticalHeader key={c.id} title={`${t(c.label)} — ${t(RELIABILITY_GUIDE[c.id])}`}>{t(c.label)}</VerticalHeader>)}
            {HANDOFF_STANDARDS.map(c => <VerticalHeader key={c.id} title={`${t(c.label)} — ${t(HANDOFF_GUIDE[c.id])}`}>{c.id} · {t(c.label)}</VerticalHeader>)}
            {TECHNICAL_BASELINE.map(c => <VerticalHeader key={c.id} title={`${t(c.label)} — ${t(BASELINE_GUIDE[c.id])}`}>{t(c.label)}</VerticalHeader>)}
            <th className="py-1 pl-3 align-bottom">{t('Level')}</th>
          </tr>
        </thead>
        <tbody>
          {members.map(m => {
            const samples = samplesOf(m.email);
            const ev = evalOf(m.email);
            const mastery = effectiveMastery(ev, samples);
            const reliability = effectiveReliability(ev, samples);
            const handoff = effectiveHandoff(ev, samples);
            const baseline = effectiveBaseline(ev, samples);
            const level = ev?.level || levelFromSamples(samples);
            return (
              <tr key={m.email} className="border-t border-gray-100">
                <td className="py-1.5 pr-3 font-bold text-gray-800 whitespace-nowrap">{m.name || m.email}</td>
                {MASTERY_CRITERIA.map(c => (
                  <td key={c.id} className="py-1.5 px-1 text-center">
                    <span title={t(TIER_LABEL[mastery[c.id]])} className={`inline-block text-xs font-bold rounded-md px-1.5 py-0.5 ${TIER_BADGE[mastery[c.id]]}`}>
                      {mastery[c.id] === 'not_observed' ? '–' : mastery[c.id]}
                    </span>
                  </td>
                ))}
                {RELIABILITY_CRITERIA.map(c => <td key={c.id} className="py-1.5 px-1 text-center"><StatusCell value={reliability[c.id]} options={RELIABILITY_OPTS} /></td>)}
                {HANDOFF_STANDARDS.map(c => <td key={c.id} className="py-1.5 px-1 text-center"><StatusCell value={handoff[c.id]} options={HANDOFF_OPTS} /></td>)}
                {TECHNICAL_BASELINE.map(c => <td key={c.id} className="py-1.5 px-1 text-center"><StatusCell value={baseline[c.id]} options={BASELINE_OPTS} /></td>)}
                <td className="py-1.5 pl-3 whitespace-nowrap"><Chip className="bg-sky text-navy">{t(SDPF_LEVEL_LABEL[level])}</Chip></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

// Read-only: what Story Producers/Leadership wrote for this member, if
// anything - advisory context alongside the official SDPF rating above.
const MemberProducerFeedback: React.FC<{ email: string; feedback: OpsProducerFeedback[] }> = ({ email, feedback }) => {
  const t = useT();
  const mine = feedback.filter(f => f.memberEmail === email);
  if (mine.length === 0) return null;
  return (
    <div className={`${card} space-y-3 mt-2`}>
      <h3 className={sectionTitle}>{t('Producer feedback')}</h3>
      {mine.map(f => <ProducerFeedbackEntries key={f.id} feedback={f} />)}
    </div>
  );
};

// Leadership/admin only (see firestore.rules operationsEvaluations and the
// route guard in OperationsApp.tsx). Rates each active Audio Hub member
// against the Sound Designer Proficiency Framework doc.
export const EvaluationPage: React.FC<{ uid: string; canEdit: boolean }> = ({ uid, canEdit }) => {
  const t = useT();
  const members = useOpsMembers(true);
  const evaluations = useOpsEvaluations(true);
  const samples = useOpsSampleEvaluations(true);
  const producerFeedback = useOpsProducerFeedback(true);
  const [openEmail, setOpenEmail] = useState('');
  const [editing, setEditing] = useState(''); // email whose overall evaluation is being edited
  const [titleFilter, setTitleFilter] = useState<OpsTitle | ''>('');
  const allActive = members.items.filter(m => m.active);
  const active = titleFilter ? allActive.filter(m => m.title === titleFilter) : allActive;
  const autoOf = (email: string) => levelFromSamples(samples.items.filter(s => s.email === email));
  const evalOf = (email: string) => evaluations.items.find(e => e.email === email);
  const levelOf = (email: string) => evalOf(email)?.level || autoOf(email);
  const distribution = (['senior', 'mid2', 'mid1', 'junior', 'below_baseline', ''] as SdpfLevel[])
    .map(level => ({ level, n: active.filter(m => levelOf(m.email) === level).length }))
    .filter(d => d.n > 0);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-bold text-2xl text-gray-800">{t('Evaluation')}</h1>
        <p className="text-sm text-gray-600">{t('Rate each Audio Hub member against the Sound Designer Proficiency Framework (SDPF). Visible to leadership, admins and the audio engineer evaluators only - members never see this page.')}</p>
      </header>
      {(members.error || evaluations.error) && <Banner tone="error">{t(members.error || evaluations.error || '')}</Banner>}
      {members.loaded && allActive.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-bold text-gray-600">{t('Filter by title:')}</span>
          <button type="button" onClick={() => setTitleFilter('')}
            className={`text-xs font-bold rounded-full px-3 py-1 ${!titleFilter ? 'bg-navy text-white' : 'bg-gray-100 text-gray-600'}`}>
            {t('All')} ({allActive.length})
          </button>
          {OPS_TITLES.map(ti => (
            <button key={ti} type="button" onClick={() => setTitleFilter(ti)}
              className={`text-xs font-bold rounded-full px-3 py-1 ${titleFilter === ti ? 'bg-navy text-white' : 'bg-gray-100 text-gray-600'}`}>
              {t(OPS_TITLE_LABEL[ti])} ({allActive.filter(m => m.title === ti).length})
            </button>
          ))}
        </div>
      )}
      {members.loaded && evaluations.loaded && distribution.length > 0 && (
        <div className={`${card} flex flex-wrap items-center gap-2 text-sm`}>
          <span className="font-bold text-gray-800">{t('Levels across {count} active members:', { count: active.length })}</span>
          {distribution.map(d => <Chip key={d.level || 'none'} className="bg-sky text-navy">{t(SDPF_LEVEL_LABEL[d.level])} × {d.n}</Chip>)}
        </div>
      )}
      {members.loaded && evaluations.loaded && samples.loaded && active.length > 0 && (
        <SkillMatrix members={active} evalOf={evalOf} samplesOf={email => samples.items.filter(s => s.email === email)} />
      )}
      <section className={card}>
        {!members.loaded || !evaluations.loaded ? <p role="status" className="text-sm text-gray-400 font-bold">{t('Loading…')}</p>
          : active.length === 0 ? <p className="text-sm text-gray-600">{t(titleFilter ? 'No active members with this title.' : 'No active members yet.')}</p>
          : (
          <ul className="divide-y divide-gray-100">
            {active.map(m => {
              const ev = evalOf(m.email);
              const open = openEmail === m.email;
              return (
                <li key={m.email} className="py-3">
                  <button type="button" onClick={() => { setOpenEmail(open ? '' : m.email); setEditing(''); }} aria-expanded={open} className="w-full flex flex-wrap items-center gap-3 text-left">
                    <span className="flex-1 min-w-[12rem]">
                      <p className="font-bold text-gray-800">{m.name || m.email}</p>
                      <p className="text-xs text-gray-500">{m.email}</p>
                    </span>
                    <span className="text-xs text-gray-500 whitespace-nowrap">{t('{count} samples', { count: samples.items.filter(s => s.email === m.email).length })}</span>
                    <LevelBadge level={ev?.level} auto={autoOf(m.email)} />
                    <span aria-hidden="true" className={`transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
                  </button>
                  {open && (ev && editing !== m.email
                    ? <EvaluationView ev={ev} sampleLevel={autoOf(m.email)} canEdit={canEdit} onEdit={() => setEditing(m.email)} />
                    : <MemberEditor uid={uid} email={m.email} existing={ev} sampleLevel={autoOf(m.email)} canPickLevel={canEdit} onSaved={() => setEditing('')} onCancel={ev ? () => setEditing('') : undefined} />)}
                  {open && <MemberSamples uid={uid} email={m.email} canEdit={canEdit} samples={samples} />}
                  {open && <MemberProducerFeedback email={m.email} feedback={producerFeedback.items} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
