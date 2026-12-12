import { Router } from 'express';
import { authenticate } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { asyncH } from '../lib/http.js';

export function statusRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx));
  r.get('/', asyncH(async (req, res) => {
    const deep = req.query.deep === '1' && Boolean(req.user);
    const report = await ctx.ai.capability.report({ deep, force: req.query.force === '1' && Boolean(req.user) });
    res.json({
      ...report,
      usage: req.user ? ctx.ai.usage(req.user.id) : null,
      env: { nodeEnv: ctx.cfg.isProd ? 'production' : 'development', secureCookies: ctx.cfg.secureCookies, masterKeyFromEnv: Boolean(process.env.MASTER_KEY) },
    });
  }));
  return r;
}
