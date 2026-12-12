import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authenticate, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import { systemPrompt, userData } from '../ai/prompts.js';
import { redact } from '../ai/safety.js';
import { asyncH, HttpError, j, parse } from '../lib/http.js';
import { markSupportive, screenText } from '../lib/wellbeing.js';
import { CRISIS_RESOURCES, INSTRUMENTS, elevatedRisk, scoreInstrument, type ScoreResult } from '../../shared/instruments.js';
import { LifestyleRecsAi, type LifestyleRecsAi as Recs } from '../../shared/schemas-style.js';
import { requireConsent } from './consent.js';

const Body = z.object({ answers: z.record(z.string(), z.record(z.string(), z.number().min(0).max(1000))), notes: z.string().max(500).optional() });

export function lifestyleRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);

  const view = (row: { id: string; scores_json: string; recommendations_json: string | null; elevated_risk: number; created_at: string }, locale: 'en' | 'de') => ({
    id: row.id, createdAt: row.created_at, scores: j<ScoreResult[]>(row.scores_json, []), recommendations: j<Recs | null>(row.recommendations_json, null), elevated: row.elevated_risk === 1, resources: row.elevated_risk === 1 ? CRISIS_RESOURCES[locale] : null,
  });

  r.get('/latest', (req, res) => {
    const row = ctx.db.prepare('SELECT * FROM lifestyle_assessments WHERE user_id=? ORDER BY created_at DESC LIMIT 1').get(req.user!.id) as Parameters<typeof view>[0] | undefined;
    const u = ctx.db.prepare('SELECT supportive_mode, supportive_reason FROM users WHERE id=?').get(req.user!.id) as { supportive_mode: number; supportive_reason: string | null };
    res.json({ assessment: row ? view(row, req.user!.locale) : null, supportive: u.supportive_mode === 1, supportiveReason: u.supportive_reason, resources: u.supportive_mode === 1 ? CRISIS_RESOURCES[req.user!.locale] : null });
  });

  r.post('/', requireConsent(ctx, 'ai_transfer'), asyncH(async (req, res) => {
    const body = parse(Body, req.body);
    const u = req.user!;
    const scores: ScoreResult[] = [];
    for (const inst of INSTRUMENTS) {
      const a = body.answers[inst.id];
      if (!a) continue;
      const s = scoreInstrument(inst, a);
      if (s) scores.push(s);
    }
    if (!scores.length) throw new HttpError(400, 'incomplete', 'Answer every question of at least one section.');
    const risk = elevatedRisk(scores);
    const distress = screenText(ctx, u, body.notes, req.ip);
    const elevated = risk.elevated || distress.distress;
    if (risk.elevated) markSupportive(ctx, u.id, risk.reasons.join(','), req.ip);
    const supportive = elevated || u.supportive;
    let recs: Recs | null = null;
    let aiNote: string | null = null;
    const ai = ctx.ai.scoped(u.id);
    if (ai.isConfigured('text')) {
      try {
        const summary = scores.map((s) => `${s.id}: ${s.raw}/${s.max} (${s.percent}%, ${s.band})`).join('\n');
        const out = await ai.text({
          system: systemPrompt('You are a supportive, evidence-minded lifestyle coach inside a personal-improvement app. You write practical, specific, non-judgemental recommendations from questionnaire scores. You never diagnose.', u.locale, 'The instruments are screening aids. Do not claim a diagnosis. If elevated risk is flagged, put professional-help guidance in supportNote and keep recommendations gentle (sleep, movement, routine) with no appearance comparison.'),
          prompt: `Questionnaire results (scores are deterministic, already computed):\n${summary}\nElevated wellbeing risk flagged: ${elevated ? 'YES (supportive mode)' : 'no'}\n${body.notes ? userData('user_note', body.notes) : ''}\nWrite 4-6 personalised recommendations across the weakest dimensions. Each must say why (linked to the scores) and how (concrete steps), with an evidence level, and a roadmapCategory (routine, fitness, lifestyle, posture, skincare).`,
          schema: LifestyleRecsAi, schemaName: 'lifestyle_recs', locale: u.locale, samples: 1,
        });
        recs = redact(out.data).value;
      } catch (e) {
        aiNote = (e as Error).message;
      }
    } else aiNote = 'AI text model not configured: scores are shown, recommendations need AI.';
    const id = randomUUID();
    ctx.db.prepare('INSERT INTO lifestyle_assessments(id,user_id,answers_json,scores_json,recommendations_json,elevated_risk,created_at) VALUES (?,?,?,?,?,?,?)').run(id, u.id, JSON.stringify(body.answers), JSON.stringify(scores), recs ? JSON.stringify(recs) : null, elevated ? 1 : 0, now());
    for (const s of scores) ctx.db.prepare('INSERT INTO progress_metrics(user_id,kind,value,at,source) VALUES (?,?,?,?,?)').run(u.id, `lifestyle_${s.id}`, s.percent, now(), 'lifestyle');
    audit(ctx.db, u.id, 'lifestyle_assessment', { id, elevated }, req.ip);
    const row = ctx.db.prepare('SELECT * FROM lifestyle_assessments WHERE id=?').get(id) as Parameters<typeof view>[0];
    res.status(201).json({ assessment: view(row, u.locale), supportive, aiNote, resources: supportive ? CRISIS_RESOURCES[u.locale] : null });
  }));

  r.post('/supportive', (req, res) => {
    const b = parse(z.object({ enabled: z.boolean() }), req.body);
    ctx.db.prepare('UPDATE users SET supportive_mode=?, supportive_reason=? WHERE id=?').run(b.enabled ? 1 : 0, b.enabled ? 'user_choice' : null, req.user!.id);
    audit(ctx.db, req.user!.id, b.enabled ? 'supportive_mode_on' : 'supportive_mode_off', { by: 'user' }, req.ip);
    res.json({ supportive: b.enabled });
  });

  return r;
}
