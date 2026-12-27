// Firestore rules for the Resource Planner. Local emulator only, fake accounts.
import { after, before, beforeEach, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

let env;
const emailOf = (uid) => `${uid}@story.co`;
const as = (uid) => env.authenticatedContext(uid, { email: emailOf(uid), email_verified: true }).firestore();
const seed = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));

const booking = (id, extra = {}) => ({
  id, taskId: 't1', title: 'Fake Saga', label: 'T4', stage: 'creative', scope: 'production', memberId: emailOf('member'),
  date: '2026-12-28', minutes: 240, role: 'primary', source: 'hub', state: 'draft', removal: '', locked: false, visible: false, externalId: '', ...extra,
});
// What data.ts does: write the documents and move the board version by one.
const commit = (db, rev, writes) => {
  const batch = writeBatch(db);
  for (const [path, data] of writes) batch.set(doc(db, path), data);
  batch.set(doc(db, 'plannerMeta/board'), { rev });
  return batch.commit();
};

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
    for (const [uid, role] of [['member', 'member'], ['other', 'member'], ['editor', 'editor'], ['lead', 'leadership'], ['boss', 'admin']]) {
      await setDoc(doc(db, `operationsMembers/${emailOf(uid)}`), { email: emailOf(uid), name: uid, role, active: true });
    }
    await setDoc(doc(db, 'plannerBookings/mine'), booking('mine', { state: 'verified', visible: true }));
    await setDoc(doc(db, 'plannerBookings/draft'), booking('draft'));
    await setDoc(doc(db, 'plannerBookings/theirs'), booking('theirs', { memberId: emailOf('other'), state: 'verified', visible: true }));
    await setDoc(doc(db, 'plannerSnapshots/s1'), { source: 'test' });
    await setDoc(doc(db, 'plannerDays/d1'), { ptoMinutes: 240 });
  });
});

const mineQuery = (db, uid) => query(collection(db, 'plannerBookings'), where('memberId', '==', emailOf(uid)), where('visible', '==', true));

describe('planner: reading', () => {
  it('a member reads only their own confirmed bookings', async () => {
    const db = as('member');
    await assertSucceeds(getDocs(mineQuery(db, 'member')));
    await assertSucceeds(getDoc(doc(db, 'plannerBookings/mine')));
    await assertFails(getDoc(doc(db, 'plannerBookings/draft')));
    await assertFails(getDoc(doc(db, 'plannerBookings/theirs')));
    await assertFails(getDocs(mineQuery(db, 'other')));
    await assertFails(getDocs(collection(db, 'plannerBookings')));
    for (const path of ['plannerTasks', 'plannerDays', 'plannerSnapshots', 'plannerAudit', 'plannerPeople']) await assertFails(getDocs(collection(db, path)));
    await assertFails(getDocs(collection(db, 'operationsMembers')));
  });
  it('editors and strangers see nothing private; leadership and admins see everything', async () => {
    await assertFails(getDocs(collection(as('editor'), 'plannerBookings')));
    await assertFails(getDocs(mineQuery(as('stranger'), 'stranger')));
    for (const uid of ['lead', 'boss']) {
      await assertSucceeds(getDocs(collection(as(uid), 'plannerBookings')));
      await assertSucceeds(getDocs(collection(as(uid), 'plannerDays')));
      await assertSucceeds(getDocs(collection(as(uid), 'operationsMembers')));
    }
  });
});

describe('planner: deliverables', () => {
  const item = (extra = {}) => ({
    id: 'd1', titleId: 'fake', title: 'Fake Saga', label: 'E1', milestone: 'C R1', due: '2026-12-31', dueTime: '', ownerId: '', priority: '',
    delivered: '', cancelled: false, prerequisiteId: '', blocker: '', notes: '', link: '', ...extra,
  });
  it('leadership writes them with the board version; members and editors cannot read or write', async () => {
    await assertSucceeds(commit(as('lead'), 1, [['plannerDeliverables/d1', item()]]));
    await assertSucceeds(getDocs(collection(as('boss'), 'plannerDeliverables')));
    for (const uid of ['member', 'editor']) {
      await assertFails(getDocs(collection(as(uid), 'plannerDeliverables')));
      await assertFails(commit(as(uid), 2, [['plannerDeliverables/d1', item({ due: '2027-01-04' })]]));
    }
  });
  it('rejects writes without the version bump and invalid fields', async () => {
    await assertFails(setDoc(doc(as('lead'), 'plannerDeliverables/d1'), item()));
    for (const bad of [{ prerequisiteId: 'd1' }, { link: 'javascript:alert(1)' }, { due: 'soon' }, { priority: 'urgent' }, { budget: 1 }]) {
      await assertFails(commit(as('lead'), 1, [['plannerDeliverables/d1', item(bad)]]));
    }
  });
});

// Suggest PIC needs both planner management and evaluation access: only leadership and admins have both.
describe('planner: smart matching inputs', () => {
  const named = async (uid, email) => {
    await seed((db) => setDoc(doc(db, `operationsMembers/${email}`), { email, name: uid, role: 'member', active: true }));
    return env.authenticatedContext(uid, { email, email_verified: true }).firestore();
  };
  const planning = ['plannerTasks', 'plannerDays', 'libraryCredits', 'libraryTitles'];
  it('leadership and admins read evaluations, planner and library', async () => {
    for (const uid of ['lead', 'boss']) for (const path of ['operationsEvaluations', ...planning]) await assertSucceeds(getDocs(collection(as(uid), path)));
  });
  it('a named evaluator reads evaluations but none of the planner or library', async () => {
    const db = await named('tux', 'tuxedo@story.co');
    await assertSucceeds(getDocs(collection(db, 'operationsEvaluations')));
    for (const path of planning) await assertFails(getDocs(collection(db, path)));
  });
  it('members, editors, inactive leaders and anonymous visitors read neither', async () => {
    await seed((db) => setDoc(doc(db, `operationsMembers/${emailOf('gone')}`), { email: emailOf('gone'), name: 'gone', role: 'leadership', active: false }));
    for (const db of [as('member'), as('editor'), as('gone'), env.unauthenticatedContext().firestore()]) {
      for (const path of ['operationsEvaluations', ...planning]) await assertFails(getDocs(collection(db, path)));
    }
  });
});

describe('planner: writing', () => {
  it('members and editors cannot write, not even their own booking', async () => {
    for (const uid of ['member', 'editor']) {
      await assertFails(commit(as(uid), 1, [['plannerBookings/n', booking('n')]]));
      await assertFails(updateDoc(doc(as(uid), 'plannerBookings/mine'), { minutes: 60 }));
    }
  });
  it('a planner write must move the board version by exactly one', async () => {
    const db = as('lead');
    await assertFails(setDoc(doc(db, 'plannerBookings/n'), booking('n')));
    await assertSucceeds(commit(db, 1, [['plannerBookings/n', booking('n')]]));
    await assertFails(commit(db, 1, [['plannerBookings/m', booking('m')]])); // stale tab
    await assertSucceeds(commit(db, 2, [['plannerBookings/m', booking('m')]]));
  });
  it('two tabs allocating at once: the second sees the new version and stops', async () => {
    const db = as('lead');
    await seed((admin) => setDoc(doc(admin, 'plannerMeta/board'), { rev: 1 }));
    const tab = (id) => runTransaction(db, async (tx) => {
      if ((await tx.get(doc(db, 'plannerMeta/board'))).data().rev !== 1) return false; // what both tabs read
      tx.set(doc(db, `plannerBookings/${id}`), booking(id, { minutes: 480 }));
      tx.set(doc(db, 'plannerMeta/board'), { rev: 2 });
      return true;
    }).catch(() => false);
    const results = await Promise.all([tab('a'), tab('b')]);
    if (results.filter(Boolean).length !== 1) throw new Error(`expected one winner, got ${results}`);
  });
  it('rejects malformed bookings and a draft marked visible', async () => {
    const db = as('lead');
    for (const bad of [{ minutes: -15 }, { visible: true }, { date: 'soon' }, { reason: 'private' }]) {
      await assertFails(commit(db, 1, [['plannerBookings/n', booking('n', bad)]]));
    }
  });
  it('snapshots and the audit log cannot be rewritten', async () => {
    const db = as('boss');
    await assertFails(commit(db, 1, [['plannerSnapshots/s1', { source: 'changed' }]]));
    const entry = { by: 'boss', email: emailOf('boss'), at: serverTimestamp(), action: 'x', reason: '', docs: [] };
    await assertSucceeds(setDoc(doc(db, 'plannerAudit/a1'), entry));
    await assertFails(setDoc(doc(db, 'plannerAudit/a1'), entry));
    await assertFails(setDoc(doc(db, 'plannerAudit/a2'), { ...entry, by: 'someone-else' }));
  });
});

describe('planner: auto allocation saves', () => {
  // Auto Allocate writes many private drafts in one version-checked transaction.
  const drafts = Array.from({ length: 200 }, (_, i) => [`plannerBookings/auto-p-${i}`, booking(`auto-p-${i}`, { minutes: 15 })]);
  it('a lead saves 200 drafts at once; a member or editor cannot', async () => {
    await seed((db) => setDoc(doc(db, 'plannerMeta/board'), { rev: 1 }));
    await assertFails(commit(as('member'), 2, drafts));
    await assertFails(commit(as('editor'), 2, drafts));
    await assertSucceeds(commit(as('lead'), 2, drafts));
    await assertFails(getDoc(doc(as('member'), 'plannerBookings/auto-p-0')));
  });
});

describe('availability and calendar settings', () => {
  const day = (extra = {}) => ({
    id: `${emailOf('member')}_2026-12-28`, memberId: emailOf('member'), date: '2026-12-28', capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 0, wfh: false,
    confirmed: false, office: false, spockOff: false, spock: { ptoAm: false, ptoPm: true, wfhAm: true, wfhPm: false, keys: ['k'] }, ...extra,
  });
  const path = `plannerDays/${emailOf('member')}_2026-12-28`;
  it('lets leadership save calendar days and settings, and nobody else read or write them', async () => {
    await assertSucceeds(commit(as('lead'), 1, [[path, day()]]));
    await assertSucceeds(setDoc(doc(as('boss'), 'plannerMeta/spock'), { aliases: {}, types: {}, auto: false, readAt: 'x', review: 0 }));
    for (const who of ['member', 'editor']) {
      await assertFails(getDoc(doc(as(who), 'plannerMeta/spock')));
      await assertFails(setDoc(doc(as(who), 'plannerMeta/spock'), { auto: true }));
      await assertFails(getDoc(doc(as(who), path)));
      // The server route's role check.
      await assertFails(getDocs(collection(as(who), 'plannerTasks')));
    }
    await assertSucceeds(getDocs(collection(as('lead'), 'plannerTasks')));
  });
  it('has no room for a feed address or a leave reason', async () => {
    await assertFails(setDoc(doc(as('boss'), 'plannerMeta/spock'), { url: 'https://example.test' }));
    await assertFails(commit(as('lead'), 1, [[path, day({ reason: 'private' })]]));
  });
});

describe('planner: trailer process', () => {
  const flow = (extra = {}) => ({ id: 'd1', version: 1, sent: 1, approved: 1, mixDone: 0, history: [], ...extra });
  it('only leadership records it, and never an approval or mix out of order', async () => {
    for (const bad of [flow({ sent: 0 }), flow({ version: 2, mixDone: 1 }), flow({ approved: 0, mixDone: 1 }), flow({ extra: 1 }), flow({ assets: { received: 'x' } })]) {
      await assertFails(commit(as('lead'), 1, [['plannerTrailers/d1', bad]]));
    }
    await assertFails(commit(as('member'), 1, [['plannerTrailers/d1', flow()]]));
    await assertSucceeds(commit(as('lead'), 1, [['plannerTrailers/d1', flow()]]));
    await assertFails(getDoc(doc(as('member'), 'plannerTrailers/d1')));
    await assertSucceeds(commit(as('lead'), 2, [['plannerTrailers/d1', flow({ assets: { received: 'x', syncCut: '', voice: 'bad', framelock: '' } })]]));
  });
  it('a member logs trailer mix hours only while the current version is approved', async () => {
    const me = emailOf('member');
    await seed(async (db) => {
      await setDoc(doc(db, 'plannerTasks/t1'), { kind: 'trailer', deliverableId: 'd1' });
      await setDoc(doc(db, 'plannerBookings/m'), booking('m', { stage: 'mix', state: 'verified', visible: true }));
    });
    const db = as('member');
    const log = (id) => setDoc(doc(db, `plannerTimeLogs/${id}`), {
      id, bookingId: 'm', taskId: 't1', memberId: me, title: 'Fake Saga', label: 'T4', stage: 'mix', workDate: '2026-12-28', minutes: 60,
      type: 'production', reason: '', blocker: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    await assertFails(log('a'));
    await seed((s) => setDoc(doc(s, 'plannerTrailers/d1'), flow({ version: 2 })));
    await assertFails(log('b'));
    await seed((s) => setDoc(doc(s, 'plannerTrailers/d1'), flow()));
    await assertSucceeds(log('c'));
  });
});

describe('planner: own progress', () => {
  const row = (who, extra = {}) => ({ id: `${emailOf(who)}_t1`, taskId: 't1', memberId: emailOf(who), bookingId: 'mine', status: 'doing', updatedAt: serverTimestamp(), ...extra });
  const write = (as_, who, extra) => setDoc(doc(as(as_), `plannerProgress/${emailOf(who)}_t1`), row(who, extra));
  it('two accounts: each writes only their own, on their own confirmed booking', async () => {
    await assertSucceeds(write('member', 'member'));
    await assertSucceeds(getDocs(query(collection(as('member'), 'plannerProgress'), where('memberId', '==', emailOf('member')))));
    await assertSucceeds(getDocs(collection(as('lead'), 'plannerProgress')));
    await assertFails(getDoc(doc(as('other'), `plannerProgress/${emailOf('member')}_t1`)));
    await assertFails(write('other', 'member'));
    await assertFails(write('other', 'other')); // 'mine' is not their booking
    await assertSucceeds(write('other', 'other', { bookingId: 'theirs' }));
    await assertFails(write('lead', 'member'));
    await assertFails(write('member', 'member', { bookingId: 'draft' }));
  });
  it('a booking confirmed as taken off can no longer report progress', async () => {
    await seed((db) => setDoc(doc(db, 'plannerBookings/mine'), booking('mine', { state: 'verified', visible: true, removal: 'approved' })));
    await assertFails(write('member', 'member'));
  });
});

describe('planner: blocker details', () => {
  const d = (block) => ({ id: 'd9', titleId: 't', title: 'T', label: 'E1', milestone: '', due: '', dueTime: '', ownerId: '', priority: '', delivered: '', cancelled: false, prerequisiteId: '', blocker: 'framelock', notes: '', link: '', ...(block ? { block } : {}) });
  const good = { taskId: '', source: 'Producer', at: 'x', by: 'lead', eta: '2026-12-29', status: 'open' };
  it('takes a whole record or none', async () => {
    await assertSucceeds(commit(as('lead'), 1, [['plannerDeliverables/d9', d(good)]]));
    await assertFails(commit(as('lead'), 2, [['plannerDeliverables/d9', d({ ...good, eta: 'soon' })]]));
    await assertFails(commit(as('lead'), 2, [['plannerDeliverables/d9', d({ source: 'x' })]]));
    await assertSucceeds(commit(as('lead'), 2, [['plannerDeliverables/d9', d()]]));
  });
});
