import { Router } from 'express';
import { Zip, ZipPassThrough, strToU8 } from 'fflate';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authenticate, clearSessionCookie, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import { verifyPassword } from '../lib/crypto.js';
import { asyncH, HttpError, parse } from '../lib/http.js';
import type { PhotoRow } from '../photos/service.js';

/** Every table that holds a user's rows. A test compares this list with the schema, so a new table cannot be forgotten. */
export const USER_TABLES = ['consents', 'photos', 'analyses', 'roadmap_items', 'roadmap_meta', 'roadmap_status_history', 'grooming_plans', 'hair_previews', 'lifestyle_assessments', 'wardrobe_items', 'body_profiles', 'style_profiles', 'outfits', 'tryon_jobs', 'collections', 'collection_items', 'progress_entries', 'progress_metrics', 'ai_usage', 'ai_jobs', 'ai_cache', 'audit_log'];
const OMIT = new Set(['blob_ref', 'thumb_ref', 'content_hash']);

export function accountRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);

  r.get('/export', asyncH(async (req, res) => {
    const uid = req.user!.id;
    const wait = ctx.limiters.export.take(`export:${uid}`);
    if (wait) throw new HttpError(429, 'rate_limited', 'Please wait before exporting again.');
    const data: Record<string, unknown> = { exportedAt: now(), format: 'chiaro-export-v1', user: ctx.db.prepare('SELECT id,email,display_name,locale,adult_attested_at,supportive_mode,created_at FROM users WHERE id=?').get(uid) };
    for (const t of USER_TABLES) {
      const rows = ctx.db.prepare(`SELECT * FROM ${t} WHERE user_id = ?`).all(uid) as Record<string, unknown>[];
      data[t] = rows.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => !OMIT.has(k))));
    }
    // Sessions are exported without their id and CSRF token: a leaked export must not be a login.
    data.sessions = ctx.db.prepare('SELECT created_at, expires_at, last_seen_at, ip, user_agent FROM sessions WHERE user_id = ?').all(uid);
    const photos = ctx.db.prepare('SELECT * FROM photos WHERE user_id=?').all(uid) as PhotoRow[];
    audit(ctx.db, uid, 'export', { photos: photos.length }, req.ip);
    res.set({ 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="chiaro-export.zip"', 'cache-control': 'no-store' });
    const zip = new Zip((err, chunk, final) => {
      if (err) return void res.destroy(err);
      res.write(chunk);
      if (final) res.end();
    });
    const add = (name: string, bytes: Uint8Array) => {
      const f = new ZipPassThrough(name);
      zip.add(f);
      f.push(bytes, true);
    };
    add('data.json', strToU8(JSON.stringify(data, null, 2)));
    for (const p of photos) {
      const { data: bytes, mime } = await ctx.photos.read(uid, p.id, 'full');
      add(`images/${p.kind}/${p.id}.${mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg'}`, new Uint8Array(bytes));
    }
    zip.end();
  }));

  r.post('/delete', asyncH(async (req, res) => {
    const body = parse(z.object({ password: z.string().max(200), confirm: z.literal('DELETE') }), req.body);
    const uid = req.user!.id;
    const wait = ctx.limiters.reauth.take(`del:${uid}`);
    if (wait) throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again later.');
    const row = ctx.db.prepare('SELECT password_hash FROM users WHERE id=?').get(uid) as { password_hash: string };
    if (!(await verifyPassword(body.password, row.password_hash))) throw new HttpError(403, 'bad_credentials', 'Password is incorrect.');
    const files = ctx.photos.removeAllBlobs(uid);
    ctx.db.transaction(() => {
      ctx.db.prepare('DELETE FROM users WHERE id=?').run(uid); // FK cascade removes every owned row
      // audit_log has no foreign key on purpose (it also records failed logins for unknown emails), so the
      // cascade does not reach it. Remove this user's entries (user id, IP, wellbeing reasons) explicitly.
      const trail = ctx.db.prepare('DELETE FROM audit_log WHERE user_id = ?').run(uid).changes;
      // What remains is an anonymous event: no user id, no IP address, only counts.
      audit(ctx.db, null, 'account_deleted', { photosRemoved: files, auditEntriesRemoved: trail });
    })();
    ctx.blobs.forget(uid);
    clearSessionCookie(ctx, res);
    res.json({ ok: true, photosRemoved: files });
  }));

  return r;
}
