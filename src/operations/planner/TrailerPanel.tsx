// The four trailer stages and the one action each allows. Reviewing and Approved are events, not stages.
import React, { useState } from 'react';
import { input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import { Board, STAGE_LABEL, Task, TrailerStage, Write, creativeTasks, hours, todayInVietnam, trailerFlow, trailerStage } from './model';
import { Dialog, Field } from './dialogs';
import { Actor, approveCreative, finishMix, mixBooked, reopenMix, requestChanges, reworked, sendToClient, sendToProducer } from './trailer';
import type { Run } from './Planner';

const STEPS: [TrailerStage, string][] = [['creative', 'Creative'], ['qc', 'Producer QC'], ['mix', 'Mix / Master'], ['delivered', 'Delivered']];
// Narrow (the backlog card): full-width buttons. Wide (the detail panel): one row.
const smallBtn = `${secondaryBtn} !text-xs !px-3 !py-2 w-full @sm:w-auto`;
const mainBtn = `${primaryBtn} !text-xs !px-4 !py-2 w-full @sm:w-auto`;

interface Ask { label: string; text?: string; tasks?: Task[]; plan: (board: Board, text: string, who: Actor, extra: Record<string, number>) => Write[] }

export const TrailerPanel: React.FC<{ board: Board; id: string; run: Run; busy: boolean; email: string }> = ({ board, id, run, busy, email }) => {
  const t = useT();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [text, setText] = useState('');
  const [need, setNeed] = useState<Record<string, string>>({});
  const creative = creativeTasks(board, id);
  if (!creative.length) return <p className="text-xs font-semibold text-ember">{t('This trailer has no Creative task.')}</p>;
  const flow = trailerFlow(board, id), stage = trailerStage(board, id), v = flow.version;
  const sent = board.deliverables?.find(d => d.id === id)?.delivered;
  // Delivered before this process existed: kept as history, nothing to record.
  if (sent && stage !== 'delivered') return <p className="text-xs text-gray-600">{t('Delivered before the trailer steps were recorded.')}</p>;

  const at = STEPS.findIndex(x => x[0] === stage);
  const reserved = board.bookings.some(b => !b.removal && b.stage === 'mix' && board.tasks.some(x => x.id === b.taskId && x.deliverableId === id));
  const button = (a: Ask, primary?: boolean) => (
    <button key={a.label} type="button" disabled={busy} className={primary ? mainBtn : smallBtn} onClick={() => { setText(''); setNeed({}); setAsk(a); }}>{t(a.label)}</button>
  );
  const today = todayInVietnam();
  const changes: Ask = { label: 'Request Changes', text: 'What Has to Change', tasks: reworked(board, id, true, today), plan: (b, why, who, extra) => requestChanges(b, id, v, why, who, extra) };
  const mixFix: Ask = { label: 'Return the Mix', text: 'What Has to Change', tasks: reworked(board, id, false, today), plan: (b, why, who, extra) => reopenMix(b, id, v, why, who, extra) };
  // Mix hours already held stay booked through a change: say which, so the Lead can move them.
  const coming = board.bookings.filter(b => !b.removal && b.stage === 'mix' && b.date >= today && board.tasks.some(x => x.id === b.taskId && x.deliverableId === id))
    .sort((a, b) => a.date.localeCompare(b.date));
  const note = [`v${v}`, v > 1 && stage === 'creative' && t('Revision'), stage !== 'mix' && stage !== 'delivered' && reserved && t('Mix Hours Reserved'),
    stage === 'mix' && flow.mixDone === v && t('Mix Done, Not Sent Yet')].filter(Boolean).join(' · ');

  return (
    <div className="@container space-y-2.5 text-xs">
      {/* One rail for the four stages: what is done, where it is, what is left. */}
      <div>
        {/* Four labels do not fit a narrow card: there the rail is bars only and the current stage is named under it. */}
        <ol className="grid grid-cols-4 gap-1" aria-label={t('Trailer stages')}>
          {STEPS.map(([key, label], i) => (
            <li key={key} aria-current={i === at ? 'step' : undefined}
              className={`border-t-4 @sm:pt-1.5 leading-tight font-bold ${i === at ? 'border-brand text-gray-900' : i < at ? 'border-go text-leaf' : 'border-gray-400/30 text-gray-500'}`}>
              <span className="sr-only @sm:not-sr-only">{i < at && '✓ '}{t(label)}</span>
            </li>
          ))}
        </ol>
        <p className="mt-1.5 @sm:mt-1 flex flex-wrap items-baseline gap-x-2 text-[11px] text-gray-500">
          <b aria-hidden="true" className="@sm:hidden text-xs text-gray-900">{t(STEPS[at][1])}</b>{note}
        </p>
      </div>
      <div className="flex flex-col gap-1.5 @sm:flex-row @sm:flex-wrap @sm:items-center">
        {stage === 'creative' && <>
          {button({ label: 'Send to Producer', plan: (b, _, who) => sendToProducer(b, id, v, who) }, true)}
          {button({ label: 'Creative Done & Producer Approved', plan: (b, _, who) => approveCreative(b, id, v, who, true) })}
        </>}
        {stage === 'qc' && button({ label: 'Producer Approved', plan: (b, _, who) => approveCreative(b, id, v, who) }, true)}
        {stage === 'mix' && (flow.mixDone === v
          ? button({ label: 'Sent to Client', plan: (b, _, who) => sendToClient(b, id, v, who) }, true)
          : button({ label: 'Mix Done', text: mixBooked(board, id) ? undefined : 'Who Mixed It Outside the Planner', plan: (b, outside, who) => finishMix(b, id, v, who, outside) }, true))}
        {stage !== 'creative' && button(changes)}
        {flow.mixDone === v && button(mixFix)}
      </div>
      {flow.history.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold text-gray-600">{t('History')} ({flow.history.length})</summary>
          <ul className="mt-1 space-y-0.5 text-gray-600">
            {[...flow.history].reverse().map(h => <li key={`${h.at}${h.action}`}>v{h.version} · {t(h.action)} · {h.by} · {new Date(h.at).toLocaleString()}{h.note && ` · ${h.note}`}</li>)}
          </ul>
        </details>
      )}
      {ask && (
        <Dialog title={`${t(ask.label)} · v${v}`} onClose={() => setAsk(null)} error="">
          <form className="space-y-3" onSubmit={async e => {
            e.preventDefault();
            const who = { by: email, today: todayInVietnam(), at: new Date().toISOString() };
            const extra = Object.fromEntries((ask.tasks ?? []).map(x => [x.id, Math.round(Number(need[x.id]) * 60)]));
            await run(ask.label, b => ask.plan(b, text, who, extra));
            setAsk(null); // a refusal is shown in the planner's banner
          }}>
            {ask.text && <Field label={t(ask.text)}><input required maxLength={500} value={text} onChange={e => setText(e.target.value)} className={input} /></Field>}
            {ask.tasks?.map(x => (
              <Field key={x.id} label={t('Hours needed for {task}', { task: x.category || t(STAGE_LABEL[x.stage]) })}>
                <input type="number" required min={0} step={0.25} value={need[x.id] ?? ''} onChange={e => setNeed(n => ({ ...n, [x.id]: e.target.value }))} className={input} />
              </Field>
            ))}
            {ask.label === 'Request Changes' && coming.length > 0 && <p className="text-xs font-semibold text-ember">⚠ {t('Mix hours stay booked: {list}. Move them if the new version is not ready in time.', {
              list: coming.map(b => `${b.date.slice(8)}/${b.date.slice(5, 7)} ${board.people.find(p => p.id === b.memberId)?.name ?? b.memberId} ${hours(b.minutes)}`).join(', '),
            })}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className={primaryBtn}>{t(busy ? 'Saving…' : 'Confirm')}</button>
              <button type="button" className={secondaryBtn} onClick={() => setAsk(null)}>{t('Cancel')}</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
};
