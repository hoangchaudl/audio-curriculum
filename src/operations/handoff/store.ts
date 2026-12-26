// Handoff & QC content as saved from the edit screen: one document, so order and
// wording change together. Until someone saves, the built-in data.ts is shown.
import { useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { CHECKLISTS, GUIDES, type HandoffContent } from './data';

export const DEFAULT_CONTENT: HandoffContent = { checklists: CHECKLISTS, guides: GUIDES };
const ref = () => doc(db, 'operationsHandoff', 'content');

const isText = (x: unknown) => typeof x === 'string';
const isPairs = (x: unknown) => Array.isArray(x) && x.every(p => Array.isArray(p) && p.length === 2 && p.every(isText));
// Anything malformed is refused whole, so a bad document can't crash the page.
export const parseContent = (json: unknown): HandoffContent | null => {
  try {
    const c = JSON.parse(json as string) as HandoffContent;
    const lists = Object.values(c.checklists);
    const ok = lists.length > 0
      && lists.every(l => isText(l.title) && isText(l.description) && (l.from === 'SD' || l.from === 'AE')
        && l.sections.every(s => isText(s.id) && isText(s.title) && (s.role === 'SD' || s.role === 'AE') && isPairs(s.items)))
      && c.guides.every(g => isText(g.id) && isText(g.title) && isText(g.subtitle) && isPairs(g.rows));
    return ok ? c : null;
  } catch { return null; }
};

export interface HandoffState { content: HandoffContent; rev: number; loaded: boolean; failed: boolean }
export const useHandoff = (): HandoffState => {
  const [state, setState] = useState<HandoffState>({ content: DEFAULT_CONTENT, rev: 0, loaded: false, failed: false });
  useEffect(() => onSnapshot(ref(), snap => {
    if (!snap.exists()) return setState({ content: DEFAULT_CONTENT, rev: 0, loaded: true, failed: false });
    const content = parseContent(snap.data().json);
    setState({ content: content ?? DEFAULT_CONTENT, rev: snap.data().rev, loaded: true, failed: !content });
  }, err => {
    console.error('Operations: handoff content', err);
    setState({ content: DEFAULT_CONTENT, rev: 0, loaded: true, failed: true });
  }), []);
  return state;
};

// rev must be exactly one above the saved one (firestore.rules), so two editors can't overwrite each other.
export const saveHandoff = (uid: string, content: HandoffContent, baseRev: number) =>
  setDoc(ref(), { json: JSON.stringify(content), rev: baseRev + 1, updatedBy: uid, updatedAt: serverTimestamp() });
