// Report what a deliverable is waiting for, see which hours it hits, and pick how to replan them.
import React, { useState } from 'react';
import { input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { Dialog, Field } from './dialogs';
import { useT } from '../language';
import type { Run } from './Planner';
import { Item } from './deliverables';
import { OptionKind, affected, applyOption, clearBlocker, nearestDue, options, outlook, reportBlocker, stuck } from './blocker';
import { Block, Board, STAGE_LABEL, applyWrites, hours, todayInVietnam } from './model';

const COMMON = ['Waiting for framelock', 'Waiting for voice timeline or AAF', 'Waiting for replacement WAV files', 'Waiting for producer feedback', 'Waiting for revision notes'];
const KIND: Record<OptionKind, string> = { swap: 'Do other ready work', reassign: 'Hand to another person', internal: 'Do internal work', move: 'Move until it arrives' };
const dm = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '—');

export const quietBtn = 'rounded-full px-3 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50';

export const BlockerPanel: React.FC<{ board: Board; item: Item; run: Run; busy: boolean; email: string }> = ({ board, item, run, busy, email }) => {
  const t = useT();
  const today = todayInVietnam();
  const why = stuck(board, item);
  const hit = affected(board, item, today);
  const [form, setForm] = useState<(Block & { what: string }) | null>(null);
  const [picking, setPicking] = useState('');
  const name = (id: string) => board.people.find(p => p.id === id)?.name ?? id;
  const task = (id: string) => board.tasks.find(x => x.id === id);
  const taskName = (id: string) => { const x = task(id); return x ? `${x.title} ${x.label} · ${x.category || t(STAGE_LABEL[x.stage])}` : id; };
  const edit = () => setForm({
    what: item.blocker, taskId: why.block?.taskId ?? '', source: why.block?.source ?? '', eta: why.block?.eta ?? '',
    status: why.block?.status ?? 'open', at: why.block?.at ?? new Date().toISOString(), by: email,
  });
  return (
    // With nothing held up this is only the report button, which sits in the caller's action row.
    <div className={why.what.length ? 'space-y-2 text-xs' : 'contents'}>
      {why.what.length > 0 && (
        <div className="rounded-lg border border-purple-500/40 p-2 space-y-1.5">
          {why.what.map(w => <p key={w} className="font-bold text-sm">{t(w)}</p>)}
          <p className="text-gray-600">
            {[why.block?.source && t('From {name}', { name: why.block.source }), why.block && t('Reported {date}', { date: dm(why.block.at) }),
              why.block?.eta ? t('Expected {date}', { date: dm(why.block.eta) }) : t('No expected date'), why.block?.status === 'chasing' && t('Being chased')].filter(Boolean).join(' · ')}
          </p>
          <p className="font-semibold">{t('{hours} booked work is held up. Nearest deadline: {date}', { hours: hours(hit.reduce((s, b) => s + b.minutes, 0)), date: dm(nearestDue(board, item)) })}</p>
          <ul className="space-y-1">
            {hit.map(b => (
              <li key={b.id} className="flex flex-wrap items-center gap-2">
                <span className="mr-auto">{dm(b.date)} · {name(b.memberId)} · {hours(b.minutes)} · {taskName(b.taskId)}</span>
                {b.locked ? <span>{t('Locked')}</span> : <button type="button" className={secondaryBtn} onClick={() => setPicking(b.id)}>{t('Replan')}</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className={why.what.length ? 'flex flex-wrap gap-2' : 'contents'}>
        <button type="button" className={why.what.length ? `${secondaryBtn} !text-xs !px-3 !py-1.5` : quietBtn} onClick={edit}>{t(item.blocker ? 'Update Blocker' : 'Report a Blocker')}</button>
        {item.blocker && <button type="button" disabled={busy} className={`${secondaryBtn} !text-xs !px-3 !py-1.5`} onClick={() => run('Blocker Resolved', b => clearBlocker(b, item.id, item.blocker), item.blocker)}>{t('Blocker Resolved')}</button>}
      </div>
      {form && (
        <Dialog title={t('Report a Blocker')} onClose={() => setForm(null)} error="">
          <form className="space-y-3" onSubmit={async e => {
            e.preventDefault();
            const { what, ...block } = form;
            if (await run('Report blocker', b => reportBlocker(b, item.id, what, block), what)) setForm(null);
          }}>
            <datalist id="dl-blockers">{COMMON.map(x => <option key={x} value={t(x)} />)}</datalist>
            <Field label={t('Waiting for')}><input required maxLength={300} list="dl-blockers" value={form.what} onChange={e => setForm({ ...form, what: e.target.value })} className={input} /></Field>
            <Field label={t('Which work')}>
              <select value={form.taskId} onChange={e => setForm({ ...form, taskId: e.target.value })} className={input}>
                <option value="">{t('The whole deliverable')}</option>{item.tasks.map(x => <option key={x.id} value={x.id}>{taskName(x.id)}</option>)}
              </select>
            </Field>
            <Field label={t('Who it comes from')}><input maxLength={100} value={form.source} onChange={e => setForm({ ...form, source: e.target.value })} className={input} /></Field>
            <Field label={t('Expected date (optional)')}><input type="date" value={form.eta} onChange={e => setForm({ ...form, eta: e.target.value })} className={input} /></Field>
            <Field label={t('Status')}>
              <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as Block['status'] })} className={input}>
                <option value="open">{t('Waiting')}</option><option value="chasing">{t('Being chased')}</option>
              </select>
            </Field>
            <button type="submit" disabled={busy} className={primaryBtn}>{t(busy ? 'Saving…' : 'Save')}</button>
          </form>
        </Dialog>
      )}
      {picking && hit.some(b => b.id === picking) && (
        <Dialog title={t('Replan')} onClose={() => setPicking('')} error="" wide>
          {(() => {
            const list = options(board, item.id, picking, today);
            const old = board.bookings.find(b => b.id === picking)!;
            return (
              <div className="space-y-3 text-xs">
                <p className="font-semibold">{dm(old.date)} · {name(old.memberId)} · {hours(old.minutes)} · {taskName(old.taskId)}</p>
                {!list.length && <p>{t('No option fits. Keep the booking, change the deadline, or return the hours to backlog.')}</p>}
                {list.map(o => {
                  const after = applyWrites(board, o.writes);
                  const ids = [...new Set([item.id, ...(o.fill ? [task(o.fill.taskId)!.scope === 'internal' ? item.id : task(o.fill.taskId)!.deliverableId] : [])])];
                  return (
                    <div key={o.key} className="rounded-lg border p-2 space-y-1">
                      <p className="font-bold text-sm">{t(KIND[o.kind])}</p>
                      {o.fill && <p>{dm(o.fill.date)}: {name(o.fill.memberId)} · {hours(o.fill.minutes)} · {taskName(o.fill.taskId)}</p>}
                      <p>{o.moved ? t('Held work moves to {date} with {name}', { date: dm(o.moved.date), name: name(o.moved.memberId) }) : t('Held work returns to backlog')}</p>
                      {ids.map(id => {
                        const a = outlook(board, id, today), z = outlook(after, id, today);
                        return <p key={id} className="text-gray-600">{a.name} ({t('Due {date}', { date: dm(a.due) })}): {t('{booked} booked, {missing} missing, last day {date}', { booked: hours(a.booked), missing: hours(a.missing), date: dm(a.last) })} → {t('{booked} booked, {missing} missing, last day {date}', { booked: hours(z.booked), missing: hours(z.missing), date: dm(z.last) })}</p>;
                      })}
                      <button type="button" disabled={busy} className={primaryBtn} onClick={async () => {
                        await run('Replan blocked work', b => applyOption(b, item.id, picking, o.key, today), why.what.join('; '));
                        setPicking(''); // a refusal shows in the page banner behind
                      }}>{t('Confirm this change')}</button>
                    </div>
                  );
                })}
                <p className="text-gray-500">{t('Changes are drafts until Review changes and the Tracker are done. A day plan does not fix the order within a day.')}</p>
              </div>
            );
          })()}
        </Dialog>
      )}
    </div>
  );
};
