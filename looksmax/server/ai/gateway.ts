import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { now } from '../db.js';
import { RateLimiter } from '../lib/ratelimit.js';
import type { CapabilityReport, Locale } from '../../shared/common.js';
import { hashImages, runStructured } from './structured.js';
import { AiError, type AiGateway, type ImageEditRequest, type ImageResult, type Provider, type Structured, type TextRequest, type VisionRequest } from './types.js';
import { CapabilityService } from './capability.js';
import { GeminiProvider } from './providers/gemini.js';
import { OpenAiCompatibleProvider } from './providers/openai.js';

export function createProvider(cfg: Config['ai']): Provider {
  if (cfg.provider === 'gemini-native') return new GeminiProvider(cfg);
  return new OpenAiCompatibleProvider(cfg, { mock: cfg.provider === 'mock' });
}

const CACHE_TTL_MS = 7 * 24 * 3600_000;

/** One shared core; use `.scoped(userId)` to get the per-user gateway that enforces rate limits and daily budgets. */
export class AiCore {
  readonly provider: Provider;
  readonly capability: CapabilityService;
  private limiter: RateLimiter;
  constructor(
    readonly cfg: Config['ai'],
    private db: Db,
    staticDirs: string[],
    provider?: Provider,
  ) {
    this.provider = provider ?? createProvider(cfg);
    this.limiter = new RateLimiter(cfg.ratePerMinute, 60_000);
    this.capability = new CapabilityService(this.provider, cfg, (kind) => this.runProbe(kind), staticDirs);
  }

  get info() {
    return { provider: this.provider.name, host: this.provider.host, mock: this.provider.mock };
  }

  private async runProbe(kind: 'vision' | 'text'): Promise<{ ms: number }> {
    const sharp = (await import('sharp')).default;
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 30, b: 30 } } }).png().toBuffer();
    const schema = z.object({ ok: z.boolean(), colour: z.string().optional() });
    const t0 = Date.now();
    const ctl = AbortSignal.timeout(25_000);
    const args = { system: 'You answer with a tiny JSON object.', prompt: kind === 'vision' ? 'Look at the image. Return {"ok":true,"colour":"<the dominant colour name>"}.' : 'Return {"ok":true}.', images: kind === 'vision' ? [{ data: png, mime: 'image/png' }] : [], schema, schemaName: `probe_${kind}`, temperature: 0, kind, signal: ctl };
    await runStructured(this.provider, args);
    return { ms: Date.now() - t0 };
  }

  private spend(userId: string): void {
    const wait = this.limiter.take(userId);
    if (wait) throw new AiError('rate_limited', `You are sending AI requests too quickly. Try again in ${wait}s.`);
    const day = now().slice(0, 10);
    this.db.prepare('INSERT INTO ai_usage(user_id, day, calls) VALUES (?, ?, 0) ON CONFLICT(user_id, day) DO NOTHING').run(userId, day);
    const r = this.db.prepare('UPDATE ai_usage SET calls = calls + 1 WHERE user_id = ? AND day = ? AND calls < ?').run(userId, day, this.cfg.dailyBudget);
    if (r.changes === 0) throw new AiError('budget_exceeded', 'Your daily AI budget is used up. It resets at midnight UTC.');
  }

  usage(userId: string): { used: number; budget: number } {
    const row = this.db.prepare('SELECT calls FROM ai_usage WHERE user_id = ? AND day = ?').get(userId, now().slice(0, 10)) as { calls: number } | undefined;
    return { used: row?.calls ?? 0, budget: this.cfg.dailyBudget };
  }

  scoped(userId: string): AiGateway {
    return new ScopedGateway(this, userId);
  }

  // --- internals used by ScopedGateway ---
  cacheGet<T>(key: string, userId: string): T | undefined {
    const row = this.db.prepare('SELECT value_json, created_at FROM ai_cache WHERE cache_key = ? AND user_id = ?').get(key, userId) as { value_json: string; created_at: string } | undefined;
    if (!row || Date.now() - Date.parse(row.created_at) > CACHE_TTL_MS) return undefined;
    return JSON.parse(row.value_json) as T;
  }
  cachePut(key: string, userId: string, value: unknown): void {
    this.db.prepare('INSERT OR REPLACE INTO ai_cache(cache_key, user_id, value_json, created_at) VALUES (?, ?, ?, ?)').run(key, userId, JSON.stringify(value), now());
  }
  assertConfigured(kind: 'vision' | 'text' | 'imageEdit' | 'imageGenerate'): void {
    if (this.provider.isConfigured(kind)) return;
    const hints = this.provider.envHints(kind).join('; ');
    const what = { vision: 'Image analysis', text: 'AI text', imageEdit: 'Image editing', imageGenerate: 'Image generation' }[kind];
    throw new AiError('not_configured', `${what} is not configured. Set: ${hints}.`);
  }
  spendFor(userId: string): void {
    this.spend(userId);
  }
}

class ScopedGateway implements AiGateway {
  constructor(
    private core: AiCore,
    private userId: string,
  ) {}
  get info() {
    return this.core.info;
  }
  isConfigured(kind: 'vision' | 'text' | 'imageEdit' | 'imageGenerate'): boolean {
    return this.core.provider.isConfigured(kind);
  }
  capabilities(opts?: { deep?: boolean; force?: boolean }): Promise<CapabilityReport> {
    return this.core.capability.report(opts);
  }

  private async structured<T>(kind: 'vision' | 'text', req: VisionRequest<T> | (TextRequest<T> & { images?: undefined })): Promise<Structured<T>> {
    this.core.assertConfigured(kind);
    const images = 'images' in req && req.images ? req.images : [];
    const n = Math.max(1, Math.min(5, req.samples ?? 1));
    const imgHashes = hashImages(images);
    const run = async (i: number): Promise<{ data: T; cached: boolean; repaired: boolean; model: string }> => {
      const temperature = req.temperature ?? (n > 1 ? 0.4 : 0.2);
      const sampleNote = n > 1 ? `\n\n[Independent assessment pass ${i + 1} of ${n}. Judge from scratch; do not try to agree with other passes.]` : '';
      const key = createHash('sha256').update(JSON.stringify([this.userId, this.core.provider.name, this.core.provider.host, req.schemaName, req.system, req.prompt, imgHashes, req.locale, i, n, temperature])).digest('hex');
      if (!req.noCache) {
        const hit = this.core.cacheGet<unknown>(key, this.userId);
        if (hit !== undefined) {
          const r = req.schema.safeParse(hit);
          if (r.success) return { data: r.data, cached: true, repaired: false, model: 'cache' };
        }
      }
      this.core.spendFor(this.userId);
      const res = await runStructured(this.core.provider, { system: req.system, prompt: req.prompt + sampleNote, images, schema: req.schema, schemaName: req.schemaName, temperature, kind, signal: AbortSignal.timeout(this.core.cfg.timeoutMs) });
      if (!req.noCache) this.core.cachePut(key, this.userId, res.data);
      return { data: res.data, cached: false, repaired: res.repaired, model: res.model };
    };
    const results: Awaited<ReturnType<typeof run>>[] = [];
    // modest concurrency: two at a time keeps free-tier gateways happy
    for (let i = 0; i < n; i += 2) {
      const batch = await Promise.all([run(i), ...(i + 1 < n ? [run(i + 1)] : [])]);
      results.push(...batch);
    }
    const samples = results.map((r) => r.data);
    const data = req.aggregate && samples.length > 1 ? req.aggregate(samples) : samples[0]!;
    const meta = results.find((r) => r.model !== 'cache') ?? results[0]!;
    return { data, samples, model: meta.model, provider: this.core.provider.name, cached: results.every((r) => r.cached), repaired: results.some((r) => r.repaired) };
  }

  vision<T>(req: VisionRequest<T>): Promise<Structured<T>> {
    return this.structured('vision', req);
  }
  text<T>(req: TextRequest<T>): Promise<Structured<T>> {
    return this.structured('text', req);
  }

  async imageEdit(req: ImageEditRequest): Promise<ImageResult> {
    this.core.assertConfigured('imageEdit');
    this.core.spendFor(this.userId);
    return this.core.provider.imageEdit(req, AbortSignal.timeout(this.core.cfg.timeoutMs * 2));
  }
  async imageGenerate(req: { prompt: string }): Promise<ImageResult> {
    this.core.assertConfigured('imageGenerate');
    this.core.spendFor(this.userId);
    return this.core.provider.imageGenerate(req, AbortSignal.timeout(this.core.cfg.timeoutMs * 2));
  }
}

export type { Locale };
