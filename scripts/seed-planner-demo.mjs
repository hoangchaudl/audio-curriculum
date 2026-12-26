// Fake data for trying the Resource Planner against the LOCAL emulators.
// Run by `npm run preview:planner`. Cannot reach the real project: demo- id, 127.0.0.1 only.
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';

const PROJECT = 'demo-audio-curriculum';
// `firebase emulators:exec` sets these; the defaults match firebase.json.
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099'}`;
const FIRESTORE_PORT = Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':').pop() || 8080);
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
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: FIRESTORE_PORT },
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
  await task('Tidal Courier', 'T4', 'creative', 6, '2027-01-04');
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
});
await env.cleanup();

console.log(`\nPreview ready:  http://localhost:${process.env.PORT || 3000}/audiohub/#/planner`);
console.log(`Planner: ${email('planner')}   Member: ${email('an')}   Password: ${PASSWORD}\n`);
