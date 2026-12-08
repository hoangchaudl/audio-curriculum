import { useT } from './language';
import React, { useId, useState } from 'react';
import { card, input, primaryBtn, sectionTitle } from '../components/assessment/ui';
import {
  BASELINE_LABEL, BaselineId, BaselineStatus, EvalTier, HANDOFF_LABEL, HANDOFF_STANDARDS, HandoffId, HandoffStatus,
  MASTERY_CRITERIA, OpsEvaluation, OpsSampleEvaluation, RELIABILITY_CRITERIA, RELIABILITY_LABEL, ReliabilityId, ReliabilityStatus,
  SDPF_LEVEL_LABEL, SdpfLevel, TECHNICAL_BASELINE, TIERS, TIER_GUIDE, TIER_LABEL, emptyEvaluation, sampleStats, suggestedLevel,
} from './model';
import { deleteSampleEvaluation, friendlyError, saveEvaluation, saveSampleEvaluation, useOpsEvaluations, useOpsMembers, useOpsSampleEvaluations } from './data';
import { Banner, fmtDate } from './pages';
import { BASELINE_GUIDE, BASELINE_NOTE, HANDOFF_GUIDE, HANDOFF_NOTE, MASTERY_GUIDE, RELIABILITY_GUIDE, RELIABILITY_NOTE, TierKey } from './sdpfGuide';

const MASTERY_GROUPS = [...new Set(MASTERY_CRITERIA.map(c => c.group))];

// Mastery criterion with the doc's full wording: every tier's meaning is
// visible up front as a radio list, so evaluators compare before choosing.
const TIER_BADGE: Record<string, string> = {
  D: 'bg-red-100 text-red-700', C: 'bg-orange-100 text-orange-700', B: 'bg-yellow-100 text-yellow-800',
  A: 'bg-green-100 text-green-700', S: 'bg-purple-100 text-purple-700', not_observed: 'bg-gray-100 text-gray-600',
};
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
      </div>
    </div>
  );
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

const MemberEditor: React.FC<{ uid: string; email: string; existing?: OpsEvaluation; onSaved: () => void }> = ({ uid, email, existing, onSaved }) => {
  const t = useT();
  const [draft, setDraft] = useState<OpsEvaluation>(existing ?? emptyEvaluation(email));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showGuide, setShowGuide] = useState(false);
  const suggestion = suggestedLevel(draft.mastery, draft.reliability, draft.capstoneCorroborated);

  const save = async () => {
    setBusy(true); setError('');
    try {
      await saveEvaluation(uid, email, {
        mastery: draft.mastery, reliability: draft.reliability, handoff: draft.handoff, baseline: draft.baseline,
        capstoneCorroborated: draft.capstoneCorroborated, level: draft.level || suggestion, notes: draft.notes ?? '',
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
        <h3 className={sectionTitle}>{t('Reliability (gates Senior only)')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(RELIABILITY_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {RELIABILITY_CRITERIA.map(c => (
            <LevelField key={c.id} title={t(c.label)} hint={RELIABILITY_GUIDE[c.id]} value={draft.reliability[c.id] ?? 'not_yet'} onChange={v => setDraft(d => ({ ...d, reliability: { ...d.reliability, [c.id]: v as ReliabilityStatus } }))} options={RELIABILITY_OPTS} />
          ))}
        </div>
      </div>

      <div>
        <h3 className={sectionTitle}>{t('Handoff standards')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(HANDOFF_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {HANDOFF_STANDARDS.map(c => (
            <LevelField key={c.id} badge={c.id} title={t(c.label)} hint={HANDOFF_GUIDE[c.id]} value={draft.handoff[c.id] ?? 'pending'} onChange={v => setDraft(d => ({ ...d, handoff: { ...d.handoff, [c.id]: v as HandoffStatus } }))} options={HANDOFF_OPTS} />
          ))}
        </div>
      </div>

      <div>
        <h3 className={sectionTitle}>{t('Technical baseline')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(BASELINE_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {TECHNICAL_BASELINE.map(c => (
            <LevelField key={c.id} title={t(c.label)} hint={BASELINE_GUIDE[c.id]} value={draft.baseline[c.id] ?? 'not_yet'} onChange={v => setDraft(d => ({ ...d, baseline: { ...d.baseline, [c.id]: v as BaselineStatus } }))} options={BASELINE_OPTS} />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 bg-sky/40 rounded-2xl p-3">
        <span className="text-xs font-bold text-gray-600">{t('Computed suggestion:')}</span>
        <span className="font-bold text-navy">{t(SDPF_LEVEL_LABEL[suggestion])}</span>
        <span className="text-xs text-gray-500">{t('A hint, not a decision - the recorded level below is what counts.')}</span>
      </div>

      <label className="flex flex-col gap-1 text-xs font-semibold text-gray-700 max-w-xs">
        {t('Recorded level')}
        <select value={draft.level} onChange={e => setDraft(d => ({ ...d, level: e.target.value as SdpfLevel }))} className={`${input} !py-2 !text-sm`}>
          {(['', 'below_baseline', 'junior', 'mid1', 'mid2', 'senior'] as SdpfLevel[]).map(l => <option key={l} value={l}>{t(SDPF_LEVEL_LABEL[l])}</option>)}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-xs font-semibold text-gray-700">
        {t('Notes, evidence and development plan')}
        <textarea value={draft.notes ?? ''} onChange={e => setDraft(d => ({ ...d, notes: e.target.value }))} rows={4} maxLength={20000} className={`${input} !h-auto`} />
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy} onClick={save} className={primaryBtn}>{busy ? t('Saving…') : t('Save evaluation')}</button>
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
        <h3 className={sectionTitle}>{t('Reliability (gates Senior only)')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(RELIABILITY_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {RELIABILITY_CRITERIA.map(c => (
            <LevelField key={c.id} title={t(c.label)} hint={RELIABILITY_GUIDE[c.id]} value={draft.reliability[c.id] ?? 'not_yet'} onChange={v => setDraft(d => ({ ...d, reliability: { ...d.reliability, [c.id]: v as ReliabilityStatus } }))} options={RELIABILITY_OPTS} />
          ))}
        </div>
      </div>
      <div>
        <h3 className={sectionTitle}>{t('Handoff standards')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(HANDOFF_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {HANDOFF_STANDARDS.map(c => (
            <LevelField key={c.id} badge={c.id} title={t(c.label)} hint={HANDOFF_GUIDE[c.id]} value={draft.handoff[c.id] ?? 'pending'} onChange={v => setDraft(d => ({ ...d, handoff: { ...d.handoff, [c.id]: v as HandoffStatus } }))} options={HANDOFF_OPTS} />
          ))}
        </div>
      </div>
      <div>
        <h3 className={sectionTitle}>{t('Technical baseline')}</h3>
        <p className="text-xs text-gray-500 mt-1">{t(BASELINE_NOTE)}</p>
        <div className="grid grid-cols-1 gap-3 mt-2">
          {TECHNICAL_BASELINE.map(c => (
            <LevelField key={c.id} title={t(c.label)} hint={BASELINE_GUIDE[c.id]} value={draft.baseline[c.id] ?? 'not_yet'} onChange={v => setDraft(d => ({ ...d, baseline: { ...d.baseline, [c.id]: v as BaselineStatus } }))} options={BASELINE_OPTS} />
          ))}
        </div>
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
const MemberSamples: React.FC<{ uid: string; email: string; samples: { items: OpsSampleEvaluation[]; loaded: boolean; error: string | null } }> = ({ uid, email, samples }) => {
  const t = useT();
  const [openId, setOpenId] = useState(''); // sample id, or 'new'
  const mine = samples.items.filter(s => s.email === email);
  const stats = sampleStats(mine);
  return (
    <div className={`${card} space-y-3 mt-2`}>
      <h3 className={sectionTitle}>{t('Samples')}</h3>
      {samples.error && <Banner tone="error">{t(samples.error)}</Banner>}
      {mine.length > 0 && (
        <div className="bg-sky/40 rounded-2xl p-3 text-xs space-y-2">
          <p className="font-bold text-gray-700">{t('Summary across {count} samples', { count: mine.length })}</p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            {stats.mastery.map(m => (
              <li key={m.id} className="flex justify-between gap-2"><span>{m.id} - {t(m.label)}</span>
                <b>{m.counts.length ? m.counts.map(c => `${c.tier}×${c.n}`).join(' ') : '-'}</b></li>
            ))}
          </ul>
          <p className="text-gray-700"><b>{t('Handoff standards')}:</b> {stats.handoff.map(h => `${h.id} ${h.total ? `${h.pass}/${h.total}` : '-'}`).join(' · ')}</p>
        </div>
      )}
      <ul className="divide-y divide-gray-100">
        {samples.loaded && mine.length === 0 && <li className="py-2 text-sm text-gray-600">{t('No samples rated yet.')}</li>}
        {mine.map(s => (
          <li key={s.id} className="py-2">
            <div className="flex items-center gap-3">
              <button type="button" aria-expanded={openId === s.id} onClick={() => setOpenId(openId === s.id ? '' : s.id)} className="flex-1 flex items-center gap-2 text-left font-bold text-gray-800">
                <span aria-hidden="true" className={`transition-transform ${openId === s.id ? 'rotate-90' : ''}`}>›</span>{s.sample}
              </button>
              <a href={s.link} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-brand hover:underline">{t('Open sample')}</a>
            </div>
            {openId === s.id && <SampleEditor uid={uid} email={email} sample={s} onDone={() => setOpenId('')} />}
          </li>
        ))}
      </ul>
      {openId === 'new'
        ? <SampleEditor uid={uid} email={email} sample={{ id: '', email, sample: '', link: '', mastery: {}, reliability: {}, handoff: {}, baseline: {} }} onDone={() => setOpenId('')} />
        : <button type="button" onClick={() => setOpenId('new')} className={primaryBtn}>{t('Add sample')}</button>}
    </div>
  );
};

// Leadership/admin only (see firestore.rules operationsEvaluations and the
// route guard in OperationsApp.tsx). Rates each active Audio Hub member
// against the Sound Designer Proficiency Framework doc.
export const EvaluationPage: React.FC<{ uid: string }> = ({ uid }) => {
  const t = useT();
  const members = useOpsMembers(true);
  const evaluations = useOpsEvaluations(true);
  const samples = useOpsSampleEvaluations(true);
  const [openEmail, setOpenEmail] = useState('');
  const active = members.items.filter(m => m.active);
  const evalOf = (email: string) => evaluations.items.find(e => e.email === email);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-bold text-2xl text-gray-800">{t('Evaluation')}</h1>
        <p className="text-sm text-gray-600">{t('Rate each Audio Hub member against the Sound Designer Proficiency Framework (SDPF). Visible to leadership, admins and the audio engineer evaluators only - members never see this page.')}</p>
      </header>
      {(members.error || evaluations.error) && <Banner tone="error">{t(members.error || evaluations.error || '')}</Banner>}
      <section className={card}>
        {!members.loaded || !evaluations.loaded ? <p role="status" className="text-sm text-gray-400 font-bold">{t('Loading…')}</p>
          : active.length === 0 ? <p className="text-sm text-gray-600">{t('No active members yet.')}</p>
          : (
          <ul className="divide-y divide-gray-100">
            {active.map(m => {
              const ev = evalOf(m.email);
              const open = openEmail === m.email;
              return (
                <li key={m.email} className="py-3">
                  <button type="button" onClick={() => setOpenEmail(open ? '' : m.email)} aria-expanded={open} className="w-full flex flex-wrap items-center gap-3 text-left">
                    <span className="flex-1 min-w-[12rem]">
                      <p className="font-bold text-gray-800">{m.name || m.email}</p>
                      <p className="text-xs text-gray-500">{m.email}</p>
                    </span>
                    <span className="text-xs text-gray-500 whitespace-nowrap">{t('{count} samples', { count: samples.items.filter(s => s.email === m.email).length })}</span>
                    <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-sky text-navy whitespace-nowrap">{t(SDPF_LEVEL_LABEL[ev?.level || ''])}</span>
                    <span aria-hidden="true" className={`transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
                  </button>
                  {open && <MemberEditor uid={uid} email={m.email} existing={ev} onSaved={() => setOpenEmail('')} />}
                  {open && <MemberSamples uid={uid} email={m.email} samples={samples} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
