// Firestore rules tests for the Audio Operations workspace. Local emulator
// only (demo- project id), fake accounts.
//
//   npm run test:rules
//
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';

let env;
// Every Operations caller signs in with a verified email: memberships are keyed by it.
const emailOf = (uid) => `${uid.toLowerCase()}@story.co`;
const as = (uid) => env.authenticatedContext(uid, { email: emailOf(uid), email_verified: true }).firestore();
const seed = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));
const member = (uid, role, active = true, title) => ({ email: emailOf(uid), name: uid, role, ...(title ? { title } : {}), active, updatedAt: new Date(), updatedBy: 'admin' });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-audio-curriculum',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const content = (uid, extra = {}) => ({
  type: 'sop', status: 'draft', title: 'Mix handoff', summary: '', body: '# Steps', category: 'Mixing',
  workflows: ['WEBTOON'], owner: 'Audio', effectiveDate: '', links: [{ label: 'Doc', url: 'https://example.com' }], items: [],
  createdBy: uid, createdAt: serverTimestamp(), updatedBy: uid, updatedAt: serverTimestamp(), ...extra,
});
const edit = (uid, extra = {}) => ({ updatedBy: uid, updatedAt: serverTimestamp(), ...extra });

beforeEach(() => seed(async (db) => {
  const users = {
    trainee: 'sound_designer', opsDesigner: 'sound_designer', editor: 'sound_designer', opsAdmin: 'audio_engineer',
    revoked: 'sound_designer', opsLeader: 'sound_designer', reviewer: 'reviewer', leader: 'leadership', engineer: 'audio_engineer', admin: 'admin',
  };
  for (const [id, role] of Object.entries(users)) await setDoc(doc(db, `users/${id}`), { id, role, name: id, email: emailOf(id) });
  await setDoc(doc(db, `operationsMembers/${emailOf('opsDesigner')}`), member('opsDesigner', 'member'));
  await setDoc(doc(db, `operationsMembers/${emailOf('editor')}`), member('editor', 'editor'));
  await setDoc(doc(db, `operationsMembers/${emailOf('opsLeader')}`), member('opsLeader', 'leadership'));
  await setDoc(doc(db, `operationsMembers/${emailOf('opsAdmin')}`), member('opsAdmin', 'admin'));
  await setDoc(doc(db, `operationsMembers/${emailOf('revoked')}`), member('revoked', 'editor', false));
  await setDoc(doc(db, `operationsMembers/${emailOf('noProfile')}`), member('noProfile', 'admin'));
  await setDoc(doc(db, `operationsMembers/${emailOf('weird')}`), member('weird', 'owner'));
  await setDoc(doc(db, `operationsMembers/${emailOf('producer')}`), member('producer', 'member', true, 'story_producer'));
  await setDoc(doc(db, `operationsMembers/${emailOf('leadTitle')}`), member('leadTitle', 'member', true, 'leadership'));
  await setDoc(doc(db, 'users/weird'), { id: 'weird', role: 'sound_designer' });
  const base = { ...content('editor'), createdAt: new Date(), updatedAt: new Date() };
  await setDoc(doc(db, 'operationsContent/pub'), { ...base, status: 'published', publishedAt: new Date(), publishedBy: 'admin' });
  await setDoc(doc(db, 'operationsContent/draft'), base);
  await setDoc(doc(db, 'operationsContent/old'), { ...base, status: 'archived' });
  await setDoc(doc(db, 'operationsLeadership/lpub'), { ...base, status: 'published', publishedAt: new Date(), publishedBy: 'admin' });
  await setDoc(doc(db, 'operationsLeadership/ldraft'), base);
  // Curriculum content an Operations membership must not unlock.

  await setDoc(doc(db, 'modules/adv'), { id: 'adv', category: 'Advanced', restricted: true });
}));

const published = (db) => query(collection(db, 'operationsContent'), where('status', '==', 'published'));

describe('operations: who gets in', () => {
  it('a trainee without membership is denied, even for published content', async () => {
    const t = as('trainee');
    await assertFails(getDocs(published(t)));
    await assertFails(getDoc(doc(t, 'operationsContent/pub')));
    await assertFails(getDocs(collection(t, 'operationsMembers')));
    await assertSucceeds(getDoc(doc(t, `operationsMembers/${emailOf('trainee')}`))); // own (missing) membership
  });
  it('Curriculum roles alone grant nothing (reviewer, leadership, engineer)', async () => {
    for (const uid of ['reviewer', 'leader', 'engineer']) await assertFails(getDocs(published(as(uid))));
  });
  it('an explicitly authorized sound designer reads published content; their Curriculum role is unchanged', async () => {
    await assertSucceeds(getDocs(published(as('opsDesigner'))));
    await assertSucceeds(getDoc(doc(as('opsDesigner'), 'operationsContent/pub')));
    const profile = await getDoc(doc(as('opsDesigner'), 'users/opsDesigner'));
    assert.equal(profile.data().role, 'sound_designer');
  });
  it('a member without a Training Program profile can read (Hub-only, Google sign-in)', async () => {
    await assertSucceeds(getDocs(published(as('noProfile'))));
  });
  it('missing, inactive or invalid membership denies access', async () => {
    await assertFails(getDocs(published(as('revoked'))));
    await assertFails(getDocs(published(as('weird')))); // unknown role
    // Unverified email: the membership doesn't count.
    const unverified = env.authenticatedContext('opsDesigner', { email: emailOf('opsDesigner'), email_verified: false }).firestore();
    await assertFails(getDocs(published(unverified)));
    await assertFails(getDocs(published(env.unauthenticatedContext().firestore())));
  });
  it('revocation applies on the next read', async () => {
    await assertSucceeds(getDocs(published(as('opsDesigner'))));
    await assertSucceeds(updateDoc(doc(as('admin'), `operationsMembers/${emailOf('opsDesigner')}`), edit('admin', { active: false })));
    await assertFails(getDocs(published(as('opsDesigner'))));
    await assertFails(getDoc(doc(as('opsDesigner'), 'operationsContent/pub')));
  });
});

describe('operations: members', () => {
  it('read published only; drafts and archived are denied by id and by query', async () => {
    const m = as('opsDesigner');
    await assertFails(getDoc(doc(m, 'operationsContent/draft')));
    await assertFails(getDoc(doc(m, 'operationsContent/old')));
    await assertFails(getDocs(collection(m, 'operationsContent')));
    await assertFails(getDocs(query(collection(m, 'operationsContent'), where('status', '==', 'draft'))));
  });
  it('cannot write content', async () => {
    const m = as('opsDesigner');
    await assertFails(setDoc(doc(m, 'operationsContent/new'), content('opsDesigner')));
    await assertFails(updateDoc(doc(m, 'operationsContent/pub'), edit('opsDesigner', { title: 'x' })));
    await assertFails(deleteDoc(doc(m, 'operationsContent/pub')));
  });
});

describe('operations: editors', () => {
  it('create and edit drafts, and read drafts', async () => {
    const e = as('editor');
    await assertSucceeds(setDoc(doc(e, 'operationsContent/new'), content('editor')));
    await assertSucceeds(updateDoc(doc(e, 'operationsContent/new'), edit('editor', { title: 'Better title' })));
    await assertSucceeds(getDocs(collection(e, 'operationsContent')));
    await assertSucceeds(updateDoc(doc(e, 'operationsContent/new'), edit('editor', { username: 'team', password: 'test-only' })));
    await assertFails(updateDoc(doc(e, 'operationsContent/new'), edit('editor', { password: 'x'.repeat(201) })));
    const login = { username: 'team', password: 'test-only' };
    await assertSucceeds(updateDoc(doc(e, 'operationsContent/new'), edit('editor', { logins: [login, login] })));
    await assertFails(updateDoc(doc(e, 'operationsContent/new'), edit('editor', { logins: Array(11).fill(login) })));
    await assertSucceeds(deleteDoc(doc(e, 'operationsContent/new')));
  });
  it('cannot publish, archive, or create pre-published content', async () => {
    const e = as('editor');
    await assertFails(updateDoc(doc(e, 'operationsContent/draft'), edit('editor', { status: 'published' })));
    await assertFails(updateDoc(doc(e, 'operationsContent/draft'), edit('editor', { status: 'archived' })));
    await assertFails(setDoc(doc(e, 'operationsContent/new'), content('editor', { status: 'published' })));
    await assertFails(setDoc(doc(e, 'operationsContent/new'), content('editor', { publishedAt: serverTimestamp(), publishedBy: 'editor' })));
  });
  it('cannot modify or delete the live published (or archived) version', async () => {
    const e = as('editor');
    await assertFails(updateDoc(doc(e, 'operationsContent/pub'), edit('editor', { body: 'sneaky change' })));
    await assertFails(updateDoc(doc(e, 'operationsContent/pub'), edit('editor', { status: 'draft' })));
    await assertFails(updateDoc(doc(e, 'operationsContent/old'), edit('editor', { status: 'draft' })));
    await assertFails(deleteDoc(doc(e, 'operationsContent/pub')));
    // A revision is a separate draft; the published document is untouched.
    await assertSucceeds(setDoc(doc(e, 'operationsContent/rev'), content('editor', { revisionOf: 'pub' })));
  });
  it('rejects forged authorship, bad fields and client timestamps', async () => {
    const e = as('editor');
    await assertFails(setDoc(doc(e, 'operationsContent/n1'), content('editor', { createdBy: 'admin' })));
    await assertFails(setDoc(doc(e, 'operationsContent/n2'), content('editor', { updatedAt: new Date() })));
    await assertFails(setDoc(doc(e, 'operationsContent/n3'), content('editor', { type: 'secret' })));
    await assertFails(setDoc(doc(e, 'operationsContent/n4'), content('editor', { extra: true })));
    await assertFails(setDoc(doc(e, 'operationsContent/n5'), content('editor', { title: '' })));
    await assertFails(setDoc(doc(e, 'operationsContent/n6'), content('editor', { workflows: ['Netflix'] })));
    await assertFails(updateDoc(doc(e, 'operationsContent/draft'), edit('editor', { createdBy: 'editor2' })));
  });
});

describe('operations: admins', () => {
  it('Curriculum admins and Operations admins publish, archive and edit live content', async () => {
    for (const uid of ['admin', 'opsAdmin']) {
      const a = as(uid);
      await assertSucceeds(updateDoc(doc(a, 'operationsContent/draft'), edit(uid, { status: 'published', publishedAt: serverTimestamp(), publishedBy: uid })));
      await assertSucceeds(updateDoc(doc(a, 'operationsContent/draft'), edit(uid, { body: 'live fix' })));
      await assertSucceeds(updateDoc(doc(a, 'operationsContent/draft'), edit(uid, { status: 'archived' })));
      await assertSucceeds(updateDoc(doc(a, 'operationsContent/draft'), edit(uid, { status: 'draft' })));
    }
  });
  it('publish a revision over the original atomically', async () => {
    await seed((db) => setDoc(doc(db, 'operationsContent/rev'), { ...content('editor', { revisionOf: 'pub', body: 'v2' }), createdAt: new Date(), updatedAt: new Date() }));
    const a = as('opsAdmin');
    const batch = writeBatch(a);
    batch.update(doc(a, 'operationsContent/pub'), edit('opsAdmin', { body: 'v2', status: 'published', publishedAt: serverTimestamp(), publishedBy: 'opsAdmin' }));
    batch.delete(doc(a, 'operationsContent/rev'));
    await assertSucceeds(batch.commit());
  });
  it('cannot forge publication stamps without publishing', async () => {
    await assertFails(updateDoc(doc(as('admin'), 'operationsContent/draft'), edit('admin', { publishedAt: serverTimestamp(), publishedBy: 'admin' })));
  });
  it('manage memberships: grant, change role, revoke', async () => {
    const a = as('opsAdmin');
    const email = emailOf('trainee');
    await assertSucceeds(getDocs(collection(a, 'operationsMembers')));
    await assertSucceeds(setDoc(doc(a, `operationsMembers/${email}`), { email, name: 'T', role: 'member', active: true, ...edit('opsAdmin') }));
    await assertSucceeds(getDocs(published(as('trainee'))));
    await assertSucceeds(updateDoc(doc(a, `operationsMembers/${email}`), edit('opsAdmin', { role: 'editor' })));
    await assertSucceeds(updateDoc(doc(as('admin'), `operationsMembers/${email}`), edit('admin', { active: false })));
    await assertFails(getDocs(published(as('trainee'))));
  });
  it('membership documents are validated', async () => {
    const a = as('admin');
    const email = emailOf('trainee');
    const ok = { email, role: 'member', active: true, ...edit('admin') };
    await assertFails(setDoc(doc(a, `operationsMembers/${email}`), { ...ok, role: 'owner' }));
    await assertFails(setDoc(doc(a, `operationsMembers/${email}`), { ...ok, email: 'other@story.co' }));
    await assertFails(setDoc(doc(a, 'operationsMembers/Trainee@story.co'), { ...ok, email: 'Trainee@story.co' }));
    await assertFails(setDoc(doc(a, `operationsMembers/${email}`), { ...ok, active: 'yes' }));
    await assertFails(setDoc(doc(a, `operationsMembers/${email}`), { ...ok, curriculumRole: 'admin' }));
    await assertFails(setDoc(doc(a, `operationsMembers/${email}`), { ...ok, title: 'producer' }));
    await assertSucceeds(setDoc(doc(a, `operationsMembers/${email}`), { ...ok, title: 'story_producer' }));
  });
});

describe('operations: escalation', () => {
  it('nobody grants themselves membership or raises their own role', async () => {
    const t = as('trainee');
    const email = emailOf('trainee');
    await assertFails(setDoc(doc(t, `operationsMembers/${email}`), { email, role: 'admin', active: true, ...edit('trainee') }));
    await assertFails(updateDoc(doc(as('editor'), `operationsMembers/${emailOf('editor')}`), edit('editor', { role: 'admin' })));
    await assertFails(updateDoc(doc(as('revoked'), `operationsMembers/${emailOf('revoked')}`), edit('revoked', { active: true })));
    await assertFails(setDoc(doc(as('opsDesigner'), `operationsMembers/${emailOf('trainee')}`), { email: emailOf('trainee'), role: 'member', active: true, ...edit('opsDesigner') }));
    // Members can't see other people's memberships.
    await assertFails(getDoc(doc(as('opsDesigner'), `operationsMembers/${emailOf('editor')}`)));
    await assertFails(getDocs(collection(as('editor'), 'operationsMembers')));
  });
  it('Operations access grants no Curriculum access', async () => {
    for (const uid of ['opsAdmin', 'editor', 'opsDesigner']) {
      const db = as(uid);
      await assertFails(updateDoc(doc(db, `users/${uid}`), { role: 'admin' }));
      await assertFails(setDoc(doc(db, 'categories/x'), { id: 'x', name: 'X', order: 9, restricted: false }));
    }
    // Sound-designer Ops admin/editor: still no roster and no locked lessons.
    for (const uid of ['editor', 'opsDesigner']) {
      await assertFails(getDocs(collection(as(uid), 'users')));
      await assertFails(getDoc(doc(as(uid), 'modules/adv')));
    }
    await assertFails(getDocs(collection(as('opsAdmin'), 'programOutcomes')));
  });
});

describe('operations: workshops and title assignments', () => {
  it('editors draft the new types, admins publish, members read but cannot edit', async () => {
    for (const type of ['workshop', 'naming']) {
      const fields = type === 'naming' ? { namingCode: 'TEST', namingPattern: '{title}_EP{episode}', assignees: emailOf('opsDesigner') } : {};
      await assertSucceeds(setDoc(doc(as('editor'), `operationsContent/${type}`), content('editor', { type, ...fields })));
      await assertFails(getDoc(doc(as('opsDesigner'), `operationsContent/${type}`)));
      await assertFails(updateDoc(doc(as('editor'), `operationsContent/${type}`), edit('editor', { status: 'published' })));
      await assertSucceeds(updateDoc(doc(as('admin'), `operationsContent/${type}`), edit('admin', { status: 'published', publishedAt: serverTimestamp(), publishedBy: 'admin' })));
      await assertSucceeds(getDoc(doc(as('opsDesigner'), `operationsContent/${type}`)));
      await assertFails(updateDoc(doc(as('opsDesigner'), `operationsContent/${type}`), edit('opsDesigner', { title: 'Changed' })));
    }
  });
  it('rejects missing, oversized or incorrectly typed naming settings', async () => {
    const ref = doc(as('editor'), 'operationsContent/naming');
    const valid = { type: 'naming', namingCode: 'TEST', namingPattern: '{title}', assignees: emailOf('opsDesigner') };
    for (const bad of [{ namingCode: '' }, { namingCode: 123 }, { namingPattern: 'x'.repeat(201) }, { assignees: [] }, { assignees: 'x'.repeat(5001) }]) {
      await assertFails(setDoc(ref, content('editor', { ...valid, ...bad })));
    }
    await assertFails(setDoc(ref, content('editor', { type: 'naming' })));
    await assertSucceeds(setDoc(ref, content('editor', valid)));
  });
});

describe('operations: leadership-only documents', () => {
  const lead = (db) => query(collection(db, 'operationsLeadership'), where('status', '==', 'published'));
  it('members and editors cannot read them, by id or query', async () => {
    for (const uid of ['opsDesigner', 'editor']) {
      await assertFails(getDoc(doc(as(uid), 'operationsLeadership/lpub')));
      await assertFails(getDocs(lead(as(uid))));
      await assertFails(getDocs(collection(as(uid), 'operationsLeadership')));
    }
  });
  it('leadership reads published ones, not drafts, and can still read team content', async () => {
    const l = as('opsLeader');
    await assertSucceeds(getDocs(lead(l)));
    await assertSucceeds(getDoc(doc(l, 'operationsLeadership/lpub')));
    await assertFails(getDoc(doc(l, 'operationsLeadership/ldraft')));
    await assertFails(getDocs(collection(l, 'operationsLeadership')));
    await assertSucceeds(getDocs(published(l)));
    await assertFails(getDocs(collection(l, 'operationsContent')));
  });
  it('leadership cannot write; only admins author them', async () => {
    const l = as('opsLeader');
    await assertFails(setDoc(doc(l, 'operationsLeadership/n'), content('opsLeader')));
    await assertFails(updateDoc(doc(l, 'operationsLeadership/ldraft'), edit('opsLeader', { title: 'x' })));
    await assertFails(setDoc(doc(as('editor'), 'operationsLeadership/n'), content('editor')));
    const a = as('opsAdmin');
    await assertSucceeds(setDoc(doc(a, 'operationsLeadership/n'), content('opsAdmin')));
    await assertSucceeds(updateDoc(doc(a, 'operationsLeadership/n'), edit('opsAdmin', { status: 'published', publishedAt: serverTimestamp(), publishedBy: 'opsAdmin' })));
    await assertSucceeds(getDocs(collection(a, 'operationsLeadership')));
    await assertSucceeds(deleteDoc(doc(a, 'operationsLeadership/n')));
  });
});

describe('operations: SDPF evaluations', () => {
  const evaluation = (uid, extra = {}) => ({
    email: emailOf('opsDesigner'), mastery: { A1: 'B' }, reliability: { consistency: 'pass' },
    handoff: { P1: 'pass' }, baseline: { proTools: 'independent' }, capstoneCorroborated: false,
    level: 'junior', notes: '', updatedBy: uid, updatedAt: serverTimestamp(), ...extra,
  });
  it('members and editors cannot read or write evaluations, even their own', async () => {
    await setDoc(doc(as('opsAdmin'), `operationsEvaluations/${emailOf('opsDesigner')}`), evaluation('opsAdmin'));
    for (const uid of ['opsDesigner', 'editor']) {
      await assertFails(getDoc(doc(as(uid), `operationsEvaluations/${emailOf('opsDesigner')}`)));
      await assertFails(getDocs(collection(as(uid), 'operationsEvaluations')));
      await assertFails(setDoc(doc(as(uid), `operationsEvaluations/${emailOf(uid)}`), evaluation(uid)));
    }
  });
  it('leadership create an evaluation once; only admins change or delete it', async () => {
    const path = `operationsEvaluations/${emailOf('opsDesigner')}`;
    await assertSucceeds(setDoc(doc(as('opsLeader'), path), evaluation('opsLeader')));
    await assertSucceeds(getDocs(collection(as('opsLeader'), 'operationsEvaluations')));
    await assertFails(setDoc(doc(as('opsLeader'), path), evaluation('opsLeader', { notes: 'edit' })));
    await assertFails(deleteDoc(doc(as('opsLeader'), path)));
    await assertSucceeds(setDoc(doc(as('opsAdmin'), path), evaluation('opsAdmin', { notes: 'edit' })));
    await assertSucceeds(deleteDoc(doc(as('opsAdmin'), path)));
  });
  it('rejects an email mismatch, an unknown tier/status, or a wrong doc id', async () => {
    const ref = doc(as('opsAdmin'), `operationsEvaluations/${emailOf('opsDesigner')}`);
    await assertFails(setDoc(ref, evaluation('opsAdmin', { email: emailOf('editor') })));
    await assertFails(setDoc(ref, evaluation('opsAdmin', { mastery: { A1: 'Z' } })));
    await assertFails(setDoc(ref, evaluation('opsAdmin', { level: 'expert' })));
    await assertFails(setDoc(ref, evaluation('opsAdmin', { extra: 'nope' })));
    await assertFails(setDoc(ref, evaluation('opsAdmin', { producerNotes: 123 })));
    await assertSucceeds(setDoc(ref, evaluation('opsAdmin')));
    await assertSucceeds(setDoc(ref, evaluation('opsAdmin', { producerNotes: 'Shipped a day late, client happy with the mix.' })));
  });
});

describe('operations: per-sample evaluations', () => {
  const sample = (uid, extra = {}) => ({
    email: emailOf('opsDesigner'), sample: 'EP 24 Uno', link: 'https://example.com/ep24',
    mastery: { A1: 'B' }, reliability: { consistency: 'pass' }, handoff: { P1: 'pass' }, baseline: { proTools: 'independent' },
    notes: '', updatedBy: uid, updatedAt: serverTimestamp(), ...extra,
  });
  const asEmail = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
  it('leadership and admins create and read samples; only admins update or delete', async () => {
    for (const uid of ['opsLeader', 'opsAdmin']) {
      const ref = doc(collection(as(uid), 'operationsSampleEvaluations'));
      await assertSucceeds(setDoc(ref, sample(uid)));
      await assertSucceeds(getDoc(ref));
    }
    const mine = doc(collection(as('opsLeader'), 'operationsSampleEvaluations'));
    await assertSucceeds(setDoc(mine, sample('opsLeader')));
    await assertFails(setDoc(doc(as('opsLeader'), mine.path), sample('opsLeader', { notes: 'x' })));
    await assertFails(deleteDoc(doc(as('opsLeader'), mine.path)));
    await assertSucceeds(setDoc(doc(as('opsAdmin'), mine.path), sample('opsAdmin', { notes: 'x' })));
    await assertSucceeds(deleteDoc(doc(as('opsAdmin'), mine.path)));
  });
  it('Curriculum admins (no Hub membership doc) can evaluate too', async () => {
    await assertSucceeds(setDoc(doc(collection(as('admin'), 'operationsSampleEvaluations')), sample('admin')));
    await assertSucceeds(getDocs(collection(as('admin'), 'operationsMembers')));
  });
  it('members and editors cannot touch samples', async () => {
    for (const uid of ['opsDesigner', 'editor']) {
      await assertFails(setDoc(doc(collection(as(uid), 'operationsSampleEvaluations')), sample(uid)));
      await assertFails(getDocs(collection(as(uid), 'operationsSampleEvaluations')));
    }
  });
  it('named evaluators with Hub access create evaluations and samples but cannot edit or delete them; without access nothing', async () => {
    await seed(db => setDoc(doc(db, 'operationsMembers/tuxedo@story.co'), { email: 'tuxedo@story.co', name: 'T', role: 'member', active: true, updatedAt: new Date(), updatedBy: 'admin' }));
    const t = asEmail('tux', 'tuxedo@story.co');
    const made = doc(collection(t, 'operationsSampleEvaluations'));
    await assertSucceeds(setDoc(made, sample('tux')));
    await assertFails(setDoc(made, sample('tux', { notes: 'edit' }))); // no edits after saving
    await assertFails(deleteDoc(made));
    await assertSucceeds(getDocs(collection(t, 'operationsMembers')));
    const evPath = `operationsEvaluations/${emailOf('opsDesigner')}`;
    const evBody = (notes) => ({
      email: emailOf('opsDesigner'), mastery: {}, reliability: {}, handoff: {}, baseline: {}, capstoneCorroborated: false,
      level: '', notes, updatedBy: 'tux', updatedAt: serverTimestamp(),
    });
    await assertSucceeds(setDoc(doc(t, evPath), evBody('')));
    await assertFails(setDoc(doc(t, evPath), evBody('edit'))); // no edits after saving
    await assertFails(deleteDoc(doc(t, evPath)));
    const d = asEmail('duy', 'duyly@story.co'); // no membership
    await assertFails(setDoc(doc(collection(d, 'operationsSampleEvaluations')), sample('duy')));
  });
  it('accepts a sample with every map left empty (the UI default)', async () => {
    const col = collection(as('opsLeader'), 'operationsSampleEvaluations');
    await assertSucceeds(setDoc(doc(col), sample('opsLeader', { mastery: {}, reliability: {}, handoff: {}, baseline: {} })));
  });
  it('rejects a bad link, empty name, unknown tier or extra field', async () => {
    const col = collection(as('opsLeader'), 'operationsSampleEvaluations');
    await assertFails(setDoc(doc(col), sample('opsLeader', { link: 'javascript:alert(1)' })));
    await assertFails(setDoc(doc(col), sample('opsLeader', { link: '' })));
    await assertFails(setDoc(doc(col), sample('opsLeader', { sample: '' })));
    await assertFails(setDoc(doc(col), sample('opsLeader', { mastery: { A1: 'Z' } })));
    await assertFails(setDoc(doc(col), sample('opsLeader', { reliability: { consistency: 'great' } })));
    await assertFails(setDoc(doc(col), sample('opsLeader', { baseline: { proTools: 'expert' } })));
    await assertFails(setDoc(doc(col), sample('opsLeader', { extra: 1 })));
    await assertSucceeds(setDoc(doc(col), sample('opsLeader')));
  });
});

describe('operations: producer feedback', () => {
  const entry = (extra = {}) => ({ tier: 'B', comment: 'Great impact', evidence: 'Ep 3 @ 12:34', ...extra });
  const feedback = (producer, member_, extra = {}) => ({
    producerEmail: emailOf(producer), memberEmail: emailOf(member_),
    criteria: { A1: entry() }, light: { B1: 'Looks fine' },
    updatedBy: producer, updatedAt: serverTimestamp(), ...extra,
  });
  const path = (producer, member_) => `operationsProducerFeedback/${emailOf(producer)}__${emailOf(member_)}`;

  it('Story Producers and Leadership-titled members read the member list and write their own feedback, repeatedly', async () => {
    for (const uid of ['producer', 'leadTitle']) {
      await assertSucceeds(getDocs(collection(as(uid), 'operationsMembers')));
      const ref = doc(as(uid), path(uid, 'opsDesigner'));
      await assertSucceeds(setDoc(ref, feedback(uid, 'opsDesigner')));
      await assertSucceeds(setDoc(ref, feedback(uid, 'opsDesigner', { light: { B1: 'Edited note' } }))); // producers keep editing their own
      await assertSucceeds(getDoc(ref));
    }
  });
  it('a plain member cannot write producer feedback, and cannot read someone else’s', async () => {
    await assertFails(setDoc(doc(as('opsDesigner'), path('opsDesigner', 'opsDesigner')), feedback('opsDesigner', 'opsDesigner')));
    await seed(db => setDoc(doc(db, path('producer', 'opsDesigner')), feedback('producer', 'opsDesigner')));
    await assertFails(getDoc(doc(as('opsDesigner'), path('producer', 'opsDesigner'))));
  });
  it('evaluators read every producer’s feedback but cannot write it; admins can', async () => {
    await seed(db => setDoc(doc(db, path('producer', 'opsDesigner')), feedback('producer', 'opsDesigner')));
    await assertSucceeds(getDocs(collection(as('opsLeader'), 'operationsProducerFeedback')));
    await assertFails(setDoc(doc(as('opsLeader'), path('opsLeader', 'opsDesigner')), feedback('opsLeader', 'opsDesigner')));
    await assertSucceeds(setDoc(doc(as('opsAdmin'), path('producer', 'opsDesigner')), feedback('producer', 'opsDesigner', { light: { B1: 'Admin fix' }, updatedBy: 'opsAdmin' })));
    await assertSucceeds(deleteDoc(doc(as('opsAdmin'), path('producer', 'opsDesigner'))));
  });
  it('cannot impersonate another producer, forge the id, or skip evidence on a comment', async () => {
    await assertFails(setDoc(doc(as('producer'), path('leadTitle', 'opsDesigner')), feedback('producer', 'opsDesigner', { producerEmail: emailOf('leadTitle') })));
    await assertFails(setDoc(doc(as('producer'), 'operationsProducerFeedback/not-the-right-id'), feedback('producer', 'opsDesigner')));
    await assertFails(setDoc(doc(as('producer'), path('producer', 'opsDesigner')), feedback('producer', 'opsDesigner', { criteria: { A1: entry({ evidence: '' }) } })));
    await assertSucceeds(setDoc(doc(as('producer'), path('producer', 'opsDesigner')), feedback('producer', 'opsDesigner', { criteria: { A1: entry({ evidence: '', tier: 'not_observed', comment: '' }) } })));
    await assertFails(setDoc(doc(as('producer'), path('producer', 'opsDesigner')), feedback('producer', 'opsDesigner', { criteria: { B3: entry() } }))); // B3 isn't a producer criterion at all
    await assertFails(setDoc(doc(as('producer'), path('producer', 'opsDesigner')), feedback('producer', 'opsDesigner', { light: { B1: 'ok', B3: 'nope' } })));
  });
});

describe('Handoff & QC content', () => {
  const save = (uid, rev, extra = {}) => setDoc(doc(as(uid), 'operationsHandoff/content'), { json: '{}', rev, updatedBy: uid, updatedAt: serverTimestamp(), ...extra });
  it('lets editors and admins save one step at a time and every Hub role read', async () => {
    await assertSucceeds(save('editor', 1));
    await assertSucceeds(save('opsAdmin', 2));
    await assertFails(save('editor', 2)); // stale editor
    await assertFails(save('editor', 4));
    for (const uid of ['opsDesigner', 'opsLeader', 'editor']) await assertSucceeds(getDoc(doc(as(uid), 'operationsHandoff/content')));
  });
  it('refuses members, outsiders, extra fields, oversized text and deletes', async () => {
    for (const uid of ['opsDesigner', 'opsLeader', 'revoked', 'trainee']) await assertFails(save(uid, 1));
    await assertFails(save('editor', 1, { extra: true }));
    await assertFails(save('editor', 1, { json: 'x'.repeat(200001) }));
    await assertFails(getDoc(doc(as('trainee'), 'operationsHandoff/content')));
    await assertFails(setDoc(doc(as('editor'), 'operationsHandoff/other'), { json: '{}', rev: 1, updatedBy: 'editor', updatedAt: serverTimestamp() }));
    await assertSucceeds(save('editor', 1));
    await assertFails(deleteDoc(doc(as('opsAdmin'), 'operationsHandoff/content')));
  });
});
