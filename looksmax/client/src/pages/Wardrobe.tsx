import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useT } from '../lib/i18n';
import { useItems } from '../lib/wardrobe';
import { ErrorNote, Page, Tabs } from '../components/ui';
import { Body } from './wardrobe/Body';
import { Closet } from './wardrobe/Closet';
import { Gaps } from './wardrobe/Gaps';
import { Outfits } from './wardrobe/Outfits';

const TABS = ['closet', 'outfits', 'gaps', 'body'] as const;
type Tab = (typeof TABS)[number];

export default function Wardrobe() {
  const t = useT();
  const [sp, setSp] = useSearchParams();
  const [tab, setTab] = useState<Tab>((TABS as readonly string[]).includes(sp.get('tab') ?? '') ? (sp.get('tab') as Tab) : 'closet');
  const w = useItems();
  const go = (x: Tab) => { setTab(x); setSp(x === 'closet' ? {} : { tab: x }, { replace: true }); };
  return (
    <Page wide title={<>{t('ward.title1')} <em className="not-italic text-champagne">{t('ward.title2')}</em></>} lead={t('ward.lead')}>
      <Tabs value={tab} onChange={go} label={t('nav.wardrobe')} items={TABS.map((x) => ({ id: x, label: t(`ward.tab.${x}`) }))} />
      <ErrorNote error={w.error} onRetry={() => void w.reload()} />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} key={tab} className="fade">
        {tab === 'closet' && <Closet items={w.items} reload={w.reload} loading={w.loading} />}
        {tab === 'outfits' && <Outfits items={w.items} />}
        {tab === 'gaps' && <Gaps />}
        {tab === 'body' && <Body />}
      </div>
    </Page>
  );
}
