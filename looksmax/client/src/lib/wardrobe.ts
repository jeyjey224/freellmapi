import { get } from './api';
import { useAsync } from './hooks';
import type { WardrobeItemView } from '../../../shared/schemas-style';

export function useItems() {
  const r = useAsync(() => get<{ items: WardrobeItemView[] }>('/api/wardrobe/items'));
  return { ...r, items: r.data?.items ?? [] };
}

export const SLOTS = ['top', 'bottom', 'outer', 'shoes', 'accessory'] as const;
export type Slot = (typeof SLOTS)[number];
export const SLOT_OF: Record<string, Slot> = { tshirt: 'top', shirt: 'top', pants: 'bottom', shorts: 'bottom', jacket: 'outer', shoes: 'shoes', accessory: 'accessory' };
