// Operations session, subscriptions and writes. Deliberately independent of
// the Curriculum AppProvider (store.tsx): it shares only the Firebase client
// and auth session, and never starts Curriculum listeners, seeding or
// migrations.
import { useEffect, useState } from 'react';
import { User as FbUser, onAuthStateChanged } from 'firebase/auth';
import {
  DocumentData, Timestamp, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  ContentType, OpsAccess, OpsContent, OpsEvaluation, OpsMember, OpsProducerFeedback, OpsSampleEvaluation, OpsRole, OpsTitle,
  ProducerFeedbackEntry, canSeeLeadership, opsAccessFor,
} from './model';

export interface OpsSession {
  loading: boolean;
  fbUser: FbUser | null;
  email: string; // verified, lowercased; '' if unverified
  name: string;
  theme?: 'light' | 'dark';
  access: OpsAccess;
  title?: OpsTitle;
  error: string | null;
}

const isoOf = (data: DocumentData): any =>
  Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v instanceof Timestamp ? v.toDate().toISOString() : v]));

// Who is signed in and what Operations access they have, kept live: a
// membership change or revocation applies while the page is open.
export const useOpsSession = (): OpsSession => {
  const [fbUser, setFbUser] = useState<FbUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<{ loaded: boolean; exists: boolean; role?: string; name?: string; theme?: 'light' | 'dark' }>({ loaded: false, exists: false });
  const [member, setMember] = useState<{ loaded: boolean; data: OpsMember | null }>({ loaded: false, data: null });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => onAuthStateChanged(auth, u => { setFbUser(u); setAuthReady(true); }), []);

  const uid = fbUser?.uid;
  const email = fbUser?.emailVerified && fbUser.email ? fbUser.email.toLowerCase() : '';

  // Own Curriculum profile: existence, admin role and saved theme only.
  useEffect(() => {
    setProfile({ loaded: false, exists: false });
    setError(null);
    if (!uid) return;
    return onSnapshot(doc(db, 'users', uid), snap => {
      const d = snap.data();
      setProfile({ loaded: true, exists: snap.exists(), role: d?.role, name: d?.name, theme: d?.theme });
    }, err => {
      setProfile({ loaded: true, exists: false });
      if ((err as { code?: string }).code !== 'permission-denied') {
        console.error('Operations: profile', err);
        setError('Could not check your account. Check your connection and refresh.');
      }
    });
  }, [uid]);

  useEffect(() => {
    setMember({ loaded: false, data: null });
    if (!uid || !email) { setMember({ loaded: true, data: null }); return; }
    return onSnapshot(doc(db, 'operationsMembers', email), snap => {
      setMember({ loaded: true, data: snap.exists() ? ({ id: snap.id, ...isoOf(snap.data()) } as OpsMember) : null });
    }, err => {
      // Denied = no access (e.g. no Curriculum profile); never crash.
      if ((err as { code?: string }).code !== 'permission-denied') {
        console.error('Operations: membership', err);
        setError('Could not check your Audio Hub access. Check your connection and refresh.');
      }
      setMember({ loaded: true, data: null });
    });
  }, [uid, email]);

  const loading = !authReady || (!!uid && (!profile.loaded || !member.loaded));
  return {
    loading, fbUser, email, error,
    name: profile.name || member.data?.name || fbUser?.email || '',
    theme: profile.theme,
    access: uid && !loading ? opsAccessFor(profile.role, member.data) : 'none',
    title: member.data?.title,
  };
};

// For the Training Program's account menu: whether to show the Operations
// link. Curriculum admins always have access; anyone else needs an active
// membership under their verified email (the same rule Operations applies).
export const useHasOpsAccess = (curriculumRole: string | undefined): boolean => {
  const [member, setMember] = useState(false);
  const u = auth.currentUser;
  const email = u?.emailVerified && u.email ? u.email.toLowerCase() : '';
  const isAdmin = curriculumRole === 'admin';
  useEffect(() => {
    setMember(false);
    if (isAdmin || !email) return;
    return onSnapshot(doc(db, 'operationsMembers', email),
      snap => setMember(!!snap.exists() && opsAccessFor(curriculumRole, snap.data() as OpsMember) !== 'none'),
      () => setMember(false)); // denied or offline: just hide the link
  }, [isAdmin, email, curriculumRole]);
  return isAdmin || member;
};

// Content the caller may see. Members query only published documents, so
// the query matches firestore.rules (nothing restricted is downloaded);
// editors and admins read drafts and archived items too. Losing access
// (sign-out, revocation, account switch) drops the listener and the data.
// Leadership-only documents live in their own collection so the rules can
// hide them from members and editors without a field filter on every query.
const colOf = (restricted?: boolean) => (restricted ? 'operationsLeadership' : 'operationsContent');

type ContentSlice = { items: OpsContent[]; loaded: boolean; error: string | null };
const EMPTY: ContentSlice = { items: [], loaded: false, error: null };

const useCollection = (name: string, restricted: boolean, uid: string | undefined, enabled: boolean, publishedOnly: boolean): ContentSlice => {
  const [state, setState] = useState<ContentSlice>(EMPTY);
  useEffect(() => {
    setState(enabled ? EMPTY : { ...EMPTY, loaded: true });
    if (!uid || !enabled) return;
    const col = collection(db, name);
    const q = publishedOnly ? query(col, where('status', '==', 'published')) : col;
    return onSnapshot(q, snap => setState({
      items: snap.docs.map(d => ({ id: d.id, ...isoOf(d.data({ serverTimestamps: 'estimate' })), ...(restricted ? { restricted: true } : {}) }) as OpsContent),
      loaded: true, error: null,
    }), err => {
      console.error('Operations: content', err);
      setState({ items: [], loaded: true, error: friendlyError(err) });
    });
  }, [uid, enabled, publishedOnly, name, restricted]);
  return state;
};

export const useOpsContent = (uid: string | undefined, access: OpsAccess) => {
  const team = useCollection('operationsContent', false, uid, access !== 'none', access === 'member' || access === 'leadership');
  const lead = useCollection('operationsLeadership', true, uid, canSeeLeadership(access), access === 'leadership');
  return {
    items: [...team.items, ...lead.items],
    loaded: team.loaded && lead.loaded,
    error: team.error ?? lead.error,
  };
};

export const useOpsMembers = (enabled: boolean) => {
  const [state, setState] = useState<{ items: OpsMember[]; loaded: boolean; error: string | null }>({ items: [], loaded: false, error: null });
  useEffect(() => {
    setState({ items: [], loaded: false, error: null });
    if (!enabled) return;
    return onSnapshot(collection(db, 'operationsMembers'), snap => setState({
      items: snap.docs.map(d => ({ id: d.id, ...isoOf(d.data()) }) as OpsMember).sort((a, b) => a.email.localeCompare(b.email)),
      loaded: true, error: null,
    }), err => setState({ items: [], loaded: true, error: friendlyError(err) }));
  }, [enabled]);
  return state;
};

// SDPF evaluations: leadership/admin only (firestore.rules). Loaded in full
// (one doc per member) so the member list can show each one's recorded level.
export const useOpsEvaluations = (enabled: boolean) => {
  const [state, setState] = useState<{ items: OpsEvaluation[]; loaded: boolean; error: string | null }>({ items: [], loaded: false, error: null });
  useEffect(() => {
    setState({ items: [], loaded: false, error: null });
    if (!enabled) return;
    return onSnapshot(collection(db, 'operationsEvaluations'), snap => setState({
      items: snap.docs.map(d => ({ id: d.id, ...isoOf(d.data()) }) as OpsEvaluation),
      loaded: true, error: null,
    }), err => setState({ items: [], loaded: true, error: friendlyError(err) }));
  }, [enabled]);
  return state;
};

export const useOpsSampleEvaluations = (enabled: boolean) => {
  const [state, setState] = useState<{ items: OpsSampleEvaluation[]; loaded: boolean; error: string | null }>({ items: [], loaded: false, error: null });
  useEffect(() => {
    setState({ items: [], loaded: false, error: null });
    if (!enabled) return;
    return onSnapshot(collection(db, 'operationsSampleEvaluations'), snap => setState({
      items: snap.docs.map(d => ({ id: d.id, ...isoOf(d.data()) }) as OpsSampleEvaluation).sort((a, b) => a.sample.localeCompare(b.sample)),
      loaded: true, error: null,
    }), err => setState({ items: [], loaded: true, error: friendlyError(err) }));
  }, [enabled]);
  return state;
};

// Producer feedback: evaluators load the whole collection (firestore.rules
// grants it broadly); anyone else can only query their own ("producerEmail
// == me"), since a bare, unfiltered read of someone else's doc is denied.
export const useOpsProducerFeedback = (enabled: boolean, ownEmail?: string) => {
  const [state, setState] = useState<{ items: OpsProducerFeedback[]; loaded: boolean; error: string | null }>({ items: [], loaded: false, error: null });
  useEffect(() => {
    setState({ items: [], loaded: false, error: null });
    if (!enabled) return;
    const col = collection(db, 'operationsProducerFeedback');
    const q = ownEmail ? query(col, where('producerEmail', '==', ownEmail)) : col;
    return onSnapshot(q, snap => setState({
      items: snap.docs.map(d => ({ id: d.id, ...isoOf(d.data()) }) as OpsProducerFeedback),
      loaded: true, error: null,
    }), err => setState({ items: [], loaded: true, error: friendlyError(err) }));
  }, [enabled, ownEmail]);
  return state;
};

export const saveProducerFeedback = (
  uid: string, producerEmail: string, memberEmail: string,
  fields: { criteria: Partial<Record<string, ProducerFeedbackEntry>>; light: Partial<Record<string, string>> },
) => {
  const p = producerEmail.trim().toLowerCase();
  const m = memberEmail.trim().toLowerCase();
  return setDoc(doc(db, 'operationsProducerFeedback', `${p}__${m}`), { producerEmail: p, memberEmail: m, ...fields, ...stamp(uid) });
};

export const friendlyError = (err: unknown): string => {
  const code = (err as { code?: string })?.code ?? '';
  if (code === 'permission-denied') return "You don't have permission to do that. Your access may have changed - refresh to check.";
  if (code === 'unavailable' || code === 'deadline-exceeded') return 'Could not reach the server. Check your connection and try again.';
  if (code === 'invalid-argument') return 'Some fields are not valid. Check the form and try again.';
  return 'Something went wrong. Nothing was saved - please try again.';
};

// --- writes: each resolves only once the server accepted it ---

const stamp = (uid: string) => ({ updatedBy: uid, updatedAt: serverTimestamp() });

export const createDraft = async (uid: string, fields: Record<string, unknown>, revisionOf?: string, restricted?: boolean) => {
  const ref = doc(collection(db, colOf(restricted)));
  await setDoc(ref, {
    ...fields, status: 'draft', ...(revisionOf ? { revisionOf } : {}),
    createdBy: uid, createdAt: serverTimestamp(), ...stamp(uid),
  });
  return ref.id;
};

export const saveContent = (uid: string, id: string, fields: Record<string, unknown>, restricted?: boolean) =>
  updateDoc(doc(db, colOf(restricted), id), { ...fields, ...stamp(uid) });

export const setStatus = (uid: string, id: string, status: 'draft' | 'published' | 'archived', restricted?: boolean) =>
  updateDoc(doc(db, colOf(restricted), id), {
    status, ...stamp(uid), ...(status === 'published' ? { publishedBy: uid, publishedAt: serverTimestamp() } : {}),
  });

// Admin: a revision draft replaces its published original in one atomic
// write, keeping the original's id (links stay valid) and authorship.
export const publishRevision = async (uid: string, draft: OpsContent) => {
  const { id, restricted, revisionOf, status: _s, createdBy: _cb, createdAt: _ca, updatedAt: _ua, updatedBy: _ub, publishedAt: _pa, publishedBy: _pb, ...fields } = draft;
  const batch = writeBatch(db);
  batch.update(doc(db, colOf(restricted), revisionOf!), {
    ...fields, status: 'published', ...stamp(uid), publishedBy: uid, publishedAt: serverTimestamp(),
  });
  batch.delete(doc(db, colOf(restricted), id));
  await batch.commit();
};

export const deleteContent = (id: string, restricted?: boolean) => deleteDoc(doc(db, colOf(restricted), id));

export const saveMember = (uid: string, m: { email: string; name: string; role: OpsRole; title?: OpsTitle; active: boolean }) => {
  const email = m.email.trim().toLowerCase();
  return setDoc(doc(db, 'operationsMembers', email), { email, name: m.name.trim(), role: m.role, title: m.title ?? '', active: m.active, ...stamp(uid) });
};

export const saveEvaluation = (uid: string, email: string, fields: Omit<OpsEvaluation, 'id' | 'email' | 'updatedAt' | 'updatedBy'>) => {
  const e = email.trim().toLowerCase();
  return setDoc(doc(db, 'operationsEvaluations', e), { email: e, ...fields, ...stamp(uid) });
};


// id omitted = new sample. Resolves once the server accepted the write.
export const saveSampleEvaluation = async (uid: string, id: string | undefined, fields: Omit<OpsSampleEvaluation, 'id' | 'updatedAt' | 'updatedBy'>) => {
  const ref = id ? doc(db, 'operationsSampleEvaluations', id) : doc(collection(db, 'operationsSampleEvaluations'));
  await setDoc(ref, { ...fields, email: fields.email.trim().toLowerCase(), sample: fields.sample.trim(), link: fields.link.trim(), ...stamp(uid) });
  return ref.id;
};

export const deleteSampleEvaluation = (id: string) => deleteDoc(doc(db, 'operationsSampleEvaluations', id));
