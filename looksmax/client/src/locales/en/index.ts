import { core } from './core';
import { face } from './face';
import { roadmap } from './roadmap';
import { wardrobe } from './wardrobe';
import { tryon } from './tryon';
export const en = { ...core, ...face, ...roadmap, ...wardrobe, ...tryon } as const;
