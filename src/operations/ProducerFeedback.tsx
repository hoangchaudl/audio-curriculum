import { useT } from './language';
import React, { useState } from 'react';
import { card, input, primaryBtn, sectionTitle } from '../components/assessment/ui';
import {
  MASTERY_CRITERIA, MasteryId, OpsMember, OpsProducerFeedback, PRODUCER_CRITERIA, PRODUCER_LIGHT_CRITERIA, PRODUCER_QUESTION,
  ProducerFeedbackEntry, emptyProducerEntry, producerEntryValid,
} from './model';
import { friendlyError, saveProducerFeedback, useOpsMembers, useOpsProducerFeedback } from './data';
import { Banner, fmtDate } from './pages';
import { MASTERY_GUIDE } from './sdpfGuide';

const MASTERY_LABEL: Record<MasteryId, string> = Object.fromEntries(MASTERY_CRITERIA.map(c => [c.id, c.label])) as Record<MasteryId, string>;
// Same label + full description an audio engineer sees for this criterion (sdpfGuide); only the
// rating itself is replaced below by the producer's plain-language note, not a tier.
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

type Draft = { criteria: Partial<Record<MasteryId, ProducerFeedbackEntry>>; light: Partial<Record<MasteryId, string>> };
const draftOf = (f: OpsProducerFeedback | undefined): Draft => ({ criteria: f?.criteria ?? {}, light: f?.light ?? {} });

// One member, expanded: the producer's own form (if they can write) and
// everyone else's feedback for that member (if the viewer can read it all).
const ProducerFeedbackEditor: React.FC<{
  uid: string; selfEmail: string; member: OpsMember; canWrite: boolean;
  mine?: OpsProducerFeedback; others: OpsProducerFeedback[];
}> = ({ uid, selfEmail, member, canWrite, mine, others }) => {
  const t = useT();
  const [draft, setDraft] = useState<Draft>(() => draftOf(mine));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const entry = (id: MasteryId): ProducerFeedbackEntry => draft.criteria[id] ?? emptyProducerEntry;
  const setEntry = (id: MasteryId, patch: Partial<ProducerFeedbackEntry>) =>
    setDraft(d => ({ ...d, criteria: { ...d.criteria, [id]: { ...entry(id), ...patch } } }));
  const setLight = (id: MasteryId, value: string) => setDraft(d => ({ ...d, light: { ...d.light, [id]: value } }));

  const save = async () => {
    if (PRODUCER_CRITERIA.some(id => !producerEntryValid(entry(id)))) {
      setError(t('Add an episode and timestamp for each comment, or mark it Not observed.'));
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      await saveProducerFeedback(uid, selfEmail, member.email, draft);
      setNotice(t('Feedback saved.'));
    } catch (err) { setError(friendlyError(err)); } finally { setBusy(false); }
  };

  return (
    <div className={`${card} space-y-4 mt-2`}>
      {canWrite && (
        <>
          <div className="grid grid-cols-1 gap-3">
            {PRODUCER_CRITERIA.map(id => (
              <div key={id} className="rounded-2xl border border-gray-200 bg-white/60 dark:bg-white/5 p-3.5">
                <CriterionHeader id={id} />
                <p className="text-sm font-bold text-gray-800 mt-3">{t(PRODUCER_QUESTION[id])}</p>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 mt-2">
                  <input type="checkbox" checked={entry(id).notObserved} onChange={e => setEntry(id, { notObserved: e.target.checked })} />
                  {t('Not observed')}
                </label>
                {!entry(id).notObserved && (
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
          {notice && !error && <Banner>{t(notice)}</Banner>}
          <div className="flex items-center gap-3">
            <button disabled={busy} onClick={save} className={primaryBtn}>{busy ? t('Saving…') : t('Save feedback')}</button>
            {mine?.updatedAt && <p className="text-xs text-gray-500">{t('Last saved {date}', { date: fmtDate(mine.updatedAt) })}</p>}
          </div>
        </>
      )}
      {!canWrite && <Banner>{t('You can view producer feedback here but not add your own.')}</Banner>}
      {others.length > 0 && (
        <div className="space-y-3 pt-2 border-t border-gray-100">
          <h3 className={sectionTitle}>{t('Other producer feedback')}</h3>
          {others.map(f => <ProducerFeedbackEntries key={f.id} feedback={f} />)}
        </div>
      )}
    </div>
  );
};

const ProducerFeedbackEntries: React.FC<{ feedback: OpsProducerFeedback }> = ({ feedback }) => {
  const t = useT();
  const rated = PRODUCER_CRITERIA.filter(id => feedback.criteria[id]?.notObserved || feedback.criteria[id]?.comment);
  const light = PRODUCER_LIGHT_CRITERIA.filter(id => feedback.light[id]);
  if (!rated.length && !light.length) return null;
  return (
    <div className="space-y-1.5 pb-3 border-b border-gray-100 last:border-0 last:pb-0">
      <p className="text-xs font-bold text-gray-500">{feedback.producerEmail}{feedback.updatedAt && ` · ${t('changed {date}', { date: fmtDate(feedback.updatedAt) })}`}</p>
      {rated.map(id => {
        const e = feedback.criteria[id]!;
        return (
          <p key={id} className="text-sm text-gray-700">
            <span className="font-bold">{id}:</span> {e.notObserved ? t('Not observed') : <>{e.comment}{e.evidence && <span className="text-gray-400"> ({e.evidence})</span>}</>}
          </p>
        );
      })}
      {light.map(id => <p key={id} className="text-sm text-gray-700"><span className="font-bold">{id}:</span> {feedback.light[id]}</p>)}
    </div>
  );
};

// Story Producers and Leadership give plain-language feedback here (never a
// rating); evaluators additionally see what every producer wrote, as
// supplementary context alongside the SDPF matrix. Laid out like the
// Evaluation page's own member list: pick a member from the list to expand it.
export const ProducerFeedbackPage: React.FC<{ uid: string; selfEmail: string; canWrite: boolean; canReadAll: boolean }> = ({ uid, selfEmail, canWrite, canReadAll }) => {
  const t = useT();
  const members = useOpsMembers(true);
  const feedback = useOpsProducerFeedback(true, canReadAll ? undefined : selfEmail);
  const [openEmail, setOpenEmail] = useState('');

  const active = members.items.filter(m => m.active && m.email !== selfEmail);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-bold text-2xl text-gray-800">{t('Producer feedback')}</h1>
        <p className="text-sm text-gray-600">{t('Plain-language notes for the audio lead - not a rating. Tag each comment with the episode and timestamp, or mark the criterion Not observed.')}</p>
      </header>
      {members.error && <Banner tone="error">{t(members.error)}</Banner>}
      {feedback.error && <Banner tone="error">{t(feedback.error)}</Banner>}
      <section className={card}>
        {!members.loaded ? <p role="status" className="text-sm text-gray-400 font-bold">{t('Loading…')}</p>
          : active.length === 0 ? <p className="text-sm text-gray-600">{t('No active members yet.')}</p>
          : (
          <ul className="divide-y divide-gray-100">
            {active.map(m => {
              const open = openEmail === m.email;
              const mine = feedback.items.find(f => f.producerEmail === selfEmail && f.memberEmail === m.email);
              const others = feedback.items.filter(f => f.memberEmail === m.email && f.producerEmail !== selfEmail);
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
                    <ProducerFeedbackEditor key={m.email} uid={uid} selfEmail={selfEmail} member={m} canWrite={canWrite} mine={mine} others={others} />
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
