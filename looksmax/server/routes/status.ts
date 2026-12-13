import { Router } from 'express';
import { authenticate } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { asyncH, HttpError } from '../lib/http.js';

export function statusRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx));
  r.get('/', asyncH(async (req, res) => {
    const user = req.user;
    // ?deep and ?force make real provider calls (one even generates an image), so they need a session and have a small budget.
    const probe = Boolean(user) && (req.query.deep === '1' || req.query.force === '1');
    if (user && probe) {
      const wait = ctx.limiters.status.take(`status:${user.id}`);
      if (wait) throw new HttpError(429, 'rate_limited', `The AI services were checked a moment ago. Try again in ${Math.ceil(wait / 60)} min.`);
    }
    const report = await ctx.ai.capability.report({ deep: probe && req.query.deep === '1', force: probe && req.query.force === '1' });
    if (!user) {
      // The public view is enough for the sign-in banner: is this real AI or the mock, and which parts are ready.
      // Upstream error text, provider hosts and deployment settings are only shown to signed-in users.
      const generic = { ok: 'Available.', needs_integration: 'Needs setup by whoever runs this server. Sign in for details.', error: 'Not answering right now. Sign in for details.' } as const;
      res.json({
        provider: report.provider, mock: report.mock, checkedAt: report.checkedAt, notes: report.notes, usage: null,
        items: report.items.map((i) => ({ key: i.key, state: i.state, label: i.label, detail: generic[i.state as keyof typeof generic] ?? generic.error, envVars: i.envVars })),
      });
      return;
    }
    res.json({
      ...report,
      usage: ctx.ai.usage(user.id),
      env: { nodeEnv: ctx.cfg.isProd ? 'production' : 'development', secureCookies: ctx.cfg.secureCookies, masterKeyFromEnv: Boolean(process.env.MASTER_KEY) },
    });
  }));
  return r;
}
