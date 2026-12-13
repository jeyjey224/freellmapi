import type { NextFunction, Request, Response } from 'express';
import type { Ctx, AuthUser } from '../context.js';
import { now } from '../db.js';
import { randomToken, safeEqual, sha256 } from '../lib/crypto.js';
import { HttpError } from '../lib/http.js';

export const COOKIE = 'chiaro_session';
const SESSION_DAYS = 14;

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* ignore malformed cookie */
    }
  }
  return out;
}

export function createSession(ctx: Ctx, userId: string, req: Request): { token: string; csrf: string; expires: Date } {
  const token = randomToken(32);
  const csrf = randomToken(24);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  ctx.db.prepare('INSERT INTO sessions(id,user_id,csrf_token,created_at,expires_at,last_seen_at,ip,user_agent) VALUES (?,?,?,?,?,?,?,?)').run(sha256(token), userId, csrf, now(), expires.toISOString(), now(), req.ip ?? null, String(req.headers['user-agent'] ?? '').slice(0, 200));
  return { token, csrf, expires };
}

export function setSessionCookie(ctx: Ctx, res: Response, token: string, expires: Date): void {
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: ctx.cfg.secureCookies, path: '/', expires });
}
export function clearSessionCookie(ctx: Ctx, res: Response): void {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: ctx.cfg.secureCookies, path: '/' });
}

interface SessionJoin {
  sid: string; csrf_token: string; expires_at: string; id: string; email: string; display_name: string | null; locale: 'en' | 'de'; adult_attested_at: string | null; supportive_mode: number;
}

export function authenticate(ctx: Ctx) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) {
      const sid = sha256(token);
      const r = ctx.db
        .prepare('SELECT s.id sid, s.csrf_token, s.expires_at, u.id, u.email, u.display_name, u.locale, u.adult_attested_at, u.supportive_mode FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?')
        .get(sid) as SessionJoin | undefined;
      if (r && Date.parse(r.expires_at) > Date.now()) {
        req.user = { id: r.id, email: r.email, displayName: r.display_name, locale: r.locale, adultAttestedAt: r.adult_attested_at, supportive: r.supportive_mode === 1 } satisfies AuthUser;
        req.sessionId = r.sid;
        req.csrf = r.csrf_token;
      } else if (r) ctx.db.prepare('DELETE FROM sessions WHERE id=?').run(sid);
    }
    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) return next(new HttpError(401, 'unauthenticated', 'Please sign in.'));
  next();
}

/** Scoring and attractiveness-related features are limited to attested adults (spec 9.1). */
export function requireAdult(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user?.adultAttestedAt) return next(new HttpError(403, 'adult_required', 'This feature is only available to adults who have confirmed they are 18 or older.'));
  next();
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** CSRF: Origin must match the host (when sent) and authenticated writes need the per-session token header. */
export function csrfGuard(ctx: Ctx) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (SAFE.has(req.method)) return next();
    const origin = req.headers.origin;
    if (origin) {
      let ok = false;
      try {
        const o = new URL(origin);
        ok = (ctx.cfg.publicOrigin ? origin === ctx.cfg.publicOrigin : false) || o.host === req.headers.host;
      } catch {
        ok = false;
      }
      if (!ok) return next(new HttpError(403, 'bad_origin', 'Cross-site request blocked.'));
    }
    if (req.user) {
      const sent = req.headers['x-csrf-token'];
      if (typeof sent !== 'string' || !req.csrf || !safeEqual(sent, req.csrf)) return next(new HttpError(403, 'csrf', 'Security token missing or expired. Reload the page and try again.'));
    }
    next();
  };
}
