import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';

export function jobRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);
  r.get('/:id', (req, res) => res.json(ctx.jobs.get(req.user!.id, z.string().uuid().parse(req.params.id))));
  return r;
}
