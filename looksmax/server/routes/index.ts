import { Router } from 'express';
import type { Ctx } from '../context.js';
import { analysisRoutes } from './analysis.js';
import { groomingRoutes } from './grooming.js';
import { lifestyleRoutes } from './lifestyle.js';
import { progressRoutes } from './progress.js';
import { roadmapRoutes } from './roadmap.js';
import { styleRoutes } from './style.js';
import { tryonRoutes } from './tryon.js';
import { wardrobeRoutes } from './wardrobe.js';

/** Feature routers. Auth/consent/photos/status/account/jobs are mounted by app.ts. */
export function featureRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use('/analysis', analysisRoutes(ctx));
  r.use('/lifestyle', lifestyleRoutes(ctx));
  r.use('/roadmap', roadmapRoutes(ctx));
  r.use('/grooming', groomingRoutes(ctx));
  r.use('/wardrobe', wardrobeRoutes(ctx));
  r.use('/style', styleRoutes(ctx));
  r.use('/tryon', tryonRoutes(ctx));
  r.use('/progress', progressRoutes(ctx));
  return r;
}
