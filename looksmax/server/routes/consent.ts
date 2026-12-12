import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authenticate, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import { HttpError, parse } from '../lib/http.js';
import { CONSENT_SCOPES, CONSENT_VERSION, type ConsentScope } from '../../shared/common.js';
import { randomUUID } from 'node:crypto';

export interface ConsentView {
  version: string;
  providerHost: string;
  providerName: string;
  mock: boolean;
  scopes: Record<ConsentScope, { granted: boolean; at: string | null }>;
}

export function consentState(ctx: Ctx, userId: string): ConsentView {
  const scopes = {} as ConsentView['scopes'];
  for (const s of CONSENT_SCOPES) {
    const row = ctx.db.prepare('SELECT granted_at, version FROM consents WHERE user_id=? AND scope=? AND revoked_at IS NULL ORDER BY granted_at DESC LIMIT 1').get(userId, s) as { granted_at: string; version: string } | undefined;
    scopes[s] = { granted: Boolean(row && row.version === CONSENT_VERSION), at: row?.granted_at ?? null };
  }
  return { version: CONSENT_VERSION, providerHost: ctx.ai.info.host, providerName: ctx.ai.info.provider, mock: ctx.ai.info.mock, scopes };
}

export const hasConsent = (ctx: Ctx, userId: string, scope: ConsentScope): boolean => consentState(ctx, userId).scopes[scope].granted;

export function requireConsent(ctx: Ctx, ...scopes: ConsentScope[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const missing = scopes.filter((s) => !hasConsent(ctx, req.user!.id, s));
    if (missing.length) return next(new HttpError(403, 'consent_required', 'Consent is required before images can be processed.', { missing }));
    next();
  };
}

export function consentRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);
  r.get('/', (req, res) => res.json(consentState(ctx, req.user!.id)));
  r.put('/', (req, res) => {
    const body = parse(z.object({ biometric: z.boolean(), ai_transfer: z.boolean(), progress_retention: z.boolean() }), req.body);
    const uid = req.user!.id;
    const cur = consentState(ctx, uid);
    for (const s of CONSENT_SCOPES) {
      const want = body[s];
      if (want && !cur.scopes[s].granted) {
        ctx.db.prepare('UPDATE consents SET revoked_at=? WHERE user_id=? AND scope=? AND revoked_at IS NULL').run(now(), uid, s);
        ctx.db.prepare('INSERT INTO consents(id,user_id,scope,version,provider_host,granted_at) VALUES (?,?,?,?,?,?)').run(randomUUID(), uid, s, CONSENT_VERSION, ctx.ai.info.host, now());
        audit(ctx.db, uid, 'consent_granted', { scope: s, version: CONSENT_VERSION }, req.ip);
      } else if (!want && cur.scopes[s].granted) {
        ctx.db.prepare('UPDATE consents SET revoked_at=? WHERE user_id=? AND scope=? AND revoked_at IS NULL').run(now(), uid, s);
        audit(ctx.db, uid, 'consent_revoked', { scope: s }, req.ip);
      }
    }
    res.json(consentState(ctx, uid));
  });
  return r;
}
