import { useEffect, useState } from 'react';
import { auth } from '../firebase';

// Titles are confidential, so none are bundled: the list comes only from VITE_TITLE_CATALOG_URL (Apps Script web app, see docs/title-catalog-sync.gs).
export interface CatalogTitle { code: string; name: string; partner: string; ratio: string; languages: string[] }

export const catalogTitle = (code?: string, list: CatalogTitle[] = []) => list.find(c => c.code === code);

const valid = (x: any): x is CatalogTitle => x && /^[A-Z]{4}$/.test(x.code) && typeof x.name === 'string' && Array.isArray(x.languages);

export function useTitleCatalog(): CatalogTitle[] {
  const [list, setList] = useState<CatalogTitle[]>([]);
  useEffect(() => {
    const url = import.meta.env.VITE_TITLE_CATALOG_URL;
    if (!url) return;
    let live = true;
    // The sheet is confidential: send the signed-in user's Firebase ID token; the script verifies it.
    (async () => {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const r = await fetch(url, { method: 'POST', body: token });
      return r.json();
    })().then(j => { const ok = (j?.titles ?? []).filter(valid); if (live && ok.length) setList(ok); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return list;
}
