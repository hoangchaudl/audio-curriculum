import { useT } from './language';
import React, { useEffect, useState } from 'react';
import { card, input, primaryBtn, sectionTitle } from '../components/assessment/ui';
import {
  MasteryId, OpsProducerFeedback, PRODUCER_CRITERIA, PRODUCER_LIGHT_CRITERIA, PRODUCER_QUESTION,
  ProducerFeedbackEntry, emptyProducerEntry, producerEntryValid,
} from './model';
import { friendlyError, saveProducerFeedback, useOpsMembers, useOpsProducerFeedback } from './data';
import { Banner, fmtDate } from './pages';

type Draft = { criteria: Partial<Record<MasteryId, ProducerFeedbackEntry>>; light: Partial<Record<MasteryId, string>> };
const draftOf = (f: OpsProducerFeedback | undefined): Draft => ({ criteria: f?.criteria ?? {}, light: f?.light ?? {} });

// Story Producers and Leadership give plain-language feedback here (never a
// rating); evaluators additionally see what every producer wrote, as
// supplementary context alongside the SDPF matrix.
export const ProducerFeedbackPage: React.FC<{ uid: string; selfEmail: string; canWrite: boolean; canReadAll: boolean }> = ({ uid, selfEmail, canWrite, canReadAll }) => {
  const t = useT();
  const members = useOpsMembers(true);
  const feedback = useOpsProducerFeedback(true, canReadAll ? undefined : selfEmail);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState<Draft>({ criteria: {}, light: {} });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const active = members.items.filter(m => m.active && m.email !== selfEmail);
  const mine = feedback.items.find(f => f.producerEmail === selfEmail && f.memberEmail === selected);
  const others = feedback.items.filter(f => f.memberEmail === selected && f.producerEmail !== selfEmail);

  useEffect(() => { setDraft(draftOf(mine)); setError(''); setNotice(''); }, [selected, mine]);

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
      await saveProducerFeedback(uid, selfEmail, selected, draft);
      setNotice(t('Feedback saved.'));
    } catch (err) { setError(friendlyError(err)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-bold text-2xl text-gray-800">{t('Producer feedback')}</h1>
        <p className="text-sm text-gray-600">{t('Plain-language notes for the audio lead - not a rating. Tag each comment with the episode and timestamp, or mark the criterion Not observed.')}</p>
      </header>
      {members.error && <Banner tone="error">{t(members.error)}</Banner>}
      {feedback.error && <Banner tone="error">{t(feedback.error)}</Banner>}
      <div className={card}>
        <select aria-label={t('Member')} value={selected} onChange={e => setSelected(e.target.value)} className={input}>
          <option value="">{t('Choose a member…')}</option>
          {active.map(m => <option key={m.email} value={m.email}>{m.name || m.email}</option>)}
        </select>
      </div>
      {selected && canWrite && (
        <div className={`${card} space-y-4`}>
          {PRODUCER_CRITERIA.map(id => (
            <div key={id} className="space-y-1.5 pb-4 border-b border-gray-100 last:border-0 last:pb-0">
              <p className="text-sm font-bold text-gray-800">{id} &middot; {t(PRODUCER_QUESTION[id])}</p>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                <input type="checkbox" checked={entry(id).notObserved} onChange={e => setEntry(id, { notObserved: e.target.checked })} />
                {t('Not observed')}
              </label>
              {!entry(id).notObserved && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <textarea aria-label={t('Comment for {id}', { id })} value={entry(id).comment} onChange={e => setEntry(id, { comment: e.target.value })}
                    rows={2} maxLength={2000} placeholder={t('Plain-language note')} className={`${input} md:col-span-2 !h-auto`} />
                  <input aria-label={t('Episode and timestamp for {id}', { id })} value={entry(id).evidence} onChange={e => setEntry(id, { evidence: e.target.value })}
                    maxLength={200} placeholder={t('Episode and timestamp, e.g. Ep 3 @ 12:34')} className={input} />
                </div>
              )}
            </div>
          ))}
          {PRODUCER_LIGHT_CRITERIA.map(id => (
            <label key={id} className="flex flex-col gap-1 text-sm font-bold text-gray-800">
              {id} &middot; {t(PRODUCER_QUESTION[id])}
              <textarea aria-label={t('Note for {id}', { id })} value={draft.light[id] ?? ''} onChange={e => setLight(id, e.target.value)}
                rows={2} maxLength={1000} className={`${input} !h-auto font-normal`} />
            </label>
          ))}
          {error && <Banner tone="error">{t(error)}</Banner>}
          {notice && !error && <Banner>{t(notice)}</Banner>}
          <div className="flex items-center gap-3">
            <button disabled={busy} onClick={save} className={primaryBtn}>{busy ? t('Saving…') : t('Save feedback')}</button>
            {mine?.updatedAt && <p className="text-xs text-gray-500">{t('Last saved {date}', { date: fmtDate(mine.updatedAt) })}</p>}
          </div>
        </div>
      )}
      {selected && !canWrite && <Banner>{t('You can view producer feedback here but not add your own.')}</Banner>}
      {selected && others.length > 0 && (
        <div className={`${card} space-y-3`}>
          <h2 className={sectionTitle}>{t('Other producer feedback')}</h2>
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
