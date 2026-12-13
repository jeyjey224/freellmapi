import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useT, type Key } from '../lib/i18n';
import { Dialog } from './ui';

/** Press `g`, then one of these keys, to jump to a page (same idea as GitHub's "go to" keys). */
export const GOTO: { key: string; to: string; label: Key }[] = [
  { key: 's', to: '/', label: 'nav.studio' }, { key: 'f', to: '/face', label: 'nav.face' }, { key: 'r', to: '/roadmap', label: 'nav.roadmap' }, { key: 'g', to: '/grooming', label: 'nav.grooming' },
  { key: 'w', to: '/wardrobe', label: 'nav.wardrobe' }, { key: 't', to: '/tryon', label: 'nav.tryon' }, { key: 'l', to: '/lookbook', label: 'nav.lookbook' }, { key: 'p', to: '/progress', label: 'nav.progress' },
  { key: 'h', to: '/lifestyle', label: 'nav.lifestyle' }, { key: 'y', to: '/style', label: 'nav.style' }, { key: 'a', to: '/status', label: 'nav.status' }, { key: ',', to: '/settings', label: 'nav.settings' },
];
const CHORD_MS = 1500;

function isTyping(el: EventTarget | null): boolean {
  const n = el as HTMLElement | null;
  return Boolean(n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)));
}

/** Global keyboard shortcuts. They never fire while typing, with a modifier held, or behind an open dialog. */
export function useShortcuts(): { open: boolean; setOpen: (v: boolean) => void } {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let armedAt = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.key === '?') { e.preventDefault(); setOpen(true); return; }
      const key = e.key.toLowerCase();
      if (armedAt && Date.now() - armedAt < CHORD_MS) {
        armedAt = 0;
        const hit = GOTO.find((g) => g.key === key);
        if (hit) { e.preventDefault(); nav(hit.to); }
        return;
      }
      if (key === 'g') armedAt = Date.now();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nav]);
  return { open, setOpen };
}

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} title={t('kbd.title')}>
      <p className="mb-4 mt-0 text-[13.5px] text-silver">{t('kbd.goto')}</p>
      <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-2 text-[14px]">
        {GOTO.map((g) => (
          <div key={g.key} className="flex items-center justify-between gap-3 border-b hair py-1.5">
            <dt className="text-bone">{t(g.label)}</dt>
            <dd className="m-0 flex items-center gap-1"><kbd className="kbd">g</kbd><kbd className="kbd">{g.key}</kbd></dd>
          </div>
        ))}
      </dl>
      <dl className="mb-0 mt-5 grid grid-cols-1 gap-y-2 text-[14px]">
        <div className="flex items-center justify-between gap-3 border-b hair py-1.5"><dt className="text-bone">{t('kbd.help')}</dt><dd className="m-0"><kbd className="kbd">?</kbd></dd></div>
        <div className="flex items-center justify-between gap-3 border-b hair py-1.5"><dt className="text-bone">{t('kbd.esc')}</dt><dd className="m-0"><kbd className="kbd">Esc</kbd></dd></div>
      </dl>
    </Dialog>
  );
}
