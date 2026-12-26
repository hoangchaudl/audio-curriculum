import { useT } from './language';
import React, { useState } from 'react';
import { card, input, primaryBtn, secondaryBtn } from '../components/assessment/ui';
import { ProductParts, ProductType, STEMS, auSignature, buildAuFilename, productOf } from './model';
import { Banner } from './pages';
import { CatalogTitle, useTitleCatalog } from './titleCatalog';

const lbl = 'block text-sm font-bold text-gray-700';
const TYPES: [ProductType, string][] = [['Ep', 'Episode'], ['Ex', 'Extra'], ['Sn', 'Single'], ['Dm', 'Demo']];
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), LOWER = UPPER.map(c => c.toLowerCase());

const EMPTY_F = { lang: '', mix: false, version: '', note: '', stem: '' };
const EMPTY_P: ProductParts = { type: 'Ep', episode: '', kind: '', order: '', variant: '' };

export const NamingBuilder: React.FC<{ email: string; catalog?: CatalogTitle[] }> = ({ email, catalog }) => {
  const t = useT();
  const live = useTitleCatalog();
  const titles = catalog ?? live.titles;
  const [code, setCode] = useState('');
  const [f, setF] = useState(EMPTY_F);
  const [p, setP] = useState<ProductParts>(EMPTY_P);
  const [notice, setNotice] = useState('');
  const title = titles.find(c => c.code === code) ?? titles[0];
  const set = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setNotice(''); };
  const setProd = (x: Partial<ProductParts>) => { setP({ ...p, ...x }); setNotice(''); };
  const clear = () => { setCode(''); setF(EMPTY_F); setP(EMPTY_P); setNotice(''); };
  const product = productOf(p);
  const signature = auSignature(email); // from the signed-in email: chau@story.co → chau
  // The first catalog language is the original. Webtoon names carry a language only when it differs;
  // Audible names always carry one, so the original is offered and picked by default.
  const audible = /audible/i.test(title?.partner ?? '');
  const langs = (audible ? title?.languages : title?.languages.slice(1)) ?? [];
  const lang = audible ? f.lang || langs[0] || '' : f.lang;
  const stem = f.stem;
  const { name, errors } = buildAuFilename({ ...f, lang, product, story: title?.code ?? '', signature });
  return <div className="space-y-5">
    <header><h1 className="font-bold text-2xl text-gray-900 tracking-tight">{t("Naming Builder")}</h1>
      <p className="text-sm text-gray-600">{t("Build an AU file name for the Premiere StoryCo Exporter.")}</p></header>
    {!title && !catalog && live.loading ? <p role="status" className="text-sm text-gray-600">{t("Loading…")}</p> : !title ? <Banner>{t("No titles loaded from the Title Catalog. Check that you are signed in and the catalog URL is set.")}{!catalog && live.problem && <span className="block font-mono text-xs mt-1">{live.problem}</span>}</Banner> : <section className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2 font-mono text-sm" aria-label={t("File name pattern")}>
        {([
          [t("Product"), p.order ? product : '', false], [t("Title"), title.code, false], [t("Language"), lang, !audible],
          ...(stem ? [[t("Stem"), stem, false]] : [['AU', 'AU', false], ['MIX', f.mix ? 'MIX' : '', true], [t("Version"), f.version && `v${f.version}`, false], [t("Note"), f.note, true]]),
          [t("Signature"), signature, false],
        ] as [string, string, boolean][]).map(([label, value, optional], i) => <React.Fragment key={i}>
          {i > 0 && <span className="text-gray-300">_</span>}
          <span className={`rounded-md border px-2 py-1 ${value ? 'border-transparent bg-brand/10 font-bold text-gray-900' : optional ? 'border-dashed border-gray-300 text-gray-400' : 'border-transparent bg-gray-100 text-gray-500'}`}
            title={optional ? t("Optional") : undefined}>{value || (optional ? `[${label}]` : label)}</span>
        </React.Fragment>)}
      </div>
      <div className="space-y-2">
        <div className="text-sm font-bold text-gray-700">{t("Type")}</div>
        <div className="flex flex-wrap gap-2" role="group">{TYPES.map(([v, label]) => <button key={v} type="button" aria-pressed={p.type === v}
          className={p.type === v ? primaryBtn : secondaryBtn} onClick={() => setProd({ type: v, kind: v === 'Sn' && !p.kind ? 'A' : p.kind })}>{t(label)}</button>)}</div>
        <div className="grid sm:grid-cols-4 gap-4">
          <label className={lbl}>{t("Episode")}<input type="number" min={1} disabled={p.type !== 'Ex'} className={`${input} mt-1`} value={p.type === 'Ex' ? p.episode : ''} onChange={e => setProd({ episode: e.target.value })} /></label>
          <label className={lbl}>{t("Kind")}<select className={`${input} mt-1`} value={p.kind} onChange={e => setProd({ kind: e.target.value })}>
            {p.type !== 'Sn' && <option value="">—</option>}{UPPER.map(c => <option key={c}>{c}</option>)}</select></label>
          <label className={lbl}>{t("Number")}<input type="number" min={1} className={`${input} mt-1`} value={p.order} onChange={e => setProd({ order: e.target.value })} /></label>
          <label className={lbl}>{t("Variant")}<select className={`${input} mt-1`} value={p.variant} onChange={e => setProd({ variant: e.target.value })}>
            <option value="">—</option>{LOWER.map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        <p className="text-sm text-gray-600">{t("Product")}: <span className="font-mono">{product}</span></p>
      </div>
      <div className="space-y-2">
        <div className="text-sm font-bold text-gray-700">{t("File")}</div>
        <div className="flex flex-wrap gap-2" role="group">{['', ...STEMS].map(v => <button key={v} type="button" aria-pressed={stem === v}
          className={stem === v ? primaryBtn : secondaryBtn} onClick={() => set({ stem: v })}>{v ? `${t("Stem")} ${v}` : t("AU file")}</button>)}</div>
        {stem && <p className="text-sm text-gray-600">{t("Stems are exported once the episode is final: no AU, MIX or version. Re-exporting overwrites the same name.")}</p>}
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className={lbl}>{t("Title")}<select className={`${input} mt-1`} value={title.code} onChange={e => { setCode(e.target.value); set({ lang: '' }); }}>
          {titles.map(c => <option key={c.code} value={c.code}>{c.code} · {c.name} ({c.partner})</option>)}</select></label>
        <label className={lbl}>{t("Language")}<select className={`${input} mt-1`} disabled={!langs.length} value={lang} onChange={e => set({ lang: e.target.value })}>
          {!audible && <option value="">{t("Original language (omit)")}{title.languages[0] ? ` · ${title.languages[0]}` : ''}</option>}{langs.map(l => <option key={l}>{l}</option>)}</select></label>
        {!stem && <>
          <label className={lbl}>{t("Version")}<input className={`${input} mt-1`} inputMode="numeric" placeholder="6" value={f.version} onChange={e => set({ version: e.target.value.trim() })} /></label>
          <label className={lbl}>{t("Note (optional)")}<input className={`${input} mt-1`} maxLength={20} placeholder="skyfix" value={f.note} onChange={e => set({ note: e.target.value.trim() })} /></label>
        </>}
      </div>
      <p className="text-sm text-gray-600">{t("Signature")}: <span className="font-mono">{signature}</span></p>
      {!stem && <label className="flex items-center gap-2 text-sm font-semibold text-gray-700"><input type="checkbox" className="accent-brand" checked={f.mix} onChange={e => set({ mix: e.target.checked })} />{t("Mastered mix (MIX)")}</label>}
      {name ? <>
        <label className={lbl}>{t("Filename preview")}<input readOnly value={name} className={`${input} mt-1 font-mono`} /></label>
        <button className={primaryBtn} onClick={async () => {
          try { await navigator.clipboard.writeText(name); setNotice(t('Copied.')); }
          catch { setNotice(t('Could not copy. Select the preview and copy it manually.')); }
        }}>{t("Copy filename")}</button>
      </> : <ul className="text-sm text-gray-600 list-disc pl-5">{errors.map(e => <li key={e}>{t(e)}</li>)}</ul>}
      <button type="button" className={secondaryBtn} onClick={clear}>{t("Clear")}</button>
      {notice && <Banner>{t(notice)}</Banner>}
    </section>}
  </div>;
};
