import { core } from './core';
import { face } from './face';
import { roadmap } from './roadmap';
import { wardrobe } from './wardrobe';
export const en = { ...core, ...face, ...roadmap, ...wardrobe } as const;
