import { useEffect, useState } from 'react';
import { auth } from '../firebase';

// Titles are confidential, so none are bundled: the list comes only from VITE_TITLE_CATALOG_URL (Apps Script web app, see docs/title-catalog-sync.gs).
export interface CatalogTitle { code: string; name: string; partner: string; ratio: string; languages: string[] }

export const catalogTitle = (code?: string, list: CatalogTitle[] = []) => list.find(c => c.code === code);

const valid = (x: any): x is CatalogTitle => x && /^[A-Z]{4}$/.test(x.code) && typeof x.name === 'string' && Array.isArray(x.languages);

// problem says why no titles came back, so the page can name the cause instead of a generic hint.
export function useTitleCatalog(): { titles: CatalogTitle[]; problem: string } {
  const [state, setState] = useState({ titles: [] as CatalogTitle[], problem: '' });
  useEffect(() => {
    const url = import.meta.env.VITE_TITLE_CATALOG_URL;
    if (!url) { setState({ titles: [], problem: 'VITE_TITLE_CATALOG_URL is not set in this deployment.' }); return; }
    let live = true;
    // The sheet is confidential: send the signed-in user's Firebase ID token; the script verifies it.
    (async () => {
      await auth.authStateReady(); // on a page reload the session is restored after first render
      const token = await auth.currentUser?.getIdToken();
      if (!token) return { titles: [], problem: 'Not signed in.' };
      const r = await fetch(url, { method: 'POST', body: token });
      const j = await r.json();
      const titles = (j?.titles ?? []).filter(valid);
      return { titles, problem: titles.length ? '' : j?.error ? `Catalog script answered: ${j.error}` : 'The catalog returned no titles.' };
    })().catch((e: unknown) => ({ titles: [], problem: `Could not reach the catalog: ${e instanceof Error ? e.message : e}` }))
      .then(next => { if (live) setState(next); });
    return () => { live = false; };
  }, []);
  return state;
}
