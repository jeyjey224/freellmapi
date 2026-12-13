import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Config } from '../config.js';
import type { CapabilityItem, CapabilityReport } from '../../shared/common.js';
import { AiError, type Provider } from './types.js';

const TTL = 45_000;

/** Live capability probe. Text/vision are real round-trips; image routes use cheap model lookups unless `deep`. */
export class CapabilityService {
  private cache: { at: number; report: CapabilityReport } | null = null;
  private inflight: Promise<CapabilityReport> | null = null;
  constructor(
    private provider: Provider,
    private cfg: Config['ai'],
    private probe: (kind: 'vision' | 'text') => Promise<{ ms: number }>,
    private staticDirs: string[],
  ) {}

  async report(opts: { deep?: boolean; force?: boolean } = {}): Promise<CapabilityReport> {
    if (!opts.force && !opts.deep && this.cache && Date.now() - this.cache.at < TTL) return this.cache.report;
    this.inflight ??= this.build(Boolean(opts.deep)).finally(() => {
      this.inflight = null;
    });
    const r = await this.inflight;
    this.cache = { at: Date.now(), report: r };
    return r;
  }

  private async live(kind: 'vision' | 'text', label: string): Promise<CapabilityItem> {
    const p = this.provider;
    const envVars = p.envHints(kind);
    if (!p.isConfigured(kind)) return { key: kind, state: 'needs_integration', label, detail: `Not configured for ${p.host}.`, envVars };
    try {
      const { ms } = await this.probe(kind);
      return { key: kind, state: 'ok', label, detail: `Answered a live structured-output probe via ${p.name} at ${p.host}.`, envVars: [], latencyMs: ms };
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError('unavailable', String((e as Error).message));
      return { key: kind, state: err.code === 'unsupported' || err.code === 'not_configured' ? 'needs_integration' : 'error', label, detail: `${err.message}${err.detail ? ` (${err.detail.slice(0, 140)})` : ''}`, envVars };
    }
  }

  private async image(kind: 'imageEdit' | 'imageGenerate', label: string, deep: boolean): Promise<CapabilityItem> {
    const p = this.provider;
    const envVars = p.envHints(kind);
    if (!p.isConfigured(kind)) {
      const freellm = p.name === 'openai-compatible' && /:3001$/.test(p.host);
      const extra = kind === 'imageEdit' ? ` ${freellm ? 'The bundled FreeLLMAPI gateway supports vision chat and text-to-image but NOT image editing. ' : ''}Virtual try-on and hairstyle previews on your own photo need an image-edit model.` : '';
      return { key: kind, state: 'needs_integration', label, detail: `No ${kind === 'imageEdit' ? 'image-edit' : 'image-generation'} model configured.${extra}`, envVars };
    }
    const t0 = Date.now();
    try {
      const r = await this.provider.probeImage(kind, AbortSignal.timeout(15_000));
      if (r.ok && deep) {
        if (kind === 'imageGenerate') await this.provider.imageGenerate({ prompt: 'A plain grey square, flat lighting' }, AbortSignal.timeout(this.cfg.timeoutMs));
      }
      return { key: kind, state: r.ok ? 'ok' : 'error', label, detail: r.detail + (deep && kind === 'imageEdit' ? ' Edit round-trips are only verified when a try-on runs.' : ''), envVars: r.ok ? [] : envVars, latencyMs: Date.now() - t0 };
    } catch (e) {
      return { key: kind, state: 'error', label, detail: (e as Error).message, envVars };
    }
  }

  private faceLandmarks(): CapabilityItem {
    const have = (rel: string) => this.staticDirs.some((d) => existsSync(resolve(d, rel)));
    const model = have('models/face_landmarker.task');
    const wasm = have('mediapipe/wasm/vision_wasm_internal.wasm');
    const ok = model && wasm;
    return {
      key: 'faceLandmarks',
      state: ok ? 'ok' : 'needs_integration',
      label: 'Face landmarks (MediaPipe, in your browser)',
      detail: ok ? 'Model and WASM runtime are self-hosted. Landmarks are computed on your device; only derived measurements are uploaded.' : `Missing ${[!model && 'models/face_landmarker.task', !wasm && 'mediapipe/wasm/*'].filter(Boolean).join(', ')}. Run "npm run fetch:models" and "npm run build".`,
      envVars: ok ? [] : ['npm run fetch:models', 'npm run build'],
    };
  }

  private async build(deep: boolean): Promise<CapabilityReport> {
    const [vision, text, imageGenerate, imageEdit] = await Promise.all([
      this.live('vision', 'Vision (photo understanding)'),
      this.live('text', 'Text (structured reasoning)'),
      this.image('imageGenerate', 'Image generation', deep),
      this.image('imageEdit', 'Image editing (try-on, hairstyle preview)', deep),
    ]);
    const notes: string[] = [];
    if (this.provider.mock) notes.push('MOCK AI: every answer on this server is synthetic test output from test/mock-ai. Nothing here is a real assessment.');
    if (imageEdit.state !== 'ok') notes.push('Virtual try-on and hairstyle previews are disabled until an image-edit model is configured. The rest of the app works.');
    return { provider: this.provider.name, providerHost: this.provider.host, mock: this.provider.mock, checkedAt: new Date().toISOString(), items: [vision, text, imageGenerate, imageEdit, this.faceLandmarks()], notes };
  }
}
