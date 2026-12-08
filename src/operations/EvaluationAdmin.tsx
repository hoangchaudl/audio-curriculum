import { useT } from './language';
import React, { useState } from 'react';
import { card, input, primaryBtn, sectionTitle } from '../components/assessment/ui';
import {
  BASELINE_LABEL, BaselineId, BaselineStatus, EvalTier, HANDOFF_LABEL, HANDOFF_STANDARDS, HandoffId, HandoffStatus,
  MASTERY_CRITERIA, OpsEvaluation, RELIABILITY_CRITERIA, RELIABILITY_LABEL, ReliabilityId, ReliabilityStatus,
  SDPF_LEVEL_LABEL, SdpfLevel, TECHNICAL_BASELINE, TIERS, TIER_GUIDE, TIER_LABEL, emptyEvaluation, suggestedLevel,
} from './model';
import { friendlyError, saveEvaluation, useOpsEvaluations, useOpsMembers } from './data';
import { Banner, fmtDate } from './pages';

const MASTERY_GROUPS = [...new Set(MASTERY_CRITERIA.map(c => c.group))];

const Select: React.FC<{ label: string; value: string; onChange: (v: string) => void; options: readonly { value: string; label: string }[] }> = ({ label, value, onChange, options }) => {
  const t = useT();
  return (
  <label className="flex flex-col gap-1 text-xs font-semibold text-gray-700">
    {label}
    <select value={value} onChange={e => onChange(e.target.value)} className={`${input} !py-2 !text-sm`}>
      {options.map(o => <option key={o.value} value={o.value}>{t(o.label)}</option>)}
    </select>
  </label>
  );
};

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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
            {MASTERY_CRITERIA.filter(c => c.group === group).map(c => (
              <Select key={c.id} label={`${c.id} - ${t(c.label)}`} value={draft.mastery[c.id] ?? 'not_observed'}
                onChange={v => setDraft(d => ({ ...d, mastery: { ...d.mastery, [c.id]: v as EvalTier } }))}
                options={TIERS.map(tier => ({ value: tier, label: TIER_LABEL[tier] }))} />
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
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
          {RELIABILITY_CRITERIA.map(c => (
            <Select key={c.id} label={t(c.label)} value={draft.reliability[c.id] ?? 'not_yet'}
              onChange={v => setDraft(d => ({ ...d, reliability: { ...d.reliability, [c.id]: v as ReliabilityStatus } }))}
              options={(['not_yet', 'pass', 'concern'] as ReliabilityStatus[]).map(s => ({ value: s, label: RELIABILITY_LABEL[s] }))} />
          ))}
        </div>
      </div>

      <div>
        <h3 className={sectionTitle}>{t('Handoff standards')}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
          {HANDOFF_STANDARDS.map(c => (
            <Select key={c.id} label={`${c.id} - ${t(c.label)}`} value={draft.handoff[c.id] ?? 'pending'}
              onChange={v => setDraft(d => ({ ...d, handoff: { ...d.handoff, [c.id]: v as HandoffStatus } }))}
              options={(['pending', 'pass', 'fail'] as HandoffStatus[]).map(s => ({ value: s, label: HANDOFF_LABEL[s] }))} />
          ))}
        </div>
      </div>

      <div>
        <h3 className={sectionTitle}>{t('Technical baseline')}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
          {TECHNICAL_BASELINE.map(c => (
            <Select key={c.id} label={t(c.label)} value={draft.baseline[c.id] ?? 'not_yet'}
              onChange={v => setDraft(d => ({ ...d, baseline: { ...d.baseline, [c.id]: v as BaselineStatus } }))}
              options={(['not_yet', 'supported', 'independent', 'na'] as BaselineStatus[]).map(s => ({ value: s, label: BASELINE_LABEL[s] }))} />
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

// Leadership/admin only (see firestore.rules operationsEvaluations and the
// route guard in OperationsApp.tsx). Rates each active Audio Hub member
// against the Sound Designer Proficiency Framework doc.
export const EvaluationPage: React.FC<{ uid: string }> = ({ uid }) => {
  const t = useT();
  const members = useOpsMembers(true);
  const evaluations = useOpsEvaluations(true);
  const [openEmail, setOpenEmail] = useState('');
  const active = members.items.filter(m => m.active);
  const evalOf = (email: string) => evaluations.items.find(e => e.email === email);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-bold text-2xl text-gray-800">{t('Evaluation')}</h1>
        <p className="text-sm text-gray-600">{t('Rate each Audio Hub member against the Sound Designer Proficiency Framework (SDPF). Visible to leadership and admins only - members never see this page.')}</p>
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
                    <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-sky text-navy whitespace-nowrap">{t(SDPF_LEVEL_LABEL[ev?.level || ''])}</span>
                    <span aria-hidden="true" className={`transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
                  </button>
                  {open && <MemberEditor uid={uid} email={m.email} existing={ev} onSaved={() => setOpenEmail('')} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
