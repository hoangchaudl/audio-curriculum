// Suggest PIC: who can finish one task, and why. Read-only; the only way out that saves
// anything is the ordinary allocation dialog. Skill evidence stays in this dialog.
import React, { useState } from 'react';
import { input, primaryBtn, secondaryBtn } from '../../components/assessment/ui';
import { useOpsEvaluations } from '../data';
import { useLanguage, useT } from '../language';
import { BASELINE_LABEL, HANDOFF_LABEL, HANDOFF_STANDARDS, MASTERY_CRITERIA, OpsEvaluation, TECHNICAL_BASELINE, TIER_BADGE } from '../model';
import { Banner } from '../pages';
import { Dialog, Field } from './dialogs';
import { shortDay } from './Planner';
import type { Snapshot } from './imports';
import { FORMAT_LABEL, Library, ROLE_LABEL } from './library';
import {
  COMPONENTS, COMPONENT_LABEL, Candidate, Msg, PRESET_LABEL, Preset, SCOPES, STRATEGY_LABEL, STRATEGY_WEIGHTS, SkillWeights, Scope,
  Strategy, TIER_POINTS, Weights, match, normalize, presetsFor, requestedGenres, taskSkillWeights,
} from './matching';
import { Board, KIND_LABEL, STAGE_LABEL, creativeOf, dueSource, effectiveDue, handoffReady, hours, remaining, todayInVietnam } from './model';

const MIX_CONTEXT = ['dialogueLevel', 'processing', 'pictureVersion', 'delivery'];
const sheading = 'text-xs font-bold text-gray-700 uppercase tracking-wide';
const box = 'border rounded-xl p-2';
const pill = 'text-[11px] font-bold rounded-full px-2 py-0.5';

export const SuggestDialog: React.FC<{
  board: Board; taskId: string; library: Library | null; libraryLoaded: boolean; importedAt?: string; latest?: Snapshot;
  conflictIds: Set<string>; onClose: () => void; onPreview: (c: Candidate) => void;
}> = ({ board, taskId, library, libraryLoaded, importedAt, latest, conflictIds, onClose, onPreview }) => {
  const t = useT();
  const { language } = useLanguage();
  const evaluations = useOpsEvaluations(true);
  const today = todayInVietnam();
  const [start, setStart] = useState(today);
  const [horizon, setHorizon] = useState('');
  const [strategy, setStrategy] = useState<Strategy>('balanced');
  const [weights, setWeights] = useState<Weights | null>(null);
  const [preset, setPreset] = useState<Preset | ''>('');
  const [custom, setCustom] = useState<SkillWeights | null>(null);
  const [scope, setScope] = useState<Scope>('');

  const task = board.tasks.find(x => x.id === taskId);
  if (!task) return <Dialog title={t('Suggest PIC')} onClose={onClose} error=""><p className="text-sm">{t('This task no longer exists.')}</p></Dialog>;
  if (!evaluations.loaded || !libraryLoaded) {
    return <Dialog title={t('Suggest PIC')} onClose={onClose} error=""><p role="status" className="text-sm font-bold text-gray-500">{t('Loading…')}</p></Dialog>;
  }

  const genres = requestedGenres(library, task);
  const skillWeights = taskSkillWeights(task, genres, { preset, custom, scope });
  const used = weights ?? STRATEGY_WEIGHTS[strategy];
  const result = match({
    board, taskId, today, start, horizon, library, evaluations: evaluations.error ? null : evaluations.items,
    strategy: used, skillWeights, conflictIds,
    staleData: !latest || Date.now() - Date.parse(latest.dataUpdatedAt || latest.importedAt) > 24 * 3600 * 1000,
  });
  const creative = task.stage === 'mix' ? creativeOf(board, task) : undefined;
  const due = effectiveDue(task);
  const day = (iso: string) => `${new Date(`${iso}T00:00:00`).toLocaleDateString(language, { weekday: 'short' })} ${shortDay(iso)}`;
  const msg = ([text, values]: Msg) => t(text, values?.date ? { ...values, date: day(String(values.date)) } : values);
  const by = (group: Candidate['group'], pool?: Candidate['pool']) => result.candidates.filter(c => c.group === group && (!pool || c.pool === pool));
  const card = (c: Candidate) => (
    <CandidateCard key={c.person.id} c={c} task={task.stage} msg={msg} day={day} library={library} weights={used}
      evaluation={evaluations.items.find(e => e.email === c.person.id)} skillWeights={skillWeights} importedAt={importedAt}
      snapshotAt={latest ? latest.dataUpdatedAt || latest.importedAt : ''} range={[result.start, result.end]} conditional={result.conditions.length > 0} onPreview={() => onPreview(c)} />
  );

  const facts: [string, string][] = [
    ['Deliverable', `${task.title} ${task.label} · ${t(KIND_LABEL[task.kind])}`],
    ['Stage', t(STAGE_LABEL[task.stage])],
    ['Remaining', hours(remaining(board, task))],
    ['Earliest start', day(result.start)],
    ['Effective due date', due ? day(due) : t('Unknown')],
    ['Deadline source', t(dueSource(task))],
    ['Handoff', creative ? t(handoffReady(board, task) ? 'Ready to mix' : task.kind === 'trailer' ? 'Waiting for Producer approval' : creative.completedAt ? 'Waiting for client approval' : 'Waiting for Creative') : t(task.stage === 'creative' && !task.assetsReady ? 'Assets are not ready yet.' : 'No handoff needed')],
    ['Strategy', t(weights ? 'Custom' : STRATEGY_LABEL[strategy])],
  ];
  const number = (label: string, value: number, onChange: (n: number) => void) => (
    <Field key={label} label={label}><input type="number" min={0} value={Math.round(value * 10) / 10} onChange={e => onChange(Number(e.target.value))} className={input} /></Field>
  );

  return (
    <Dialog title={t('Suggest PIC · {name}', { name: `${task.title} ${task.label}` })} onClose={onClose} error="" wide>
      {import.meta.env.VITE_FIREBASE_EMULATORS === 'true' && <Banner>{t('Demo data: fictional people and titles from the local emulator.')}</Banner>}
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {facts.map(([k, v]) => <div key={k} className={box}><dt className="text-[11px] font-bold text-gray-500">{t(k)}</dt><dd className="text-sm font-semibold">{v}</dd></div>)}
      </dl>

      <div className="grid gap-2 sm:grid-cols-3">
        <Field label={t('Start from')}><input type="date" min={today} value={start} onChange={e => setStart(e.target.value || today)} className={input} /></Field>
        {(!due || due < result.start) && <Field label={t('Simulate through')}><input type="date" min={result.start} value={horizon} onChange={e => setHorizon(e.target.value)} className={input} /></Field>}
        <Field label={t('Strategy')}>
          <select value={strategy} onChange={e => { setStrategy(e.target.value as Strategy); setWeights(null); }} className={input}>
            {Object.entries(STRATEGY_LABEL).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
          </select>
        </Field>
        {task.stage === 'revise' && (
          <Field label={t('Revision scope')}>
            <select value={scope} onChange={e => setScope(e.target.value as Scope)} className={input}>
              <option value="">{t('Not chosen: compare workload only')}</option>
              {Object.entries(SCOPES).map(([k, v]) => <option key={k} value={k}>{t(v.label)}</option>)}
            </select>
          </Field>
        )}
        {task.stage !== 'mix' && (
          <Field label={t('Creative brief preset')}>
            <select value={preset} onChange={e => { setPreset(e.target.value as Preset | ''); setCustom(null); }} className={input}>
              <option value="">{task.stage === 'internal' ? t('None: availability only') : t('From genres: {names}', { names: presetsFor(genres).map(p => t(PRESET_LABEL[p])).join(' + ') })}</option>
              {Object.entries(PRESET_LABEL).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
            </select>
          </Field>
        )}
      </div>

      <details className={box}>
        <summary className="cursor-pointer text-sm font-bold">{t('Weights for this preview')}</summary>
        <div className="mt-2 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{COMPONENTS.map(k => number(t(COMPONENT_LABEL[k]), used[k], n => setWeights({ ...used, [k]: n })))}</div>
          {!normalize(used) && <p className="text-xs font-semibold text-ember">{t('Weights must be 0 or more, with a total above 0. No index is shown.')}</p>}
          <button type="button" className={secondaryBtn} onClick={() => setWeights(null)}>{t('Reset to the strategy')}</button>
        </div>
      </details>
      {skillWeights && (
        <details className={box}>
          <summary className="cursor-pointer text-sm font-bold">{t('Skill weights')}: <span className="font-normal">{MASTERY_CRITERIA.map(c => `${c.id} ${+skillWeights[c.id].toFixed(1)}`).join(' · ')}</span></summary>
          <div className="mt-2 space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {MASTERY_CRITERIA.map(c => number(`${c.id} · ${t(c.label)}`, (custom ?? skillWeights)[c.id], n => setCustom({ ...(custom ?? skillWeights), [c.id]: n })))}
            </div>
            <button type="button" className={secondaryBtn} onClick={() => { setCustom(null); setPreset(''); }}>{t('Reset to the genre weights')}</button>
          </div>
        </details>
      )}
      {custom && !normalize(custom) && <p className="text-xs font-semibold text-ember">{t('Skill weights must be 0 or more, with a total above 0.')} <button type="button" className="underline" onClick={() => setCustom(null)}>{t('Reset')}</button></p>}

      {!library && <Banner>{t('Library not connected: genre and title experience are unknown. Manual planning works as usual.')}</Banner>}
      {evaluations.error && <Banner tone="error">{t('Skill Matrix not available: skills are not measured. Manual planning works as usual.')}</Banner>}
      {result.conditions.length > 0 && <Banner>{t('Conditional preview only.')} {result.conditions.map(msg).join(' ')}</Banner>}
      {result.blocker && <Banner tone="error">{msg(result.blocker)}</Banner>}

      {!result.blocker && (['editor', 'engineer'] as const).map(pool => {
        const fits = by('suggested', pool);
        if (!result.candidates.some(c => c.pool === pool && c.group !== 'unavailable')) return null;
        return (
          <section key={pool} className="space-y-2">
            <h3 className={sheading}>{t(pool === 'editor' ? 'Suggestions' : 'Engineers (flexible, Mix/Master first)')}</h3>
            {result.omitted[pool].map(m => <p key={m[0] + m[1]?.name} className="text-xs text-gray-600">{t(m[0], m[1]?.name ? { name: t(String(m[1].name)) } : m[1])}</p>)}
            {!fits.length && <p className="text-sm text-gray-600">{t('Nobody here fits without review.')}</p>}
            {fits.slice(0, 3).map(card)}
            {fits.length > 3 && <details><summary className="cursor-pointer text-sm font-bold">{t('Also feasible ({count})', { count: fits.length - 3 })}</summary><div className="space-y-2 mt-2">{fits.slice(3).map(card)}</div></details>}
          </section>
        );
      })}
      {!result.blocker && (['review', 'unavailable'] as const).map(group => by(group).length > 0 && (
        <details key={group}>
          <summary className="cursor-pointer text-sm font-bold">{t(group === 'review' ? 'Needs review ({count})' : 'Unavailable ({count})', { count: by(group).length })}</summary>
          <p className="text-xs text-gray-600 mt-1">{by(group).map(c => `${c.person.name}: ${c.problems.map(msg).join('; ')}`).join(' · ')}</p>
          <div className="space-y-2 mt-2">{by(group).map(card)}</div>
        </details>
      ))}
      <p className="text-xs text-gray-500">{t('Nothing is saved from this screen. You can still assign anyone by hand on the calendar.')}</p>
    </Dialog>
  );
};

const CandidateCard: React.FC<{
  c: Candidate; task: string; msg: (m: Msg) => string; day: (iso: string) => string; library: Library | null; weights: Weights;
  evaluation?: OpsEvaluation; skillWeights: SkillWeights | null; importedAt?: string; snapshotAt: string; range: [string, string];
  conditional: boolean; onPreview: () => void;
}> = ({ c, task, msg, day, library, weights, evaluation, skillWeights, importedAt, snapshotAt, range, conditional, onPreview }) => {
  const t = useT();
  const sum = c.used.reduce((s, k) => s + weights[k], 0);
  const stamp = (v?: string) => (v ? new Date(v).toLocaleDateString() : t('Unknown'));
  const titleName = (id: string) => library?.titles.find(x => x.id === id)?.name ?? id;
  const criterion = (id: string) => t(MASTERY_CRITERIA.find(m => m.id === id)!.label);
  const chips = c.skill && [...c.skill.observed, ...c.skill.missing.map(id => ({ id, tier: null, weight: 0 }))].sort((x, y) => x.id.localeCompare(y.id));
  return (
    <article className={`${box} !p-3 space-y-2.5`} aria-label={c.person.name}>
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-base text-gray-900 mr-auto">{c.person.name}</b>
        {c.tied && <span className={`${pill} bg-sky text-navy`}>{t('Tied')}</span>}
        {c.score !== null && (
          <span className="text-right leading-none">
            <b className="text-2xl text-gray-900">{c.score.toFixed(1)}</b><span className="text-xs text-gray-500">/100</span>
            <span className="block text-[10px] font-semibold text-gray-500">{t(c.used.join('') === 'W' ? 'Workload only' : 'Task-fit index')}</span>
          </span>
        )}
        {c.score === null && c.group === 'suggested' && <span className="text-xs font-semibold text-gray-500">{t('No index')}</span>}
      </div>

      {c.slots.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {c.slots.map(s => (
            <span key={s.date} className={`rounded-lg border px-2 py-1 text-sm font-bold ${s.confirmed ? 'bg-brand/10 border-brand/40' : 'border-dashed'}`}>
              {day(s.date)} · {hours(s.minutes)}{!s.confirmed && <span className="font-normal"> ({t('unconfirmed')})</span>}
            </span>
          ))}
          {c.covered < c.need && <span className={`${pill} bg-rose text-ember`}>{t('covers {hours} of {need}', { hours: hours(c.covered), need: hours(c.need) })}</span>}
          {c.covered >= c.need && c.confirmedFree >= c.need && <span className="text-xs text-gray-600">{t('Spare {spare}', { spare: hours(c.confirmedFree - c.need) })}</span>}
        </div>
      )}

      {c.score !== null && (
        <table className="w-full text-xs">
          <thead className="sr-only"><tr>{['Component', 'Value', 'Weight', 'Points'].map(h => <th key={h}>{t(h)}</th>)}</tr></thead>
          <tbody>
            {c.used.map(k => (
              <tr key={k}>
                <th scope="row" className="text-left font-semibold py-0.5 pr-2 whitespace-nowrap">{t(COMPONENT_LABEL[k])}</th>
                <td className="w-full">
                  <div className="flex items-center gap-2">
                    <div aria-hidden="true" className="h-2 flex-1 rounded-full bg-gray-100 overflow-hidden"><div className="h-full rounded-full bg-brand" style={{ width: `${c.values[k]}%` }} /></div>
                    <span className="w-8 text-right tabular-nums">{Math.round(c.values[k]!)}</span>
                  </div>
                </td>
                <td className="pl-2 text-right text-gray-500 tabular-nums">×{Math.round((weights[k] * 100) / sum)}%</td>
                <td className="pl-2 text-right font-bold tabular-nums">+{((weights[k] * c.values[k]!) / sum).toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <ul className="text-sm space-y-0.5">
        {c.reasons.map(r => <li key={r[0]} className="flex gap-1.5"><span aria-hidden="true" className="text-brand font-bold">✓</span>{msg(r)}</li>)}
        {c.tradeoff && <li className="flex gap-1.5 text-gray-600"><span aria-hidden="true" className="font-bold">↔</span><span><b>{t('Trade-off')}:</b> {msg(c.tradeoff)}</span></li>}
        {[...c.problems, ...c.warnings].map(m => <li key={m[0]} className="flex gap-1.5 text-xs font-semibold text-ember"><span aria-hidden="true">⚠</span>{msg(m)}</li>)}
      </ul>

      {chips && (
        <div className="flex flex-wrap items-center gap-1" aria-label={t('Skill evidence')}>
          {chips.map(o => (
            <span key={o.id} title={`${criterion(o.id)}: ${o.tier ?? t('Not rated')}`}
              className={`${pill} ${o.tier ? TIER_BADGE[o.tier] : 'border border-dashed text-gray-500'}`}>{o.id} {o.tier ?? '–'}</span>
          ))}
        </div>
      )}

      {task !== 'mix' && task !== 'internal' && (
        <div className="flex flex-wrap gap-1 text-xs">
          <span className={`${pill} bg-gray-100 text-gray-700`}>{t('Same title')}: {c.sameTitle.length
            ? [...new Set(c.sameTitle.map(x => `${t(ROLE_LABEL[x.role])} (${(x.formats.length ? x.formats : ['unknown' as const]).map(f => t(FORMAT_LABEL[f])).join(' + ')})`))].slice(0, 3).join(', ')
            : t(library ? 'No recorded history' : 'Unknown')}</span>
          {c.pool === 'editor' && c.genreTitles.map(g => (
            <span key={g.genre} className={`${pill} bg-gray-100 text-gray-700`}>{g.genre}: {g.titles.length ? g.titles.join(', ') : t('No recorded history')}</span>
          ))}
        </div>
      )}
      {task === 'mix' && (
        <p className="text-xs text-gray-700">
          <b>{t('Review context (not scored)')}:</b>{' '}
          {[
            ...TECHNICAL_BASELINE.filter(x => MIX_CONTEXT.includes(x.id)).map(x => `${t(x.label)}: ${evaluation?.baseline?.[x.id] ? t(BASELINE_LABEL[evaluation.baseline[x.id]!]) : t('Not recorded')}`),
            ...HANDOFF_STANDARDS.map(x => `${x.id} ${t(x.label)}: ${evaluation?.handoff?.[x.id] ? t(HANDOFF_LABEL[evaluation.handoff[x.id]!]) : t('Not recorded')}`),
          ].join(' · ')}
        </p>
      )}

      <details className="text-xs">
        <summary className="cursor-pointer font-bold">{t('Why this match?')}</summary>
        <div className="mt-2 space-y-2.5 text-gray-700">
          {c.skill && skillWeights && c.skill.observed.length > 0 && (
            <table className="w-full text-left">
              <thead><tr className="text-gray-500 border-b">{['Skill', 'Rating', 'Points', 'Weight'].map(h => <th key={h} className="py-1 pr-2 font-semibold">{t(h)}</th>)}</tr></thead>
              <tbody>{c.skill.observed.map(o => (
                <tr key={o.id} className="border-b border-gray-100">
                  <td className="py-1 pr-2 w-full">{o.id} · {criterion(o.id)}</td>
                  <td className="pr-2"><span className={`${pill} ${TIER_BADGE[o.tier]}`}>{o.tier}</span></td>
                  <td className="pr-2 text-right tabular-nums">{TIER_POINTS[o.tier as 'B']}</td>
                  <td className="text-right tabular-nums">{+skillWeights[o.id].toFixed(1)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {([
              ['Index', c.score === null ? t('No index: this card is not part of a comparison.') : t('sum of (weight × value) ÷ {sum}', { sum })],
              ['Workload room', c.values.W !== null && t('({free} free − {need}) ÷ {capacity} capacity', { free: hours(c.confirmedFree), need: hours(c.need), capacity: hours(c.capacity) })],
              ['Genre experience', c.values.G !== null && c.genreTitles.map(g => t('{genre}: {count} of 3 other titles', { genre: g.genre, count: g.titles.length })).join(' · ')],
              ['Same title', task !== 'mix' && task !== 'internal' && library && (c.sameTitle.length
                ? [...new Set(c.sameTitle.map(x => titleName(x.titleId)))].join(', ') : t('No recorded history (not proof of inexperience)'))],
              ['Also recorded', c.alsoRecorded.map(msg).join(' · ')],
              ['Coverage', t('{done}/{total} days confirmed · {from} → {to}', { done: c.confirmedDays, total: c.workingDays, from: day(range[0]), to: day(range[1]) })],
              ['Data dates', t('Evaluation {evaluation} · Library {library} · Tracker {snapshot} · availability has no date', { evaluation: stamp(evaluation?.updatedAt), library: stamp(importedAt), snapshot: stamp(snapshotAt) })],
            ] as [string, string | false][]).map(([k, v]) => v && (
              <React.Fragment key={k}><dt className="font-semibold text-gray-500">{t(k)}</dt><dd>{v}</dd></React.Fragment>
            ))}
          </dl>
          <p className="text-[11px] text-gray-500">{t('A relative fit for this one task, out of 100. Not a chance of success and not a rating of the person.')}</p>
          <details className="text-[11px] text-gray-500">
            <summary className="cursor-pointer">{t('What is never scored')}</summary>
            <p className="mt-1">{t('Reliability, level or seniority, personality, age, leave reasons, producer feedback, notes, disciplinary data, sample ratings, logged hours, episode or revision counts.')}</p>
          </details>
        </div>
      </details>
      {c.slots.length > 0 && (
        <button type="button" onClick={onPreview} className={c.group === 'suggested' ? primaryBtn : secondaryBtn}>
          {t(c.covered < c.need ? 'Preview split support' : conditional || c.group === 'review' ? 'Preview allocation (conditional)' : 'Preview allocation')}
        </button>
      )}
    </article>
  );
};
