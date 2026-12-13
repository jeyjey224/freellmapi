import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../audit.js';
import { screenText } from '../lib/wellbeing.js';
import { authenticate, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import { alignFace, weeklyStreak } from '../engine/align.js';
import { asyncH, HttpError, j, parse } from '../lib/http.js';
import { assessPair } from '../photos/quality.js';
import type { Comparability } from '../../shared/common.js';
import type { GeometryMetrics, PhotoPrecheck } from '../../shared/schemas-photo.js';
import type { StoredAnalysis } from '../../shared/schemas-analysis.js';
import { hasConsent } from './consent.js';

export const CheckIn = z.object({
  sleepHours: z.number().min(0).max(14).optional(),
  workouts: z.number().int().min(0).max(14).optional(),
  skincareDays: z.number().int().min(0).max(7).optional(),
  mood: z.number().int().min(1).max(5).optional(),
  energy: z.number().int().min(1).max(5).optional(),
  weightKg: z.number().min(30).max(250).optional(),
});
type CheckIn = z.infer<typeof CheckIn>;

interface EntryRow { id: string; photo_id: string | null; aligned_photo_id: string | null; entry_date: string; checkin_json: string | null; note: string | null; created_at: string }

const today = () => new Date().toISOString().slice(0, 10);

export function progressRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);

  const view = (userId: string, e: EntryRow) => {
    const p = ctx.photos.tryRow(userId, e.photo_id);
    return { id: e.id, date: e.entry_date, photoId: e.photo_id, alignedPhotoId: e.aligned_photo_id, checkin: j<CheckIn | null>(e.checkin_json, null), note: e.note, comparability: p ? j<Comparability | null>(p.comparability_json, null) : null, createdAt: e.created_at };
  };

  r.get('/', (req, res) => {
    const u = req.user!;
    const rows = ctx.db.prepare('SELECT * FROM progress_entries WHERE user_id=? ORDER BY entry_date ASC, created_at ASC').all(u.id) as EntryRow[];
    const metricRows = ctx.db.prepare('SELECT kind, value, at, source FROM progress_metrics WHERE user_id=? ORDER BY at ASC').all(u.id) as { kind: string; value: number; at: string; source: string }[];
    const series: Record<string, { at: string; value: number }[]> = {};
    for (const m of metricRows) (series[m.kind] ??= []).push({ at: m.at, value: m.value });
    const analyses = (ctx.db.prepare('SELECT id, version, result_json, created_at FROM analyses WHERE user_id=? ORDER BY version ASC').all(u.id) as { id: string; version: number; result_json: string; created_at: string }[]).map((a) => {
      const s = j<StoredAnalysis | null>(a.result_json, null);
      return { id: a.id, version: a.version, at: a.created_at, overall: u.supportive ? null : (s?.overallScore ?? null), comparison: u.supportive ? null : (s?.comparison ?? null) };
    });
    const hist = ctx.db.prepare("SELECT at FROM roadmap_status_history WHERE user_id=? AND status='done' ORDER BY at ASC").all(u.id) as { at: string }[];
    const items = ctx.db.prepare("SELECT status FROM roadmap_items WHERE user_id=? AND generation=(SELECT MAX(generation) FROM roadmap_items WHERE user_id=?)").all(u.id, u.id) as { status: string }[];
    const streak = weeklyStreak(rows.map((x) => x.entry_date), today());
    res.json({
      entries: rows.map((x) => view(u.id, x)),
      series: u.supportive ? Object.fromEntries(Object.entries(series).filter(([k]) => !k.startsWith('analysis_'))) : series,
      analyses, streak,
      adherence: { done: items.filter((i) => i.status === 'done').length, total: items.length, completions: hist.map((h) => h.at) },
      supportive: u.supportive,
    });
  });

  r.post('/entries', asyncH(async (req, res) => {
    const u = req.user!;
    const b = parse(z.object({ photoId: z.string().uuid().optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), checkin: CheckIn.optional(), note: z.string().trim().max(500).optional() }), req.body);
    const date = b.date ?? today();
    if (date > today()) throw new HttpError(400, 'bad_date', 'The date cannot be in the future.');
    if (!b.photoId && !b.checkin && !b.note) throw new HttpError(400, 'empty', 'Add a photo, a check-in or a note.');
    let alignedId: string | null = null;
    let alignMode: string | null = null;
    if (b.photoId) {
      if (!hasConsent(ctx, u.id, 'progress_retention')) throw new HttpError(403, 'consent_required', 'Consent is required before progress photos are kept over time.', { missing: ['progress_retention'] });
      const photo = ctx.photos.row(u.id, b.photoId);
      if (photo.kind !== 'progress') throw new HttpError(400, 'bad_photo', 'This is not a progress photo.');
      const meta = j<{ precheck?: PhotoPrecheck | null }>(photo.meta_json, {});
      const geo = j<GeometryMetrics | null>(photo.geometry_json, null);
      const full = (await ctx.photos.read(u.id, photo.id, 'full')).data;
      const aligned = await alignFace(full, geo, meta.precheck?.faceBox ?? j<Comparability | null>(photo.comparability_json, null)?.faceBox ?? null);
      if (aligned) {
        alignedId = (await ctx.photos.ingest(u.id, aligned.image, { kind: 'aligned', pose: photo.pose, meta: { source: photo.id, mode: aligned.mode } })).id;
        alignMode = aligned.mode;
      }
    }
    const id = randomUUID();
    const t = now();
    ctx.db.transaction(() => {
      ctx.db.prepare('INSERT INTO progress_entries(id,user_id,photo_id,aligned_photo_id,entry_date,checkin_json,note,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, u.id, b.photoId ?? null, alignedId, date, b.checkin ? JSON.stringify(b.checkin) : null, b.note ?? null, t);
      const ins = ctx.db.prepare('INSERT INTO progress_metrics(user_id,kind,value,at,source) VALUES (?,?,?,?,?)');
      for (const [k, v] of Object.entries(b.checkin ?? {})) if (typeof v === 'number') ins.run(u.id, `checkin_${k}`, v, `${date}T12:00:00.000Z`, 'checkin');
    })();
    audit(ctx.db, u.id, 'progress_entry', { id, aligned: Boolean(alignedId) }, req.ip);
    // A note that shows distress switches the account to supportive mode and answers with crisis resources (SPEC 9.3).
    const distress = screenText(ctx, u, b.note, req.ip);
    res.status(201).json({ entry: view(u.id, ctx.db.prepare('SELECT * FROM progress_entries WHERE id=?').get(id) as EntryRow), alignMode, distress: distress.distress, resources: distress.resources });
  }));

  r.delete('/entries/:id', (req, res) => {
    const u = req.user!;
    const id = z.string().uuid().parse(req.params.id);
    const e = ctx.db.prepare('SELECT * FROM progress_entries WHERE id=? AND user_id=?').get(id, u.id) as EntryRow | undefined;
    if (!e) throw new HttpError(404, 'not_found', 'Entry not found.');
    ctx.db.prepare('DELETE FROM progress_entries WHERE id=?').run(id);
    for (const pid of [e.photo_id, e.aligned_photo_id]) if (pid && ctx.photos.tryRow(u.id, pid)) ctx.photos.remove(u.id, pid);
    res.json({ ok: true });
  });

  /** Fair comparison of two check-ins: are the photos comparable, and which reasons make them not? */
  r.get('/compare', (req, res) => {
    const u = req.user!;
    const q = parse(z.object({ a: z.string().uuid(), b: z.string().uuid() }), req.query);
    const get = (id: string) => {
      const e = ctx.db.prepare('SELECT * FROM progress_entries WHERE id=? AND user_id=?').get(id, u.id) as EntryRow | undefined;
      if (!e || !e.photo_id) throw new HttpError(404, 'not_found', 'Entry or photo not found.');
      const p = ctx.photos.row(u.id, e.photo_id);
      const c = j<Comparability | null>(p.comparability_json, null);
      return { e, c };
    };
    const A = get(q.a), B = get(q.b);
    const pair = A.c && B.c ? assessPair(A.c, B.c) : { comparable: false, score: 0, reasons: ['Quality data is missing for one of the photos.'] };
    const days = Math.round((new Date(B.e.entry_date).getTime() - new Date(A.e.entry_date).getTime()) / 86400000);
    res.json({ a: view(u.id, A.e), b: view(u.id, B.e), pair, days, note: pair.comparable ? 'These photos are comparable; differences of the same size as measurement noise are not shown as change.' : 'These photos differ in head angle, light, distance or expression. Treat visible differences with caution.' });
  });

  return r;
}
