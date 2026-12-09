import { useT } from './language';
import React, { useEffect, useId, useState } from 'react';
import { card, input, primaryBtn, sectionTitle } from '../components/assessment/ui';
import {
  EvalTier, MASTERY_CRITERIA, MasteryId, OpsMember, OpsProducerFeedback, PRODUCER_CRITERIA, PRODUCER_LIGHT_CRITERIA, PRODUCER_QUESTION,
  ProducerFeedbackEntry, TIER_BADGE, TIER_GUIDE, TIER_LABEL, canGiveProducerFeedback, emptyProducerEntry, producerEntryValid,
} from './model';
import { friendlyError, saveProducerFeedback, useOpsMembers, useOpsProducerFeedback } from './data';
import { Banner, fmtDate } from './pages';
import { MASTERY_GUIDE, TierKey } from './sdpfGuide';

const MASTERY_LABEL: Record<MasteryId, string> = Object.fromEntries(MASTERY_CRITERIA.map(c => [c.id, c.label])) as Record<MasteryId, string>;
// Same label + full description an audio engineer sees for this criterion (sdpfGuide); only the
// rating itself is replaced below by the producer's own (advisory) tier + plain-language note.
const CriterionHeader: React.FC<{ id: MasteryId }> = ({ id }) => {
  const t = useT();
  const g = MASTERY_GUIDE[id];
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="bg-navy text-white text-sm font-bold rounded-lg px-2.5 py-0.5">{id}</span>
        <h4 className="font-display font-bold text-lg text-gray-800">{t(MASTERY_LABEL[id])}</h4>
      </div>
      <p className="text-sm text-gray-700 mt-1.5">{t(g.summary)}</p>
      {g.note && <p className="text-xs text-gray-500 mt-0.5 italic">{t(g.note)}</p>}
    </>
  );
};

// Same tier radiogroup an audio engineer rates with (full tier text from the
// SDPF doc), just writing to the producer's own advisory tier instead.
const TierRadioGroup: React.FC<{ id: MasteryId; value: EvalTier; onChange: (v: EvalTier) => void }> = ({ id, value, onChange }) => {
  const t = useT();
  const name = useId();
  const g = MASTERY_GUIDE[id];
  const rows: { tier: EvalTier; text: string }[] = [
    ...(['D', 'C', 'B', 'A', 'S'] as TierKey[]).map(k => ({ tier: k as EvalTier, text: g.tiers[k] })),
    { tier: 'not_observed', text: TIER_GUIDE[0].label },
  ];
  return (
    <div role="radiogroup" aria-label={`${id} tier`} className="mt-3 space-y-1.5">
      {rows.map(r => (
        <label key={r.tier} className={`flex gap-2.5 items-start rounded-xl px-3 py-2 cursor-pointer border text-sm ${value === r.tier ? 'border-brand bg-brand/10 ring-1 ring-brand' : 'border-gray-200 hover:bg-gray-50'}`}>
          <input type="radio" name={name} checked={value === r.tier} onChange={() => onChange(r.tier)} className="mt-1" />
          <span className={`shrink-0 text-xs font-bold rounded-md px-2 py-0.5 mt-0.5 ${TIER_BADGE[r.tier]}`}>{t(TIER_LABEL[r.tier])}</span>
          <span className="text-gray-700">{t(r.text)}</span>
        </label>
      ))}
    </div>
  );
};

type Draft = { criteria: Partial<Record<MasteryId, ProducerFeedbackEntry>>; light: Partial<Record<MasteryId, string>> };
// Fills in any field an older entry (saved before the tier field existed) is missing.
const draftOf = (f: OpsProducerFeedback | undefined): Draft => ({
  criteria: Object.fromEntries(Object.entries(f?.criteria ?? {}).map(([id, e]) => [id, { ...emptyProducerEntry, ...e }])),
  light: f?.light ?? {},
});

// The producer's own editing form; switches to a read-only summary (with an
// Edit button) once a save succeeds.
const ProducerFeedbackEditor: React.FC<{
  uid: string; selfEmail: string; member: OpsMember; mine?: OpsProducerFeedback; onSaved: () => void;
}> = ({ uid, selfEmail, member, mine, onSaved }) => {
  const t = useT();
  const [draft, setDraft] = useState<Draft>(() => draftOf(mine));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const entry = (id: MasteryId): ProducerFeedbackEntry => draft.criteria[id] ?? emptyProducerEntry;
  const setEntry = (id: MasteryId, patch: Partial<ProducerFeedbackEntry>) =>
    setDraft(d => ({ ...d, criteria: { ...d.criteria, [id]: { ...entry(id), ...patch } } }));
  const setLight = (id: MasteryId, value: string) => setDraft(d => ({ ...d, light: { ...d.light, [id]: value } }));

  const save = async () => {
    if (PRODUCER_CRITERIA.some(id => !producerEntryValid(entry(id)))) {
      setError(t('Add an episode and timestamp for each comment, or set the tier to Not observed.'));
      return;
    }
    setBusy(true); setError('');
    try {
      await saveProducerFeedback(uid, selfEmail, member.email, draft);
      onSaved();
    } catch (err) { setError(friendlyError(err)); setBusy(false); }
  };

  return (
    <div className={`${card} space-y-4 mt-2`}>
      <div className="grid grid-cols-1 gap-3">
        {PRODUCER_CRITERIA.map(id => (
          <div key={id} className="rounded-2xl border border-gray-200 bg-white/60 dark:bg-white/5 p-3.5">
            <CriterionHeader id={id} />
            <p className="text-sm font-bold text-gray-800 mt-3">{t(PRODUCER_QUESTION[id])}</p>
            <TierRadioGroup id={id} value={entry(id).tier} onChange={v => setEntry(id, { tier: v })} />
            {entry(id).tier !== 'not_observed' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mt-2">
                <textarea aria-label={t('Comment for {id}', { id })} value={entry(id).comment} onChange={e => setEntry(id, { comment: e.target.value })}
                  rows={2} maxLength={2000} placeholder={t('Plain-language note')} className={`${input} md:col-span-2 !h-auto`} />
                <input aria-label={t('Episode and timestamp for {id}', { id })} value={entry(id).evidence} onChange={e => setEntry(id, { evidence: e.target.value })}
                  maxLength={200} placeholder={t('Episode and timestamp, e.g. Ep 3 @ 12:34')} className={input} />
              </div>
            )}
          </div>
        ))}
        {PRODUCER_LIGHT_CRITERIA.map(id => (
          <div key={id} className="rounded-2xl border border-gray-200 bg-white/60 dark:bg-white/5 p-3.5">
            <CriterionHeader id={id} />
            <p className="text-sm font-bold text-gray-800 mt-3">{t(PRODUCER_QUESTION[id])}</p>
            <textarea aria-label={t('Note for {id}', { id })} value={draft.light[id] ?? ''} onChange={e => setLight(id, e.target.value)}
              rows={2} maxLength={1000} className={`${input} !h-auto mt-2`} />
          </div>
        ))}
      </div>
      {error && <Banner tone="error">{t(error)}</Banner>}
      <div className="flex items-center gap-3">
        <button disabled={busy} onClick={save} className={primaryBtn}>{busy ? t('Saving…') : t('Save feedback')}</button>
        {mine?.updatedAt && <p className="text-xs text-gray-500">{t('Last saved {date}', { date: fmtDate(mine.updatedAt) })}</p>}
      </div>
    </div>
  );
};

// Read-only summary of the producer's own saved feedback, with an Edit button.
const ProducerFeedbackSummary: React.FC<{ mine: OpsProducerFeedback; onEdit: () => void }> = ({ mine, onEdit }) => {
  const t = useT();
  return (
    <div className={`${card} space-y-3 mt-2`}>
      <div className="flex items-center gap-3">
        <h3 className={`${sectionTitle} flex-1`}>{t('Your feedback')}</h3>
        <button type="button" onClick={onEdit} className={primaryBtn}>{t('Edit')}</button>
      </div>
      <ProducerFeedbackEntries feedback={mine} />
      {mine.updatedAt && <p className="text-xs text-gray-500">{t('Last saved {date}', { date: fmtDate(mine.updatedAt) })}</p>}
    </div>
  );
};

// One member, expanded: a read-only summary once the producer has saved
// feedback (edit on request), the form otherwise, plus everyone else's
// feedback for that member (if the viewer can read it all).
const ProducerFeedbackPanel: React.FC<{
  uid: string; selfEmail: string; member: OpsMember; canWrite: boolean;
  mine?: OpsProducerFeedback; others: OpsProducerFeedback[];
}> = ({ uid, selfEmail, member, canWrite, mine, others }) => {
  const t = useT();
  const [editing, setEditing] = useState(!mine);
  // Feedback can still be loading when the row opens; once it arrives, drop
  // into the summary instead of leaving an already-saved form in edit mode.
  useEffect(() => { if (mine) setEditing(false); }, [Boolean(mine)]);
  return (
    <>
      {!canWrite
        ? <Banner>{t('You can view producer feedback here but not add your own.')}</Banner>
        : mine && !editing
          ? <ProducerFeedbackSummary mine={mine} onEdit={() => setEditing(true)} />
          : <ProducerFeedbackEditor uid={uid} selfEmail={selfEmail} member={member} mine={mine} onSaved={() => setEditing(false)} />}
      {others.length > 0 && (
        <div className={`${card} space-y-3 mt-2`}>
          <h3 className={sectionTitle}>{t('Other producer feedback')}</h3>
          {others.map(f => <ProducerFeedbackEntries key={f.id} feedback={f} />)}
        </div>
      )}
    </>
  );
};

// One producer's saved feedback for one member, read-only; reused both in the
// producer's own view (as "other producer feedback") and in the evaluator's
// Evaluation page (as supplementary context next to the official SDPF rating).
export const ProducerFeedbackEntries: React.FC<{ feedback: OpsProducerFeedback }> = ({ feedback }) => {
  const t = useT();
  const rated = PRODUCER_CRITERIA.filter(id => feedback.criteria[id]);
  const light = PRODUCER_LIGHT_CRITERIA.filter(id => feedback.light[id]);
  if (!rated.length && !light.length) return null;
  return (
    <div className="space-y-1.5 pb-3 border-b border-gray-100 last:border-0 last:pb-0">
      <p className="text-xs font-bold text-gray-500">{feedback.producerEmail}{feedback.updatedAt && ` · ${t('changed {date}', { date: fmtDate(feedback.updatedAt) })}`}</p>
      {rated.map(id => {
        const e = feedback.criteria[id]!;
        const tier = e.tier ?? 'not_observed'; // older entries predate the tier field
        return (
          <p key={id} className="text-sm text-gray-700">
            <span className="font-bold">{id}:</span>{' '}
            <span className={`text-xs font-bold rounded-md px-1.5 py-0.5 ${TIER_BADGE[tier]}`}>{t(TIER_LABEL[tier])}</span>
            {tier !== 'not_observed' && <>{' '}{e.comment}{e.evidence && <span className="text-gray-400"> ({e.evidence})</span>}</>}
          </p>
        );
      })}
      {light.map(id => <p key={id} className="text-sm text-gray-700"><span className="font-bold">{id}:</span> {feedback.light[id]}</p>)}
    </div>
  );
};

// Story Producers and Leadership give their own tier + plain-language
// feedback here (advisory, separate from the official SDPF record);
// evaluators additionally see what every producer wrote, as supplementary
// context alongside the SDPF matrix. Laid out like the Evaluation page's
// own member list: pick a member from the list to expand it.
export const ProducerFeedbackPage: React.FC<{
  uid: string; selfEmail: string; canWrite: boolean; canReadAll: boolean; canActAsAnyProducer?: boolean;
}> = ({ uid, selfEmail, canWrite, canReadAll, canActAsAnyProducer }) => {
  const t = useT();
  const members = useOpsMembers(true);
  const feedback = useOpsProducerFeedback(true, canReadAll ? undefined : selfEmail);
  const [openEmail, setOpenEmail] = useState('');
  const [actingAs, setActingAs] = useState('');
  // An admin can enter feedback collected from a producer elsewhere (chat, in
  // person) under that producer's own name, so it's there for them to review
  // and re-save once they log in themselves.
  const producers = members.items.filter(m => m.active && canGiveProducerFeedback(m.title) && m.email !== selfEmail);
  const producerEmail = (canActAsAnyProducer && actingAs) || selfEmail;

  const active = members.items.filter(m => m.active && m.email !== producerEmail);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-bold text-2xl text-gray-800">{t('Producer feedback')}</h1>
        <p className="text-sm text-gray-600">{t('Your own tier and plain-language notes for the audio lead - advisory context, not the official SDPF record. Tag each comment with the episode and timestamp, or set the tier to Not observed.')}</p>
      </header>
      {canActAsAnyProducer && producers.length > 0 && (
        <label className="flex flex-col gap-1 text-xs font-semibold text-gray-700 max-w-xs">
          {t('Enter feedback as')}
          <select value={actingAs} onChange={e => setActingAs(e.target.value)} className={`${input} !py-2 !text-sm`}>
            <option value="">{t('Myself ({email})', { email: selfEmail })}</option>
            {producers.map(p => <option key={p.email} value={p.email}>{p.name || p.email}</option>)}
          </select>
        </label>
      )}
      {members.error && <Banner tone="error">{t(members.error)}</Banner>}
      {feedback.error && <Banner tone="error">{t(feedback.error)}</Banner>}
      <section className={card}>
        {!members.loaded ? <p role="status" className="text-sm text-gray-400 font-bold">{t('Loading…')}</p>
          : active.length === 0 ? <p className="text-sm text-gray-600">{t('No active members yet.')}</p>
          : (
          <ul className="divide-y divide-gray-100">
            {active.map(m => {
              const open = openEmail === m.email;
              const mine = feedback.items.find(f => f.producerEmail === producerEmail && f.memberEmail === m.email);
              const others = feedback.items.filter(f => f.memberEmail === m.email && f.producerEmail !== producerEmail);
              return (
                <li key={m.email} className="py-3">
                  <button type="button" onClick={() => setOpenEmail(open ? '' : m.email)} aria-expanded={open} className="w-full flex flex-wrap items-center gap-3 text-left">
                    <span className="flex-1 min-w-[12rem]">
                      <p className="font-bold text-gray-800">{m.name || m.email}</p>
                      <p className="text-xs text-gray-500">{m.email}</p>
                    </span>
                    {mine?.updatedAt && <span className="text-xs text-gray-500 whitespace-nowrap">{t('Last saved {date}', { date: fmtDate(mine.updatedAt) })}</span>}
                    <span aria-hidden="true" className={`transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
                  </button>
                  {open && (
                    <ProducerFeedbackPanel key={`${m.email}-${producerEmail}`} uid={uid} selfEmail={producerEmail} member={m} canWrite={canWrite} mine={mine} others={others} />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
