import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authenticate, clearSessionCookie, createSession, requireAuth, setSessionCookie } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import { hashPassword, newDataKey, verifyPassword, wrapKey } from '../lib/crypto.js';
import { asyncH, HttpError, parse } from '../lib/http.js';
import { LocaleSchema } from '../../shared/common.js';
import { randomUUID } from 'node:crypto';
import { consentState } from './consent.js';

const COMMON = new Set(['password123', '1234567890', 'qwertyuiop', 'passwordpassword', 'iloveyou123', '0123456789', 'letmein1234', 'welcome1234']);

const Password = z.string().min(10, 'Use at least 10 characters.').max(200);
const Register = z.object({
  email: z.string().trim().toLowerCase().max(200).pipe(z.email()),
  password: Password,
  adult: z.literal(true, { error: 'You must confirm that you are 18 or older.' }),
  locale: LocaleSchema.default('en'),
  displayName: z.string().trim().max(60).optional(),
});
const Login = z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().max(200) });

const DUMMY = await hashPassword('timing-equalisation-dummy');

export function authRoutes(ctx: Ctx): Router {
  const r = Router();

  const publicUser = (u: NonNullable<Express.Request['user']>) => ({ id: u.id, email: u.email, displayName: u.displayName, locale: u.locale, adult: Boolean(u.adultAttestedAt), supportive: u.supportive });

  r.post('/register', asyncH(async (req, res) => {
    const wait = ctx.limiters.register.take(req.ip ?? 'ip');
    if (wait) throw new HttpError(429, 'rate_limited', `Too many sign-up attempts. Try again in ${Math.ceil(wait / 60)} min.`);
    const body = parse(Register, req.body);
    if (COMMON.has(body.password.toLowerCase()) || body.password.toLowerCase() === body.email) throw new HttpError(400, 'weak_password', 'That password is too easy to guess. Choose something longer and less common.');
    const id = randomUUID();
    const wrapped = wrapKey(ctx.cfg.masterKey, newDataKey(), id);
    const hash = await hashPassword(body.password);
    try {
      ctx.db.prepare('INSERT INTO users(id,email,password_hash,display_name,locale,adult_attested_at,wrapped_key,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, body.email, hash, body.displayName ?? null, body.locale, now(), wrapped, now());
    } catch (e) {
      if (String((e as Error).message).includes('UNIQUE')) throw new HttpError(409, 'register_failed', 'We could not create an account with those details. Try signing in instead.');
      throw e;
    }
    audit(ctx.db, id, 'register', {}, req.ip);
    const s = createSession(ctx, id, req);
    setSessionCookie(ctx, res, s.token, s.expires);
    res.status(201).json({ user: { id, email: body.email, displayName: body.displayName ?? null, locale: body.locale, adult: true, supportive: false }, csrfToken: s.csrf });
  }));

  r.post('/login', asyncH(async (req, res) => {
    const body = parse(Login, req.body);
    // Three budgets: per IP, per (account, IP) and a higher per-account ceiling. Counting the account together with the
    // IP means a stranger hammering someone's email cannot lock that person out from their own device.
    const wait = Math.max(
      ctx.limiters.login.take(`ip:${req.ip}`),
      ctx.limiters.login.take(`pair:${body.email}|${req.ip}`),
      ctx.limiters.loginEmail.take(`em:${body.email}`),
    );
    if (wait) throw new HttpError(429, 'rate_limited', `Too many sign-in attempts. Try again in ${Math.ceil(wait / 60)} min.`);
    const row = ctx.db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(body.email) as { id: string; password_hash: string } | undefined;
    const ok = await verifyPassword(body.password, row?.password_hash ?? DUMMY);
    if (!row || !ok) {
      audit(ctx.db, row?.id ?? null, 'login_failed', {}, req.ip);
      throw new HttpError(401, 'bad_credentials', 'Email or password is incorrect.');
    }
    ctx.limiters.login.reset(`pair:${body.email}|${req.ip}`);
    const s = createSession(ctx, row.id, req);
    setSessionCookie(ctx, res, s.token, s.expires);
    audit(ctx.db, row.id, 'login', {}, req.ip);
    const u = ctx.db.prepare('SELECT id,email,display_name,locale,adult_attested_at,supportive_mode FROM users WHERE id=?').get(row.id) as { id: string; email: string; display_name: string | null; locale: 'en' | 'de'; adult_attested_at: string | null; supportive_mode: number };
    res.json({ user: { id: u.id, email: u.email, displayName: u.display_name, locale: u.locale, adult: Boolean(u.adult_attested_at), supportive: u.supportive_mode === 1 }, csrfToken: s.csrf });
  }));

  r.get('/me', authenticate(ctx), (req, res) => {
    if (!req.user) return void res.json({ user: null, csrfToken: null });
    res.json({ user: publicUser(req.user), csrfToken: req.csrf, consent: consentState(ctx, req.user.id), ai: { ...ctx.ai.info, usage: ctx.ai.usage(req.user.id) } });
  });

  r.post('/logout', authenticate(ctx), (req, res) => {
    if (req.sessionId) ctx.db.prepare('DELETE FROM sessions WHERE id=?').run(req.sessionId);
    clearSessionCookie(ctx, res);
    res.json({ ok: true });
  });

  r.post('/logout-all', authenticate(ctx), requireAuth, (req, res) => {
    const n = ctx.db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user!.id).changes;
    audit(ctx.db, req.user!.id, 'logout_all', { sessions: n }, req.ip);
    clearSessionCookie(ctx, res);
    res.json({ ok: true, sessionsEnded: n });
  });

  r.post('/password', authenticate(ctx), requireAuth, asyncH(async (req, res) => {
    const body = parse(z.object({ current: z.string().max(200), next: Password }), req.body);
    const u = req.user!;
    const wait = ctx.limiters.reauth.take(`pw:${u.id}`);
    if (wait) throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again later.');
    const row = ctx.db.prepare('SELECT password_hash FROM users WHERE id=?').get(u.id) as { password_hash: string };
    if (!(await verifyPassword(body.current, row.password_hash))) throw new HttpError(403, 'bad_credentials', 'Current password is incorrect.');
    if (COMMON.has(body.next.toLowerCase()) || body.next === body.current) throw new HttpError(400, 'weak_password', 'Choose a new, less common password.');
    ctx.db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await hashPassword(body.next), u.id);
    ctx.db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    audit(ctx.db, u.id, 'password_change', {}, req.ip);
    const s = createSession(ctx, u.id, req);
    setSessionCookie(ctx, res, s.token, s.expires);
    res.json({ ok: true, csrfToken: s.csrf });
  }));

  r.patch('/me', authenticate(ctx), requireAuth, (req, res) => {
    const body = parse(z.object({ locale: LocaleSchema.optional(), displayName: z.string().trim().max(60).nullable().optional() }), req.body);
    if (body.locale) ctx.db.prepare('UPDATE users SET locale=? WHERE id=?').run(body.locale, req.user!.id);
    if (body.displayName !== undefined) ctx.db.prepare('UPDATE users SET display_name=? WHERE id=?').run(body.displayName, req.user!.id);
    res.json({ ok: true });
  });

  return r;
}
