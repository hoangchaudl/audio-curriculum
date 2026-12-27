// The four trailer stages and the one action each allows. Reviewing and Approved are events, not stages.
import React, { createContext, useContext, useState } from 'react';
import { AlertTriangle, CheckCircle2, Circle } from 'lucide-react';
import { input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useT } from '../language';
import { AssetFile, Board, TrailerStage, Write, assetBlock, assetsOf, creativeTasks, todayInVietnam, trailerFlow, trailerStage } from './model';
import { Dialog, Field } from './dialogs';
import { Actor, approveCreative, confirmFramelock, confirmPackage, finishMix, reopenMix, reportAsset, requestChanges, sendToClient, sendToProducer } from './trailer';
import { SelfQc, selfQcOf } from './selfQc';
import type { Run } from './Planner';

const STEPS: [TrailerStage, string][] = [['creative', 'Creative'], ['qc', 'Producer QC'], ['mix', 'Mix / Master'], ['delivered', 'Delivered']];
export const SelfQcContext = createContext<SelfQc>(selfQcOf([]));
const FILES: [AssetFile, string][] = [['syncCut', 'Sync-Cut'], ['voice', 'Voice Timeline / AAF'], ['framelock', 'Framelock']];
const PACKAGE = 'Sync-Cut & Voice Timeline / AAF';
const SAME_VERSION = 'The Producer approved exactly this version.';
const smallBtn = `${secondaryBtn} !text-xs !px-3 !py-1.5`;
const textBtn = 'rounded-full px-2 py-1 font-semibold text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50';

interface Ask { label: string; pick?: [AssetFile, string][]; todo?: boolean; qc?: boolean; checks?: string[]; text?: string; plan: (board: Board, text: string, who: Actor) => Write[] }

export const TrailerPanel: React.FC<{ board: Board; id: string; run: Run; busy: boolean; email: string }> = ({ board, id, run, busy, email }) => {
  const t = useT();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState<AssetFile>('syncCut');
  const qc = useContext(SelfQcContext);
  const creative = creativeTasks(board, id);
  if (!creative.length) return <p className="text-xs font-semibold text-ember">{t('This trailer has no Creative task.')}</p>;
  const flow = trailerFlow(board, id), stage = trailerStage(board, id), v = flow.version;
  const sent = board.deliverables?.find(d => d.id === id)?.delivered;
  // Delivered before this process existed: kept as history, nothing to record.
  if (sent && stage !== 'delivered') return <p className="text-xs text-gray-600">{t('Delivered before the trailer steps were recorded.')}</p>;

  const at = STEPS.findIndex(x => x[0] === stage);
  const assets = assetsOf(flow), blocked = assetBlock(flow);
  const packageOk = !!assets.received && !assets.syncCut && !assets.voice;
  const reserved = board.bookings.some(b => !b.removal && b.stage === 'mix' && board.tasks.some(x => x.id === b.taskId && x.deliverableId === id));
  const button = (a: Ask, primary?: boolean) => (
    // No point ticking a checklist that the missing files would reject.
    <button key={a.label} type="button" disabled={busy || (!!a.qc && !!blocked)} title={a.qc && blocked ? t(blocked) : undefined} className={primary ? primaryBtn : a.todo ? `${smallBtn} !border-brand !text-brand` : smallBtn} onClick={() => { setText(''); setAsk(a); }}>{t(a.label)}</button>
  );
  const changes: Ask = { label: 'Request Changes', text: 'What Has to Change', plan: (b, why, who) => requestChanges(b, id, v, why, who) };
  const mixFix: Ask = { label: 'Return the Mix', text: 'What Has to Change', plan: (b, why, who) => reopenMix(b, id, v, why, who) };

  const report = (pick: [AssetFile, string][], label: string) => (
    <button type="button" disabled={busy} className={textBtn} aria-label={`${t('Report a Problem')}: ${t(label)}`}
      onClick={() => { setText(''); setFile(pick[0][0]); setAsk({ label: 'Report a Problem', pick, text: 'What Is Wrong With the File', plan: () => [] }); }}>{t('Report a Problem')}</button>
  );
  const problems = FILES.filter(([key]) => key !== 'framelock' && assets[key]);
  const rows = [
    {
      name: PACKAGE, ok: packageOk, bad: problems.length > 0,
      status: !assets.received ? 'Not Verified' : packageOk ? 'Received' : 'Has a Problem',
      action: !packageOk && button({ label: assets.received ? 'Replacement Received' : 'Confirm Received', todo: true, checks: ['Sync-cut and voice timeline / AAF have both arrived.'], plan: (b, _, who) => confirmPackage(b, id, who) }),
      report: report(FILES.slice(0, 2), PACKAGE),
    },
    {
      name: 'Framelock', ok: !!assets.framelock, bad: false,
      status: assets.framelock ? 'Received' : 'Not Received',
      action: !assets.framelock && button({ label: 'Confirm Framelock', todo: true, checks: ['The Animator has delivered the framelock.'], plan: (b, _, who) => confirmFramelock(b, id, who) }),
      report: report(FILES.slice(2), 'Framelock'),
    },
  ];
  const note = [`v${v}`, v > 1 && stage === 'creative' && t('Revision'), stage !== 'mix' && stage !== 'delivered' && reserved && t('Mix Hours Reserved'),
    stage === 'mix' && flow.mixDone === v && t('Mix Done, Not Sent Yet')].filter(Boolean).join(' · ');

  return (
    <div className="space-y-3 text-xs">
      {/* One rail for the four stages: what is done, where it is, what is left. */}
      <div>
        <ol className="grid grid-cols-4 gap-1" aria-label={t('Trailer stages')}>
          {STEPS.map(([key, label], i) => (
            <li key={key} aria-current={i === at ? 'step' : undefined}
              className={`border-t-4 pt-1.5 leading-tight font-bold ${i === at ? 'border-brand text-gray-900' : i < at ? 'border-go text-leaf' : 'border-gray-200 text-gray-500'}`}>
              {i < at && '✓ '}{t(label)}
            </li>
          ))}
        </ol>
        <p className="mt-1 text-[11px] text-gray-500">{note}</p>
      </div>
      {stage === 'creative' && (
        <section className="rounded-xl border overflow-hidden">
          <h3 className="flex items-center justify-between gap-2 bg-gray-50 px-3 py-1.5 text-[11px] font-bold text-gray-600">
            {t('Needed Before Sending to Producer')}
            <span className={`tabular-nums ${blocked ? '' : 'text-leaf'}`}>{rows.filter(r => r.ok).length}/{rows.length}</span>
          </h3>
          <ul className="divide-y border-t">
            {rows.map(row => {
              const Icon = row.ok ? CheckCircle2 : row.bad ? AlertTriangle : Circle;
              return (
                <li key={row.name} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
                  <Icon aria-hidden="true" className={`w-5 h-5 shrink-0 ${row.ok ? 'text-leaf' : row.bad ? 'text-ember' : 'text-gray-400'}`} />
                  <div className="mr-auto">
                    <p className="text-sm font-bold">{t(row.name)}</p>
                    <p className={row.bad ? 'font-semibold text-ember' : 'text-gray-500'}>{t(row.status)}</p>
                  </div>
                  {row.report}
                  {row.action}
                  {row.name === PACKAGE && problems.map(([key, label]) => <p key={key} className="basis-full pl-8 font-semibold text-ember">{t(label)}: {assets[key]}</p>)}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {stage === 'creative' && <>
          {button({ label: 'Send to Producer', checks: qc.items, qc: true, plan: (b, _, who) => sendToProducer(b, id, v, qc.name, who) }, true)}
          {button({ label: 'Creative Done & Producer Approved', checks: [...qc.items, '## Producer', SAME_VERSION], qc: true, text: 'Where the Approval Can Be Seen', plan: (b, proof, who) => approveCreative(b, id, v, proof, who, qc.name) })}
        </>}
        {stage === 'qc' && button({ label: 'Producer Approved', checks: [SAME_VERSION], text: 'Where the Approval Can Be Seen', plan: (b, proof, who) => approveCreative(b, id, v, proof, who) }, true)}
        {stage === 'mix' && (flow.mixDone === v
          ? button({ label: 'Sent to Client', checks: ['This version has been sent to the client.'], plan: (b, _, who) => sendToClient(b, id, v, who) }, true)
          : button({ label: 'Mix Done', checks: ['Final QC and export are finished.'], plan: (b, _, who) => finishMix(b, id, v, who) }, true))}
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
            await run(ask.label, b => (ask.pick ? reportAsset(b, id, file, text, who) : ask.plan(b, text, who)));
            setAsk(null); // a refusal is shown in the planner's banner
          }}>
            {ask.qc && <p className="text-xs text-gray-600">{t('Technical self-QC by the Audio Creative.')}{!qc.published && ` ${t('This is the built-in copy: publish “Audio Creative QC” in Handoff & QC.')}`}</p>}
            {ask.checks?.map(c => (c.startsWith('## ') ? <h3 key={c} className="text-xs font-bold text-gray-600 uppercase">{t(c.slice(3))}</h3>
              : <label key={c} className="flex items-start gap-2 text-sm font-semibold"><input type="checkbox" required className="mt-1" />{t(c)}</label>))}
            {ask.pick && ask.pick.length > 1 && <Field label={t('Which File')}>
              <select value={file} onChange={e => setFile(e.target.value as AssetFile)} className={input}>{ask.pick.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select>
            </Field>}
            {ask.text && <Field label={t(ask.text)}><input required maxLength={500} value={text} onChange={e => setText(e.target.value)} className={input} /></Field>}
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
