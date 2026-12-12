import { core } from './core';
import { face } from './face';
export const en = { ...core, ...face } as const;
