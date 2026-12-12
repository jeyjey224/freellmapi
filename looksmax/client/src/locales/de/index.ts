import type { en } from '../en';
import { core } from './core';
import { face } from './face';
export const de: Record<keyof typeof en, string> = { ...core, ...face };
