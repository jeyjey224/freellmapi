import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authenticate, requireAdult, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import { systemPrompt } from '../ai/prompts.js';
import { dropViolating, redact } from '../ai/safety.js';
import { asyncH, HttpError, j, parse } from '../lib/http.js';
import { RoadmapAi, type RoadmapItemAi, type RoadmapItemView, type StoredAnalysis } from '../../shared/schemas-analysis.js';
import type { StyleProfileAi } from '../../shared/schemas-style.js';
import type { ScoreResult } from '../../shared/instruments.js';
import { requireConsent } from './consent.js';

const HORIZON_ORDER = { immediate: 0, short: 1, long: 2 } as const;

export function priorityOf(i: Pick<RoadmapItemAi, 'impact' | 'difficulty' | 'costMax' | 'hardmaxx' | 'evidenceLevel'>): number {
  const effort = 0.5 + i.difficulty * 0.5 + Math.log10(1 + i.costMax / 10);
  const natural = i.hardmaxx ? 0.55 : 1; // natural, safe, realistic first
  const evidence = { strong: 1.1, moderate: 1, weak: 0.85, 'aesthetic-opinion': 0.8 }[i.evidenceLevel];
  return Math.round(((i.impact.score / effort) * natural * evidence) * 100) / 100;
}

/** Enforces hardmaxx rules on every generated item (spec 9.4). Exported for tests. */
export function enforceItemRules(items: RoadmapItemAi[], allowHardmaxx: boolean): { items: RoadmapItemAi[]; dropped: number } {
  let dropped = 0;
  const out: RoadmapItemAi[] = [];
  const filtered = dropViolating(items);
  dropped += filtered.dropped;
  for (const raw of filtered.kept) {
    const it: RoadmapItemAi = { ...raw, currency: raw.currency?.toUpperCase().slice(0, 3) || 'EUR', costMax: Math.max(raw.costMin, raw.costMax), impact: { score: raw.impact.score, low: Math.min(raw.impact.low, raw.impact.score), high: Math.max(raw.impact.high, raw.impact.score) } };
    const medical = it.hardmaxx || ['medical', 'dermatology', 'dental'].includes(it.category);
    if (it.hardmaxx) {
      if (!allowHardmaxx || !it.requiresSpecialist || it.safety.length === 0) { dropped++; continue; }
      it.horizon = 'long';
    }
    if (medical && !it.requiresSpecialist && it.hardmaxx) { dropped++; continue; }
    out.push(it);
  }
  return { items: out, dropped };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function roadmapRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);

  const list = (userId: string): { items: RoadmapItemView[]; generation: number; summary: string | null } => {
    const rows = ctx.db.prepare('SELECT id, horizon, priority, status, item_json, updated_at, generation FROM roadmap_items WHERE user_id=? ORDER BY generation DESC, priority DESC').all(userId) as { id: string; horizon: RoadmapItemAi['horizon']; priority: number; status: RoadmapItemView['status']; item_json: string; updated_at: string; generation: number }[];
    const gen = rows[0]?.generation ?? 0;
    const items = rows.filter((x) => x.generation === gen).map((x) => ({ ...j<RoadmapItemAi>(x.item_json, {} as RoadmapItemAi), id: x.id, status: x.status, priority: x.priority, updatedAt: x.updated_at })).sort((a, b) => HORIZON_ORDER[a.horizon] - HORIZON_ORDER[b.horizon] || b.priority - a.priority);
    const sum = ctx.db.prepare('SELECT summary FROM roadmap_meta WHERE user_id=?').get(userId) as { summary: string } | undefined;
    return { items, generation: gen, summary: sum?.summary ?? null };
  };

  const visible = (x: RoadmapItemView[], supportive: boolean) => (supportive ? x.filter((i) => !i.hardmaxx) : x);

  r.get('/', (req, res) => {
    const l = list(req.user!.id);
    const items = visible(l.items, req.user!.supportive);
    const done = items.filter((i) => i.status === 'done').length;
    res.json({ items, summary: l.summary, generation: l.generation, progress: { done, total: items.length }, hardmaxxHidden: req.user!.supportive });
  });

  r.post('/generate', requireAdult, requireConsent(ctx, 'ai_transfer'), asyncH(async (req, res) => {
    const u = req.user!;
    if (!ctx.ai.provider.isConfigured('text')) throw new HttpError(503, 'not_configured', 'AI is not configured: the roadmap needs a text model. See the Status page.');
    const analysisRow = ctx.db.prepare('SELECT result_json FROM analyses WHERE user_id=? ORDER BY version DESC LIMIT 1').get(u.id) as { result_json: string } | undefined;
    if (!analysisRow) throw new HttpError(409, 'needs_analysis', 'Run a face analysis first: the roadmap is built from it.');
    const a = JSON.parse(analysisRow.result_json) as StoredAnalysis;
    const groom = ctx.db.prepare("SELECT result_json FROM grooming_plans WHERE user_id=? ORDER BY created_at DESC LIMIT 1").get(u.id) as { result_json: string } | undefined;
    const life = ctx.db.prepare('SELECT scores_json FROM lifestyle_assessments WHERE user_id=? ORDER BY created_at DESC LIMIT 1').get(u.id) as { scores_json: string } | undefined;
    const style = ctx.db.prepare('SELECT result_json FROM style_profiles WHERE user_id=?').get(u.id) as { result_json: string | null } | undefined;
    const allowHardmaxx = !u.supportive && Boolean(u.adultAttestedAt);
    const jobId = ctx.jobs.start(u.id, 'roadmap', {}, async (job) => {
      job.progress(0.1, 'Planning');
      const feat = a.features.map((f) => `${f.key}: ${u.supportive || f.score == null ? 'n/a' : `${f.score} (+-${f.uncertainty})`}; ${f.changeability}; evidence ${f.evidenceLevel}; ${f.notAssessable ? 'NOT ASSESSABLE' : f.summary.slice(0, 120)}`).join('\n');
      const lifeTxt = life ? (j<ScoreResult[]>(life.scores_json, [])).map((s) => `${s.id}: ${s.percent}% (${s.band})`).join(', ') : 'not assessed';
      const styleTxt = style?.result_json ? (JSON.parse(style.result_json) as StyleProfileAi).aesthetics.slice().sort((x, y) => y.fit - x.fit).slice(0, 2).map((x) => x.key).join(', ') : 'not set';
      const out = await ctx.ai.scoped(u.id).text({
        system: systemPrompt('You build honest, prioritised improvement roadmaps for adults from a facial analysis, grooming plan, lifestyle scores and style profile. Natural, safe and realistic options come first.', u.locale, `Write costs in EUR. Items marked hardmaxx must be professionally supervised only and must carry requiresSpecialist=true and at least one safety note recommending a licensed specialist${allowHardmaxx ? '' : '. DO NOT include any hardmaxx item at all for this user.'}.`),
        prompt: `Build a roadmap with 12-18 items split across three horizons.\nimmediate = haircut, grooming, skincare basics, eyebrows, clothing.\nshort = routines, fitness, posture, styling.\nlong = ${allowHardmaxx ? 'professionally supervised options only (dermatology, dental/orthodontic, hair-restoration medicine, surgical consults), clearly separated from evidence-based basics' : 'dental care and skin care only; NO medical or surgical enhancement items'}.\nFor each item give what, why, how (concrete steps), difficulty 1-5, cost range in EUR, expected impact with an uncertainty band (score and low/high on 0-10), time to effect, evidence level, safety notes, hardmaxx flag, requiresSpecialist flag and linkedFeature when it addresses a specific analysed feature. Separate evidence-based items from subjective aesthetic preference using evidenceLevel.\n\nFACE ANALYSIS (photo-based estimates):\n${feat}\n\nGROOMING PLAN: ${groom ? 'present (hair/skincare recommendations exist; do not repeat them verbatim)' : 'not generated yet'}\nLIFESTYLE SCORES: ${lifeTxt}\nTOP STYLE AESTHETICS: ${styleTxt}`,
        schema: RoadmapAi, schemaName: 'roadmap', locale: u.locale, samples: 1,
      });
      job.progress(0.8, 'Applying safety rules');
      const { items, dropped } = enforceItemRules(redact(out.data).value.items, allowHardmaxx);
      if (items.length < 4) throw new HttpError(502, 'invalid_output', 'The AI roadmap was rejected by the safety rules. Please try again.');
      const prev = ctx.db.prepare('SELECT MAX(generation) g FROM roadmap_items WHERE user_id=?').get(u.id) as { g: number | null };
      const gen = (prev.g ?? 0) + 1;
      const old = new Map((ctx.db.prepare('SELECT item_json, status FROM roadmap_items WHERE user_id=? AND generation=?').all(u.id, prev.g ?? 0) as { item_json: string; status: string }[]).map((x) => [j<RoadmapItemAi>(x.item_json, {} as RoadmapItemAi).title?.toLowerCase(), x.status]));
      const ins = ctx.db.prepare('INSERT INTO roadmap_items(id,user_id,analysis_id,horizon,priority,status,item_json,generation,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
      ctx.db.transaction(() => {
        for (const it of items) ins.run(randomUUID(), u.id, a.id, it.horizon, priorityOf(it), old.get(it.title.toLowerCase()) ?? 'todo', JSON.stringify(it), gen, now(), now());
        ctx.db.prepare('INSERT OR REPLACE INTO roadmap_meta(user_id,summary,updated_at) VALUES (?,?,?)').run(u.id, out.data.summary, now());
      })();
      audit(ctx.db, u.id, 'roadmap_generated', { items: items.length, dropped }, req.ip);
      return { generation: gen, items: items.length, dropped };
    });
    res.status(202).json({ jobId });
  }));

  r.patch('/items/:id', (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const b = parse(z.object({ status: z.enum(['todo', 'doing', 'done']) }), req.body);
    const row = ctx.db.prepare('SELECT status FROM roadmap_items WHERE id=? AND user_id=?').get(id, req.user!.id) as { status: string } | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Roadmap item not found.');
    if (row.status !== b.status) {
      ctx.db.prepare('UPDATE roadmap_items SET status=?, updated_at=? WHERE id=?').run(b.status, now(), id);
      ctx.db.prepare('INSERT INTO roadmap_status_history(item_id,user_id,status,at) VALUES (?,?,?,?)').run(id, req.user!.id, b.status, now());
    }
    res.json({ ok: true, status: b.status });
  });

  r.post('/from-lifestyle', (req, res) => {
    const b = parse(z.object({ assessmentId: z.string().uuid(), index: z.number().int().min(0).max(20) }), req.body);
    const row = ctx.db.prepare('SELECT recommendations_json FROM lifestyle_assessments WHERE id=? AND user_id=?').get(b.assessmentId, req.user!.id) as { recommendations_json: string | null } | undefined;
    const rec = j<{ recommendations: { title: string; why: string; how: string[]; evidenceLevel: RoadmapItemAi['evidenceLevel']; roadmapCategory: RoadmapItemAi['category'] }[] } | null>(row?.recommendations_json, null)?.recommendations[b.index];
    if (!rec) throw new HttpError(404, 'not_found', 'Recommendation not found.');
    const gen = (ctx.db.prepare('SELECT MAX(generation) g FROM roadmap_items WHERE user_id=?').get(req.user!.id) as { g: number | null }).g ?? 1;
    const item: RoadmapItemAi = { title: rec.title, horizon: 'short', category: rec.roadmapCategory, what: rec.title, why: rec.why, how: rec.how, difficulty: 2, costMin: 0, costMax: 20, currency: 'EUR', impact: { score: 5, low: 3, high: 7 }, timeToEffect: '4-8 weeks', evidenceLevel: rec.evidenceLevel, safety: [], hardmaxx: false, requiresSpecialist: false, linkedFeature: null };
    const id = randomUUID();
    // The numbers above only satisfy the item shape and give the list a neutral position. Nobody estimated this item, so it is stored as
    // unrated and the UI and the printable export show "not rated" instead of a cost, effort or impact that would look like an assessment.
    ctx.db.prepare('INSERT INTO roadmap_items(id,user_id,analysis_id,horizon,priority,status,item_json,generation,created_at,updated_at) VALUES (?,?,NULL,?,?,?,?,?,?,?)').run(id, req.user!.id, item.horizon, priorityOf(item), 'todo', JSON.stringify({ ...item, unrated: true }), gen, now(), now());
    res.status(201).json({ id });
  });

  r.get('/export.html', (req, res) => {
    const l = list(req.user!.id);
    const items = visible(l.items, req.user!.supportive);
    const H = { immediate: 'Immediate', short: 'Short-term', long: 'Long-term' } as const;
    const body = (['immediate', 'short', 'long'] as const).map((h) => `<h2>${H[h]}</h2>${items.filter((i) => i.horizon === h).map((i) => `<article><h3>${esc(i.title)} <small>[${esc(i.status)}]</small></h3><p><b>What:</b> ${esc(i.what)}</p><p><b>Why:</b> ${esc(i.why)}</p><ol>${i.how.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><p class="m">${i.unrated ? `Not rated (added from your lifestyle check) · evidence: ${esc(i.evidenceLevel)}` : `Difficulty ${i.difficulty}/5 · ${i.costMin}-${i.costMax} ${esc(i.currency)} · impact ${i.impact.score}/10 (${i.impact.low}-${i.impact.high}) · evidence: ${esc(i.evidenceLevel)} · ${esc(i.timeToEffect)}`}</p>${i.safety.length ? `<p class="s">Safety: ${i.safety.map(esc).join(' ')}</p>` : ''}</article>`).join('')}`).join('');
    res.type('html').set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'").send(`<!doctype html><html lang="${req.user!.locale}"><meta charset="utf-8"><title>Roadmap</title><style>body{font:15px/1.5 Georgia,serif;max-width:720px;margin:2rem auto;padding:0 1rem;color:#111}h1{font-size:28px}h2{border-bottom:1px solid #999;margin-top:2rem}article{break-inside:avoid;margin:1rem 0}small{color:#666}.m{color:#555;font-size:13px}.s{color:#7a3b2e;font-size:13px}</style><h1>Personal roadmap</h1><p>Photo-based estimates, not a judgement of worth. Medical options require a licensed specialist.</p>${body}</html>`);
  });

  return r;
}
