import { useState } from 'react';
import { GARMENT_CATEGORIES, type GarmentCategory } from '../../../../shared/common';
import { FITS, PATTERNS, SEASONS, type WardrobeItemView } from '../../../../shared/schemas-style';
import { del, patch, upload } from '../../lib/api';
import { useT, type Key } from '../../lib/i18n';
import { Icon } from '../../components/icons';
import { NeedConsent } from '../../components/Consent';
import { cx, Dialog, Empty, ErrorNote, Field, Notice, Photo, Spinner, useToast } from '../../components/ui';

export function Swatches({ item, size = 12 }: { item: WardrobeItemView; size?: number }) {
  return <span className="inline-flex gap-1">{item.attrs.colors.map((c) => <i key={c.hex} title={`${c.name ?? ''} ${c.hex}`} className="inline-block rounded-full border border-white/20" style={{ width: size, height: size, background: c.hex }} />)}</span>;
}

export function Cutout({ item, className }: { item: WardrobeItemView; className?: string }) {
  return (
    <div className={cx('frame stage relative', className)} style={{ aspectRatio: '1/1' }}>
      <Photo id={item.cutoutPhotoId ?? item.photoId} alt={item.name} variant="thumb" contain className="h-full w-full p-3" />
    </div>
  );
}

function Dots({ n }: { n: number }) { return <span aria-label={`${n}/5`} className="inline-flex gap-[3px]">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={cx('h-1 w-3 rounded-sm', i <= n ? 'bg-bone' : 'bg-white/15')} />)}</span>; }

function AddDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (i: WardrobeItemView) => void }) {
  const t = useT();
  const [cat, setCat] = useState<GarmentCategory | ''>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const send = async (file: File) => {
    setBusy(true); setErr(null); setNote(null);
    const f = new FormData();
    if (cat) f.set('category', cat);
    f.set('file', file, file.name || 'garment.jpg');
    try {
      const r = await upload<{ item: WardrobeItemView; aiNote: string | null }>('/api/wardrobe/items', f);
      if (r.aiNote) setNote(r.aiNote);
      onAdded(r.item);
      if (!r.aiNote) onClose();
    } catch (e) { setErr(e as Error); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={t('ward.add')}>
      <NeedConsent scopes={['ai_transfer']}>
        <p className="mb-5 text-[14px] text-silver">{t('ward.addLead')}</p>
        <Field label={t('ward.category')} hint={t('ward.categoryHint')}>
          {(id) => <select id={id} className="field" value={cat} onChange={(e) => setCat(e.target.value as GarmentCategory | '')}><option value="">{t('ward.auto')}</option>{GARMENT_CATEGORIES.map((c) => <option key={c} value={c}>{t(`garm.${c}` as Key)}</option>)}</select>}
        </Field>
        <ErrorNote error={err} />
        {note && <Notice kind="warn">{note}</Notice>}
        <label className={cx('btn btn-primary w-full cursor-pointer', busy && 'pointer-events-none opacity-60')}>
          {busy ? <><Spinner />{t('ward.cutting')}</> : t('common.choosePhoto')}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" data-testid="garment-file" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void send(f); }} />
        </label>
        <p className="mt-3 text-[12.5px] text-mute">{t('ward.photoTip')}</p>
      </NeedConsent>
    </Dialog>
  );
}

function EditDialog({ item, onClose, onSaved }: { item: WardrobeItemView | null; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const toast = useToast();
  const [d, setD] = useState<WardrobeItemView | null>(item);
  const [seen, setSeen] = useState(item?.id);
  if (item?.id !== seen) { setSeen(item?.id); setD(item); }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  if (!d) return <Dialog open={false} onClose={onClose} title="" children={null} />;
  const a = d.attrs;
  const set = (patchAttrs: Partial<typeof a>) => setD({ ...d, attrs: { ...a, ...patchAttrs } });
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await patch(`/api/wardrobe/items/${d.id}`, { name: d.name, category: d.category, subtype: a.subtype, colors: a.colors.map((c) => ({ hex: c.hex, name: c.name?.startsWith('#') ? undefined : c.name, share: c.share })), pattern: a.pattern, fit: a.fit, fabric: a.fabric, formality: a.formality, season: a.season, styleTags: a.styleTags });
      toast(t('settings.saved')); onSaved(); onClose();
    } catch (e) { setErr(e as Error); } finally { setBusy(false); }
  };
  return (
    <Dialog open={Boolean(item)} onClose={onClose} title={t('ward.edit')} wide>
      <div className="grid gap-8 md:grid-cols-[260px_1fr]">
        <div><Cutout item={d} /><p className="mt-3 text-[12.5px] text-mute">{a.source === 'ai' ? t('ward.readByAi', { c: a.confidence }) : a.source === 'default' ? t('ward.default') : t('ward.manual')}</p></div>
        <div>
          <ErrorNote error={err} />
          <div className="grid gap-x-5 md:grid-cols-2">
            <Field label={t('ward.name')}>{(id) => <input id={id} className="field" maxLength={60} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />}</Field>
            <Field label={t('ward.category')}>{(id) => <select id={id} className="field" value={d.category} onChange={(e) => setD({ ...d, category: e.target.value as GarmentCategory })}>{GARMENT_CATEGORIES.map((c) => <option key={c} value={c}>{t(`garm.${c}` as Key)}</option>)}</select>}</Field>
            <Field label={t('ward.pattern')}>{(id) => <select id={id} className="field" value={a.pattern} onChange={(e) => set({ pattern: e.target.value as typeof a.pattern })}>{PATTERNS.map((p) => <option key={p} value={p}>{t(`pat.${p}` as Key)}</option>)}</select>}</Field>
            <Field label={t('ward.fit')}>{(id) => <select id={id} className="field" value={a.fit} onChange={(e) => set({ fit: e.target.value as typeof a.fit })}>{FITS.map((p) => <option key={p} value={p}>{t(`fit.${p}` as Key)}</option>)}</select>}</Field>
            <Field label={t('ward.formality')} hint={t('ward.formalityHint')}>{(id) => <input id={id} type="range" min={1} max={5} step={1} className="w-full" value={a.formality} onChange={(e) => set({ formality: Number(e.target.value) })} />}</Field>
            <Field label={t('ward.fabric')}>{(id) => <input id={id} className="field" maxLength={40} value={a.fabric} onChange={(e) => set({ fabric: e.target.value })} />}</Field>
          </div>
          <p className="mb-2 text-[13px] text-silver">{t('ward.colours')}</p>
          <div className="mb-4 flex flex-wrap gap-3">
            {a.colors.map((c, i) => (
              <label key={i} className="plate-flat flex items-center gap-2 px-2.5 py-1.5 text-[12.5px]"><input type="color" aria-label={`${t('ward.colours')} ${i + 1}`} className="h-6 w-6 cursor-pointer border-0 bg-transparent p-0" value={c.hex} onChange={(e) => set({ colors: a.colors.map((x, k) => (k === i ? { ...x, hex: e.target.value, name: e.target.value } : x)) })} />{c.name ?? c.hex}</label>
            ))}
          </div>
          <p className="mb-2 text-[13px] text-silver">{t('ward.seasons')}</p>
          <div className="mb-5 flex flex-wrap gap-2">{SEASONS.map((s) => <button key={s} type="button" aria-pressed={a.season.includes(s)} className={cx('chip chip-btn', a.season.includes(s) && 'chip-on')} onClick={() => { const next = a.season.includes(s) ? a.season.filter((x) => x !== s) : [...a.season, s]; if (next.length) set({ season: next }); }}>{t(`season.${s}` as Key)}</button>)}</div>
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>{t('common.save')}</button>
            <button className="btn btn-danger" disabled={busy} onClick={() => { if (confirm(t('common.confirmDelete'))) void del(`/api/wardrobe/items/${d.id}`).then(() => { onSaved(); onClose(); }); }}><Icon name="trash" size={16} />{t('common.delete')}</button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

export function Closet({ items, reload, loading }: { items: WardrobeItemView[]; reload: () => Promise<void>; loading: boolean }) {
  const t = useT();
  const [view, setView] = useState<'grid' | 'rail'>('grid');
  const [cat, setCat] = useState<GarmentCategory | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<WardrobeItemView | null>(null);
  const shown = items.filter((i) => !cat || i.category === cat);

  const Card = ({ i }: { i: WardrobeItemView }) => (
    <button className="group block w-full text-left" onClick={() => setEditing(i)} data-testid="closet-item" aria-label={`${t('common.edit')} ${i.name}`}>
      <Cutout item={i} className="transition-transform duration-500 group-hover:-translate-y-0.5" />
      <p className="mt-2.5 truncate text-[14px]">{i.name}</p>
      <p className="mt-1 flex items-center justify-between text-[12px] text-mute"><span className="flex items-center gap-2"><Swatches item={i} />{t(`garm.${i.category}` as Key)}</span><Dots n={i.attrs.formality} /></p>
    </button>
  );

  return (
    <div>
      <div className="mb-7 flex flex-wrap items-center gap-2">
        <button className={cx('chip chip-btn', !cat && 'chip-on')} onClick={() => setCat(null)}>{t('road.all')} {items.length}</button>
        {GARMENT_CATEGORIES.map((c) => { const n = items.filter((i) => i.category === c).length; return n ? <button key={c} className={cx('chip chip-btn', cat === c && 'chip-on')} onClick={() => setCat(cat === c ? null : c)}>{t(`garm.${c}` as Key)} {n}</button> : null; })}
        <div className="ml-auto flex items-center gap-2">
          <div role="group" aria-label={t('ward.view')} className="flex overflow-hidden rounded-[3px] border border-line2">
            {(['grid', 'rail'] as const).map((v) => <button key={v} aria-pressed={view === v} aria-label={t(`ward.view.${v}` as Key)} title={t(`ward.view.${v}` as Key)} className={cx('grid h-9 w-10 place-items-center', view === v ? 'bg-bone text-ink' : 'text-silver')} onClick={() => setView(v)}><Icon name={v} size={17} /></button>)}
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => setAdding(true)} data-testid="add-garment"><Icon name="plus" size={16} />{t('ward.add')}</button>
        </div>
      </div>
      {!loading && items.length === 0 && <Empty title={t('ward.empty')} body={t('ward.emptyBody')} action={<button className="btn btn-primary" onClick={() => setAdding(true)}>{t('ward.add')}</button>} />}
      {view === 'grid' && shown.length > 0 && <ul className="stagger m-0 grid list-none grid-cols-2 gap-x-4 gap-y-8 p-0 sm:grid-cols-3 lg:grid-cols-5">{shown.map((i) => <li key={i.id}><Card i={i} /></li>)}</ul>}
      {view === 'rail' && shown.length > 0 && (
        <div className="space-y-10">
          {GARMENT_CATEGORIES.map((c) => { const row = shown.filter((i) => i.category === c); if (!row.length) return null; return (
            <section key={c} aria-label={t(`garm.${c}` as Key)}>
              <p className="micro mb-3">{t(`garm.${c}` as Key)}</p>
              <div className="relative">
                <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-line2 via-bone/40 to-line2" aria-hidden />
                <ul className="m-0 flex list-none gap-5 overflow-x-auto px-1 pb-4 pt-4 [scrollbar-width:thin]">{row.map((i) => <li key={i.id} className="w-[168px] shrink-0 md:w-[200px]"><div className="mx-auto mb-1 h-3 w-px bg-bone/40" aria-hidden /><Card i={i} /></li>)}</ul>
              </div>
            </section>
          ); })}
        </div>
      )}
      <AddDialog open={adding} onClose={() => setAdding(false)} onAdded={() => void reload()} />
      <EditDialog item={editing} onClose={() => setEditing(null)} onSaved={() => void reload()} />
    </div>
  );
}
