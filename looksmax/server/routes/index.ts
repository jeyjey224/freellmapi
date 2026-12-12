import { Router } from 'express';
import type { Ctx } from '../context.js';

/** Feature routers are mounted here as they are implemented. */
export function featureRoutes(_ctx: Ctx): Router {
  return Router();
}
