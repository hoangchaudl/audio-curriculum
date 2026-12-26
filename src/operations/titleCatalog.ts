import { useEffect, useState } from 'react';
import { auth } from '../firebase';

// Titles are confidential, so none are bundled: the list comes only from VITE_TITLE_CATALOG_URL (Apps Script web app, see docs/title-catalog-sync.gs).
export interface CatalogTitle { code: string; name: string; partner: string; ratio: string; languages: string[] }

export const catalogTitle = (code?: string, list: CatalogTitle[] = []) => list.find(c => c.code === code);

const valid = (x: any): x is CatalogTitle => x && /^[A-Z]{4}$/.test(x.code) && typeof x.name === 'string' && Array.isArray(x.languages);

// In memory only (titles are confidential) and tied to the account, so reopening a page shows the list at once.
let cache: { uid: string; titles: CatalogTitle[] } | null = null;
const cached = () => (cache && cache.uid === auth.currentUser?.uid ? cache.titles : []);

// problem says why no titles came back, so the page can name the cause instead of a generic hint.
export function useTitleCatalog(): { titles: CatalogTitle[]; problem: string; loading: boolean } {
  const [state, setState] = useState(() => ({ titles: cached(), problem: '', loading: !cached().length }));
  useEffect(() => {
    const url = import.meta.env.VITE_TITLE_CATALOG_URL;
    if (!url) { setState({ titles: [], problem: 'VITE_TITLE_CATALOG_URL is not set in this deployment.', loading: false }); return; }
    let live = true;
    // The sheet is confidential: send the signed-in user's Firebase ID token; the script verifies it.
    (async () => {
      await auth.authStateReady(); // on a page reload the session is restored after first render
      const user = auth.currentUser;
      const token = await user?.getIdToken();
      if (!token) return { titles: [], problem: 'Not signed in.' };
      const r = await fetch(url, { method: 'POST', body: token });
      const j = await r.json();
      const titles = (j?.titles ?? []).filter(valid);
      cache = titles.length ? { uid: user!.uid, titles } : null; // the script answered, so its answer wins
      return { titles, problem: titles.length ? '' : j?.error ? `Catalog script answered: ${j.error}` : 'The catalog returned no titles.' };
    })().catch((e: unknown) => ({ titles: cached(), problem: `Could not reach the catalog: ${e instanceof Error ? e.message : e}` }))
      .then(next => { if (live) setState({ ...next, loading: false }); });
    return () => { live = false; };
  }, []);
  return state;
}
