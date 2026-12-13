import { core } from './core';
import { face } from './face';
import { roadmap } from './roadmap';
import { wardrobe } from './wardrobe';
import { tryon } from './tryon';
import { care } from './care';
import { progress } from './progress';
import { studio } from './studio';
export const en = { ...core, ...face, ...roadmap, ...wardrobe, ...tryon, ...care, ...progress, ...studio } as const;
