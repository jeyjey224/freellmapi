import { useState } from 'react';
import { Link } from 'react-router';
import type { WardrobeItemView } from '../../../shared/schemas-style';
import { del, get, patch, post } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useLocale, useT } from '../lib/i18n';
import type { CollectionView, SavedOutfit } from '../lib/types';
import { Icon } from '../components/icons';
import { cx, Dialog, Empty, ErrorNote, Frame, Page, Section, useToast } from '../components/ui';
import { Cutout } from './wardrobe/Closet';
import { FlatLay } from './wardrobe/Outfits';

interface Tryon { id: string; status: 'verified' | 'warning'; resultPhotoId: string | null; itemIds: string[]; favourite: boolean; createdAt: string }
interface Book { outfits: SavedOutfit[]; items: WardrobeItemView[]; tryons: Tryon[]; collections: CollectionView[] }
type Ref = { kind: 'outfit' | 'tryon'; id: string };

function Thumb({ kind, refId, book }: { kind: 'outfit' | 'tryon' | 'item'; refId: string; book: Book }) {
  const t = useT();
  if (kind === 'tryon') { const x = book.tryons.find((y) => y.id === refId); return x?.resultPhotoId ? <Frame id={x.resultPhotoId} alt={t('look.tryons')} ratio="3/4" variant="thumb" top /> : null; }
  if (kind === 'outfit') { const o = book.outfits.find((y) => y.id === refId); return o ? <FlatLay items={book.items} ids={o.itemIds} compact /> : null; }
  const it = book.items.find((y) => y.id === refId);
  return it ? <div className="frame stage relative aspect-[3/4]"><Cutout item={it} className="absolute inset-0 h-full w-full" /></div> : null;
}

export default function Lookbook() {
  const t = useT();
  const locale = useLocale();
  const toast = useToast();
  const r = useAsync(() => get<Book>('/api/style/lookbook'));
  const [pick, setPick] = useState<Ref | null>(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState<Error | null>(null);
  const [view, setView] = useState<Tryon | null>(null);
  const b = r.data;
  const run = async (fn: () => Promise<unknown>, msg?: string) => { setErr(null); try { await fn(); await r.reload(); if (msg) toast(msg); } catch (e) { setErr(e as Error); } };
  const addTo = (cid: string) => pick && run(() => post(`/api/style/collections/${cid}/items`, { kind: pick.kind, refId: pick.id }), t('look.added')).then(() => setPick(null));
  const date = (s: string) => new Date(s).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const nothing = b && b.tryons.length === 0 && b.outfits.length === 0 && b.collections.length === 0;

  return (
    <Page wide title={<>{t('look.title1')} <em className="not-italic text-champagne">{t('look.title2')}</em></>} lead={t('look.lead')}>
      <ErrorNote error={r.error ?? err} onRetry={() => void r.reload()} />
      {nothing && <Empty title={t('look.empty')} body={t('look.emptyBody')} action={<Link className="btn btn-primary" to="/tryon">{t('nav.tryon')}</Link>} />}
      {b && !nothing && (
        <>
          <Section title={t('look.tryons')}>
            {b.tryons.length === 0 ? <p className="text-[14px] text-mute">{t('look.noTryons')}</p> : (
              <ul className="stagger m-0 grid list-none grid-cols-2 gap-4 p-0 md:grid-cols-4 xl:grid-cols-5" data-testid="lookbook-tryons">
                {b.tryons.map((x) => (
                  <li key={x.id} className="group relative">
                    <button type="button" className="block w-full text-left" onClick={() => setView(x)}><Frame id={x.resultPhotoId} alt={t('look.tryons')} ratio="3/4" variant="thumb" top /></button>
                    <div className="mt-2 flex items-center justify-between gap-2"><span className="text-[12.5px] text-mute">{date(x.createdAt)} <span className={cx('chip ml-1', x.status === 'verified' && 'chip-on')}>{t(x.status === 'verified' ? 'look.verified' : 'look.warning')}</span></span>
                      <span className="flex gap-1"><button className={cx('btn btn-quiet btn-sm', x.favourite && 'text-champagne')} aria-pressed={x.favourite} aria-label={x.favourite ? t('look.unfav') : t('look.fav')} onClick={() => void run(() => patch(`/api/tryon/${x.id}`, { favourite: !x.favourite }))}><Icon name="heart" size={16} /></button>
                        <button className="btn btn-quiet btn-sm" aria-label={t('look.addTo')} onClick={() => setPick({ kind: 'tryon', id: x.id })}><Icon name="plus" size={16} /></button></span></div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={t('look.outfits')}>
            {b.outfits.length === 0 ? <p className="text-[14px] text-mute">{t('look.noOutfits')}</p> : (
              <ul className="stagger m-0 grid list-none grid-cols-2 gap-4 p-0 md:grid-cols-4 xl:grid-cols-5" data-testid="lookbook-outfits">
                {b.outfits.map((o) => (
                  <li key={o.id}><FlatLay items={b.items} ids={o.itemIds} compact />
                    <div className="mt-2 flex items-start justify-between gap-2"><div><p className="text-[14px]">{o.name ?? t('look.unnamed')}</p><p className="num text-[12.5px] text-mute">{t('look.score', { n: o.score })}</p></div>
                      <span className="flex gap-1"><button className="btn btn-quiet btn-sm" aria-label={t('look.addTo')} onClick={() => setPick({ kind: 'outfit', id: o.id })}><Icon name="plus" size={16} /></button>
                        <button className="btn btn-quiet btn-sm" aria-label={t('look.deleteOutfit')} onClick={() => void run(() => del(`/api/style/outfits/${o.id}`))}><Icon name="trash" size={16} /></button></span></div></li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
      {b && (
        <Section title={t('look.collections')}>
          <form className="mb-8 flex max-w-[30rem] gap-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void run(() => post('/api/style/collections', { name: name.trim() }), t('look.collCreated')).then(() => setName('')); }}>
            <input className="field flex-1" placeholder={t('look.collName')} aria-label={t('look.newColl')} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} data-testid="collection-name" />
            <button className="btn" disabled={!name.trim()} data-testid="create-collection">{t('look.create')}</button>
          </form>
          <ul className="m-0 grid list-none gap-6 p-0" data-testid="collections">
            {b.collections.map((c) => (
              <li key={c.id} className="plate-flat p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h3 className="display m-0 text-[1.5rem] font-normal">{c.name}</h3>
                  <span className="flex gap-2"><button className="btn btn-quiet btn-sm" onClick={() => { const n = window.prompt(t('look.rename'), c.name); if (n && n.trim()) void run(() => patch(`/api/style/collections/${c.id}`, { name: n.trim() })); }}>{t('look.rename')}</button>
                    <button className="btn btn-quiet btn-sm" onClick={() => void run(() => del(`/api/style/collections/${c.id}`), t('look.removed'))}>{t('look.deleteColl')}</button></span></div>
                {c.items.length === 0 ? <p className="text-[13.5px] text-mute">{t('look.collEmpty')}</p> : (
                  <ul className="m-0 flex list-none gap-4 overflow-x-auto p-0 pb-2">{c.items.map((i) => <li key={i.id} className="relative w-[130px] shrink-0"><Thumb kind={i.kind} refId={i.refId} book={b} /><button className="btn btn-quiet btn-sm absolute right-1 top-1 bg-ink/70" aria-label={t('common.delete')} onClick={() => void run(() => del(`/api/style/collections/${c.id}/items/${i.id}`))}><Icon name="trash" size={14} /></button></li>)}</ul>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Dialog open={Boolean(pick)} onClose={() => setPick(null)} title={t('look.addTo')}>
        {b && b.collections.length === 0 ? <p className="text-silver">{t('look.collEmpty')}</p> : <ul className="m-0 grid list-none gap-2 p-0" aria-label={t('look.chooseColl')}>{b?.collections.map((c) => <li key={c.id}><button className="btn w-full justify-between" onClick={() => void addTo(c.id)}>{c.name}<span className="text-mute">{c.items.length}</span></button></li>)}</ul>}
      </Dialog>
      <Dialog open={Boolean(view)} onClose={() => setView(null)} title={t('look.tryons')} wide>
        {view && <div className="mx-auto max-w-[480px]"><Frame id={view.resultPhotoId} alt={t('look.tryons')} ratio="3/4" /><div className="mt-4 flex justify-between"><span className={cx('chip', view.status === 'verified' && 'chip-on')}>{t(view.status === 'verified' ? 'look.verified' : 'look.warning')}</span><Link className="btn btn-sm" to="/tryon">{t('look.openTryon')}</Link></div></div>}
      </Dialog>
    </Page>
  );
}
