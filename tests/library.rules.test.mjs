// Firestore rules for the Title & Experience Library. Local emulator only, fake accounts.
import { after, before, beforeEach, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc, writeBatch } from 'firebase/firestore';

let env;
const emailOf = (uid) => `${uid}@story.co`;
const as = (uid) => env.authenticatedContext(uid, { email: emailOf(uid), email_verified: true }).firestore();
const COLS = ['libraryTitles', 'libraryCredits', 'libraryImports', 'libraryMeta'];
const title = { id: 't', name: 'Fake Saga', aliases: [], genreTags: ['Fantasy'], category: '', sources: [], namingCode: '', complexity: '', musicDirection: '', soundDirection: '', references: [], reviewed: false, v: 1 };
const credit = { id: 'c', memberId: emailOf('member'), memberName: 'member', titleId: 't', role: 'creative', status: 'done', formats: ['episode'], scope: 'EP1', note: 'private', archived: false, edited: false, src: null, v: 1 };
const commit = (db, rev, writes) => {
  const batch = writeBatch(db);
  for (const [path, data] of writes) batch.set(doc(db, path), data);
  batch.set(doc(db, 'libraryMeta/rev'), { rev });
  return batch.commit();
};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-audio-curriculum',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [uid, role, jobTitle, active] of [['member', 'member', 'sound_designer', true], ['producer', 'member', 'story_producer', true], ['editor', 'editor', '', true], ['lead', 'leadership', 'leadership', true], ['boss', 'admin', '', true], ['gone', 'admin', '', false]]) {
      await setDoc(doc(db, `operationsMembers/${emailOf(uid)}`), { email: emailOf(uid), name: uid, role, title: jobTitle, active });
      await setDoc(doc(db, `users/${uid}`), { id: uid, role: 'trainee' });
    }
    await setDoc(doc(db, 'libraryTitles/t'), title);
    await setDoc(doc(db, 'libraryCredits/c'), credit);
    await setDoc(doc(db, 'libraryImports/i'), { id: 'i', at: 'x', by: 'boss', counts: {}, changes: '[]', undone: false });
    await setDoc(doc(db, 'libraryMeta/mapping'), { members: {}, titles: {} });
  });
});

describe('library: private to leadership and admins', () => {
  it('leadership and admins read and write', async () => {
    let rev = 0;
    for (const uid of ['lead', 'boss']) {
      for (const c of COLS) await assertSucceeds(getDocs(collection(as(uid), c)));
      await assertSucceeds(commit(as(uid), ++rev, [['libraryCredits/c', { ...credit, v: rev + 1 }], ['libraryTitles/t', title]]));
    }
  });
  it('members, producers, editors, inactive and signed-out people get nothing, not even their own history', async () => {
    const dbs = [as('member'), as('producer'), as('editor'), as('gone'), as('stranger'), env.unauthenticatedContext().firestore()];
    for (const db of dbs) {
      for (const c of COLS) await assertFails(getDocs(collection(db, c)));
      await assertFails(getDoc(doc(db, 'libraryCredits/c')));
      await assertFails(commit(db, 1, [['libraryCredits/c', credit]]));
      await assertFails(commit(db, 1, [['libraryTitles/t', title]]));
    }
  });
  it('every write moves the version by one, so a stale tab cannot overwrite', async () => {
    const db = as('boss');
    await assertFails(setDoc(doc(db, 'libraryCredits/c'), credit));
    await assertSucceeds(commit(db, 1, [['libraryCredits/c', credit]]));
    await assertFails(commit(db, 1, [['libraryCredits/c', { ...credit, scope: 'stale' }]]));
  });
  it('rejects malformed documents and unknown fields', async () => {
    const db = as('lead');
    for (const bad of [{ role: 'boss' }, { formats: ['movie'] }, { rating: 5 }, { id: 'other' }]) {
      await assertFails(commit(db, 1, [['libraryCredits/c', { ...credit, ...bad }]]));
    }
    await assertFails(commit(db, 1, [['libraryTitles/t', { ...title, score: 5 }]]));
  });
});
