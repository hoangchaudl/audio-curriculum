// Fake data for trying the Resource Planner against the LOCAL emulators.
// Run by `npm run preview:planner`. Cannot reach the real project: demo- id, 127.0.0.1 only.
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';

const PROJECT = 'demo-audio-curriculum';
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099'}`;
const PASSWORD = 'preview-only-123'; // emulator accounts only

const people = [
  ['planner', 'Demo Planner', 'admin', 'leadership'],
  ['an', 'Demo An', 'member', 'sound_designer'],
  ['binh', 'Demo Bình', 'member', 'sound_designer'],
  ['cuong', 'Demo Cường', 'member', 'sound_designer'],
  ['dung', 'Demo Dũng', 'member', 'sound_designer'],
  ['eng.one', 'Demo Engineer Một', 'member', 'audio_engineer'],
  ['eng.two', 'Demo Engineer Hai', 'member', 'audio_engineer'],
];
const email = (id) => `${id}@preview.test`;

const post = async (path, body) => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Auth emulator: ${j.error?.message ?? r.status}`);
  return j;
};
for (const [id] of people) {
  const { localId } = await post('accounts:signUp?key=demo', { email: email(id), password: PASSWORD });
  await post(`projects/${PROJECT}/accounts:update`, { localId, emailVerified: true });
}

const env = await initializeTestEnvironment({
  projectId: PROJECT,
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
});
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  const put = (path, data) => setDoc(doc(db, path), data);
  for (const [id, name, role, title] of people) {
    await put(`operationsMembers/${email(id)}`, { email: email(id), name, role, title, active: true, updatedAt: new Date(), updatedBy: 'seed' });
  }

  const task = async (title, label, stage, hours, due, extra = {}) => {
    const titleId = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const deliverableId = `${titleId}.trailer.${label.toLowerCase()}`;
    const id = `${deliverableId}.${stage}`;
    await put(`plannerTasks/${id}`, {
      id, title, titleId, kind: 'trailer', label, deliverableId, stage, scope: 'production', estimatedMinutes: hours * 60, actualMinutes: null,
      due, sheetDue: stage === 'creative' ? due : '', trackerDue: '', dueReason: '', assetsReady: true, version: 1, handoffVersion: 0, genreTags: [], ...extra,
    });
    return { id, title, label, stage };
  };
  const t1 = await task('Paper Lanterns', 'T1', 'creative', 6, '2026-12-31');
  const m1 = await task('Paper Lanterns', 'T1', 'mix', 3, '2027-01-04');
  await task('Paper Lanterns', 'T2', 'creative', 6, '2027-01-07');
  await task('Paper Lanterns', 'T2', 'mix', 2, '2027-01-08');
  await task('Tidal Courier', 'T4', 'creative', 6, '2027-01-04', { trackerDue: '2027-01-04' });
  await task('Tidal Courier', 'T4', 'mix', 2, '');
  await task('Tidal Courier', 'T4B', 'creative', 4, '', { assetsReady: false });
  const t5 = await task('Night Orchard', 'T7', 'creative', 8, '2026-12-30');

  const book = async (id, t, who, date, hours, state = 'draft', source = 'hub') => put(`plannerBookings/${id}`, {
    id, taskId: t.id, title: t.title, label: t.label, stage: t.stage, scope: 'production', memberId: email(who), date, minutes: hours * 60,
    role: 'primary', source, state, removal: '', locked: state === 'verified', visible: state === 'verified', externalId: '',
  });
  await book('b1', t1, 'an', '2026-12-28', 4, 'verified', 'tracker');
  await book('b2', t1, 'an', '2026-12-29', 2);
  await book('b3', m1, 'eng.one', '2026-12-30', 3, 'approved');
  await book('b4', t5, 'binh', '2026-12-28', 5, 'verified', 'tracker');

  const day = (who, date, extra = {}) => put(`plannerDays/${email(who)}_${date}`, {
    id: `${email(who)}_${date}`, memberId: email(who), date, capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 0, wfh: false, ...extra,
  });
  for (const who of ['an', 'eng.one', 'eng.two']) for (const d of ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']) await day(who, d);
  await day('binh', '2026-12-28', { wfh: true });
  await day('binh', '2026-12-29', { ptoMinutes: 480 });
  await day('binh', '2026-12-30', { ptoMinutes: 240 });
  await day('cuong', '2026-12-28', { meetingMinutes: 90 });
  for (const who of people.map((p) => p[0])) await day(who, '2027-01-01', { capacityMinutes: 0 });
  for (const who of ['an', 'binh', 'cuong', 'eng.one', 'eng.two']) {
    for (const d of ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']) await day(who, d);
  }
  await day('binh', '2026-12-31');
  for (const d of ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']) await day('cuong', d, d === '2026-12-28' ? { meetingMinutes: 90 } : {});

  // Delivery timeline: milestones with their own deadlines, split between people by category.
  const milestone = async (title, label, name, due, work, extra = {}) => {
    const titleId = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const id = `${titleId}.${label.toLowerCase()}.${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    await put(`plannerDeliverables/${id}`, {
      id, titleId, title, label, milestone: name, due, dueTime: '', ownerId: email('an'), priority: '', delivered: '', cancelled: false,
      prerequisiteId: '', blocker: '', notes: '', link: '', ...extra,
    });
    for (const [category, stage, need, who, date, booked] of work) {
      const taskId = `${id}.${stage}.${category.toLowerCase()}`;
      await put(`plannerTasks/${taskId}`, {
        id: taskId, title, titleId, kind: 'episode', label, deliverableId: id, stage, category, scope: 'production', estimatedMinutes: need * 60, actualMinutes: null,
        due, sheetDue: '', trackerDue: '', dueReason: '', assetsReady: true, version: 1, handoffVersion: 0, genreTags: [],
      });
      if (booked) await book(`${taskId}.${date}`, { id: taskId, title, label, stage }, who, date, booked);
    }
    return id;
  };
  await milestone('Fog Harbor', 'E68', 'C R1', '2026-12-29', [['Dialogue', 'creative', 4, 'dung', '2026-12-28', 4], ['SFX', 'creative', 4, 'cuong', '2026-12-28', 4], ['Mix', 'mix', 2, 'eng.two', '2026-12-29', 2]]);
  const cr1 = await milestone('Silver Tails', 'E55', 'C R1', '2026-12-31', [['Dialogue', 'creative', 4, 'dung', '2026-12-29', 4], ['SFX', 'creative', 6, 'an', '2026-12-30', 4]]);
  await milestone('Silver Tails', 'E55', 'F', '2026-12-31', [['Mix', 'mix', 4, 'eng.two', '2026-12-31', 4], ['QC', 'revise', 2, 'dung', '2026-12-31', 2]], { prerequisiteId: cr1 });
  await milestone('Copper Nanny', 'E13', 'Int CR1', '2026-12-30', [['Dialogue', 'creative', 5, 'dung', '2026-12-30', 3]], { blocker: 'Waiting for framelock' });

  // Smart matching inputs: fictional titles, self-reported credits and official ratings.
  const libTitle = (id, name, genreTags) => put(`libraryTitles/${id}`, {
    id, name, aliases: [], genreTags, category: '', sources: [], namingCode: '', complexity: '', musicDirection: '', soundDirection: '', references: [], reviewed: true, v: 1,
  });
  await libTitle('paper-lanterns', 'Paper Lanterns', ['Fantasy', 'Romance']);
  await libTitle('tidal-courier', 'Tidal Courier', ['Action']);
  await libTitle('night-orchard', 'Night Orchard', ['Thriller']);
  for (const [id, name, genre] of [['glass-harbor', 'Glass Harbor', 'Romance'], ['ember-atlas', 'Ember Atlas', 'Fantasy'], ['moth-crown', 'Moth Crown', 'Fantasy'], ['salt-letters', 'Salt Letters', 'Romance'], ['iron-tide', 'Iron Tide', 'Action']]) {
    await libTitle(id, name, [genre]);
  }
  let n = 0;
  const credit = (who, titleId, role = 'creative', formats = ['trailer']) => put(`libraryCredits/c${++n}`, {
    id: `c${n}`, memberId: email(who), memberName: who, titleId, role, status: 'done', formats, scope: '', note: '', archived: false, edited: false, src: null, v: 1,
  });
  for (const t of ['paper-lanterns', 'glass-harbor', 'ember-atlas', 'moth-crown']) await credit('an', t);
  for (const t of ['salt-letters', 'iron-tide', 'tidal-courier']) await credit('binh', t);
  await credit('binh', 'paper-lanterns', 'creative', ['episode']);
  await credit('cuong', 'glass-harbor', 'sfx_support', ['pilot']);
  await credit('cuong', 'iron-tide');
  await credit('eng.one', 'paper-lanterns', 'mix');

  const rate = (who, tiers) => put(`operationsEvaluations/${email(who)}`, {
    email: email(who), mastery: Object.fromEntries(['A1', 'A2', 'B1', 'B2', 'B3', 'B4', 'C1', 'C2'].map((id, i) => [id, tiers[i]])),
    reliability: {}, handoff: { P1: 'pass', P2: 'pass' }, baseline: { dialogueLevel: 'independent', delivery: 'supported' },
    capstoneCorroborated: false, level: '', updatedBy: 'seed', updatedAt: new Date(),
  });
  const x = 'not_observed';
  await rate('an', ['A', 'B', 'B', 'A', 'B', 'A', 'S', 'B']);
  await rate('binh', ['B', 'A', 'B', 'C', 'B', 'B', 'A', x]);
  await rate('cuong', ['B', x, x, x, x, x, x, x]);
  await rate('eng.one', ['B', 'B', 'A', 'A', 'A', 'B', 'B', 'B']);

  // SEED_BATCH=1: a large fictional batch for Auto Allocate: 30 Creative + 30 Mix, 9 people, 15 working days.
  if (process.env.SEED_BATCH) {
    for (const [id, name] of [['giang', 'Demo Giang'], ['ha', 'Demo Hà'], ['khanh', 'Demo Khánh']]) {
      await put(`operationsMembers/${email(id)}`, { email: email(id), name, role: 'member', title: 'sound_designer', active: true, updatedAt: new Date(), updatedBy: 'seed' });
    }
    const workdays = [];
    for (let t = Date.parse('2026-12-28'); workdays.length < 15; t += 86400000) if (new Date(t).getUTCDay() % 6) workdays.push(new Date(t).toISOString().slice(0, 10));
    const everyone = ['an', 'binh', 'cuong', 'dung', 'eng.one', 'eng.two', 'giang', 'ha', 'khanh'];
    // Keeps the PTO and meetings seeded above; dung stays unconfirmed in the first week.
    for (const who of everyone) for (const [i, d] of workdays.entries()) {
      if (i < 4 && ['an', 'binh', 'cuong', 'eng.one', 'eng.two'].includes(who)) continue;
      if (who === 'dung' && i < 5) continue;
      await day(who, d, d === '2027-01-01' ? { capacityMinutes: 0 } : {});
    }
    for (let i = 0; i < 30; i++) {
      const name = `Batch Show ${String(i + 1).padStart(2, '0')}`, due = workdays[5 + (i % 10)];
      await task(name, 'T1', 'creative', 4 + (i % 4) * 2, due, { genreTags: [['Action', 'Romance', 'Fantasy', 'Comedy'][i % 4]] });
      await task(name, 'T1', 'mix', 2 + (i % 2), due);
    }
    for (const who of ['giang', 'ha', 'khanh', 'dung']) await rate(who, who === 'ha' ? ['A', 'A', 'A', 'B', 'B', 'B', 'A', 'B'] : ['B', 'B', 'C', 'B', 'B', 'C', 'B', 'B']);
  }
});
await env.cleanup();

console.log(`\nPreview ready:  http://localhost:${process.env.PORT || 3000}/audiohub/#/planner`);
console.log(`Planner: ${email('planner')}   Member: ${email('an')}   Password: ${PASSWORD}\n`);
