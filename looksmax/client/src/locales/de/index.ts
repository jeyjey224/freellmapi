import type { en } from '../en';
import { core } from './core';
import { face } from './face';
import { roadmap } from './roadmap';
import { wardrobe } from './wardrobe';
export const de: Record<keyof typeof en, string> = { ...core, ...face, ...roadmap, ...wardrobe };
