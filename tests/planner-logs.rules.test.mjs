// Firestore rules for planner time logs and sheet metadata. Local emulator only, fake accounts.
import { after, before, beforeEach, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

let env;
const emailOf = (uid) => `${uid}@story.co`;
const as = (uid) => env.authenticatedContext(uid, { email: emailOf(uid), email_verified: true }).firestore();
const seed = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));

const booking = (id, extra = {}) => ({
  id, taskId: 't1', title: 'Fake Saga', label: 'T4', stage: 'creative', scope: 'production', memberId: emailOf('member'),
  date: '2026-12-28', minutes: 240, role: 'primary', source: 'hub', state: 'verified', removal: '', locked: true, visible: true, externalId: '', ...extra,
});
const log = (id, extra = {}) => ({
  id, bookingId: 'mine', taskId: 't1', memberId: emailOf('member'), title: 'Fake Saga', label: 'T4', stage: 'creative',
  workDate: '2026-12-28', minutes: 120, type: 'production', reason: '', blocker: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
});
const ref = (db, id) => doc(db, `plannerTimeLogs/${id}`);
const edit = (db, id, extra) => updateDoc(ref(db, id), { updatedAt: serverTimestamp(), ...extra });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-audio-curriculum',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (db) => {
    for (const [uid, role] of [['member', 'member'], ['other', 'member'], ['editor', 'editor'], ['lead', 'leadership']]) {
      await setDoc(doc(db, `operationsMembers/${emailOf(uid)}`), { email: emailOf(uid), name: uid, role, active: true });
    }
    await setDoc(doc(db, 'plannerBookings/mine'), booking('mine'));
    await setDoc(doc(db, 'plannerBookings/draft'), booking('draft', { state: 'draft', visible: false }));
    await setDoc(doc(db, 'plannerBookings/theirs'), booking('theirs', { memberId: emailOf('other') }));
  });
});

describe('planner: time logs', () => {
  it('a member logs several sessions on their own confirmed booking, then edits and deletes them', async () => {
    const db = as('member');
    await assertSucceeds(setDoc(ref(db, 'a'), log('a')));
    await assertSucceeds(setDoc(ref(db, 'b'), log('b', { minutes: 25, type: 'revision', reason: 'notes' })));
    await assertSucceeds(edit(db, 'a', { minutes: 150 }));
    await assertSucceeds(getDocs(query(collection(db, 'plannerTimeLogs'), where('memberId', '==', emailOf('member')))));
    await assertSucceeds(deleteDoc(ref(db, 'b')));
  });
  it('the same save twice stays one session', async () => {
    const db = as('member');
    const save = () => runTransaction(db, async (tx) => {
      if ((await tx.get(ref(db, 'a'))).exists()) tx.update(ref(db, 'a'), { minutes: 120, updatedAt: serverTimestamp() });
      else tx.set(ref(db, 'a'), log('a'));
    });
    await assertSucceeds(save());
    await assertSucceeds(save());
    await assertFails(setDoc(ref(db, 'a'), log('a'))); // a blind rewrite would move createdAt
  });
  it('rejects forged, unconfirmed and malformed sessions', async () => {
    const db = as('member');
    for (const bad of [
      { memberId: emailOf('other') }, { bookingId: 'theirs' }, { bookingId: 'draft' }, { bookingId: 'missing' }, { taskId: 'other-task' },
      { stage: 'mix' }, { title: 'Another' }, { id: 'zzz' }, { minutes: 0 }, { minutes: -5 }, { minutes: 1.5 }, { minutes: 1441 },
      { type: 'waiting' }, { workDate: 'today' }, { extra: 1 }, { createdAt: new Date(0) }, { reason: 'x'.repeat(501) },
    ]) await assertFails(setDoc(ref(db, 'bad'), log('bad', bad)));
  });
  it('nobody else can write or read them, except leadership reading', async () => {
    await assertSucceeds(setDoc(ref(as('member'), 'a'), log('a')));
    for (const uid of ['other', 'editor', 'lead']) {
      await assertFails(edit(as(uid), 'a', { minutes: 1 }));
      await assertFails(deleteDoc(ref(as(uid), 'a')));
      await assertFails(setDoc(ref(as(uid), 'x'), log('x')));
    }
    await assertFails(getDoc(ref(as('other'), 'a')));
    await assertFails(getDocs(collection(as('other'), 'plannerTimeLogs')));
    await assertFails(getDocs(query(collection(as('other'), 'plannerTimeLogs'), where('memberId', '==', emailOf('member')))));
    await assertFails(getDoc(ref(as('stranger'), 'a')));
    await assertSucceeds(getDocs(collection(as('lead'), 'plannerTimeLogs')));
    await assertFails(edit(as('member'), 'a', { taskId: 't2' }));
    await assertFails(edit(as('member'), 'a', { memberId: emailOf('other') }));
  });
  it('history survives a change of PIC, and the old PIC keeps their own sessions', async () => {
    await assertSucceeds(setDoc(ref(as('member'), 'a'), log('a')));
    await seed((db) => setDoc(doc(db, 'plannerBookings/mine'), booking('mine', { memberId: emailOf('other') })));
    await assertSucceeds(edit(as('member'), 'a', { minutes: 90 }));
    await assertFails(setDoc(ref(as('member'), 'c'), log('c')));
    await assertSucceeds(setDoc(ref(as('other'), 'o'), log('o', { memberId: emailOf('other') })));
    await assertFails(getDoc(ref(as('other'), 'a')));
  });
  it('a member still cannot read the board or store a total on a task', async () => {
    await assertFails(getDocs(collection(as('member'), 'plannerTasks')));
    const task = (actualMinutes) => ({ id: 't1', title: 'Fake Saga', stage: 'creative', estimatedMinutes: 360, actualMinutes });
    const write = (uid, actual) => {
      const db = as(uid);
      return writeBatch(db).set(doc(db, 'plannerTasks/t1'), task(actual)).set(doc(db, 'plannerMeta/board'), { rev: 1 }).commit();
    };
    await assertFails(write('member', null));
    await assertFails(write('lead', 300));
    await assertSucceeds(write('lead', null));
  });
  it('sheet metadata is for planners only', async () => {
    await assertSucceeds(setDoc(doc(as('lead'), 'plannerMeta/sheet'), { readAt: 'x', appliedAt: 'y', appliedBy: emailOf('lead') }));
    await assertFails(setDoc(doc(as('lead'), 'plannerMeta/sheet'), { token: 'x' }, { merge: true }));
    await assertFails(getDoc(doc(as('member'), 'plannerMeta/sheet')));
    await assertFails(setDoc(doc(as('member'), 'plannerMeta/sheet'), { readAt: 'x' }));
  });
});
