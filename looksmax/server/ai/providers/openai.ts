import type { Config } from '../../config.js';
import { AiError, type ChatRequest, type ImageEditRequest, type ImageResult, type Provider } from '../types.js';
import { aiFetch, dataUrl, parseDataUrl, raiseForStatus } from './http.js';

type FormatMode = 'json_schema' | 'json_object' | 'none';

/** OpenAI-compatible adapter: FreeLLMAPI, OpenAI, OpenRouter, Together, LM Studio, ... */
export class OpenAiCompatibleProvider implements Provider {
  readonly name: 'openai-compatible' | 'mock';
  readonly host: string;
  readonly mock: boolean;
  private mode: FormatMode = 'json_schema';
  private base: string;
  constructor(
    private cfg: Config['ai'],
    opts: { mock?: boolean } = {},
  ) {
    this.mock = Boolean(opts.mock);
    this.name = this.mock ? 'mock' : 'openai-compatible';
    this.base = this.mock ? cfg.mockUrl : cfg.baseUrl;
    this.host = new URL(this.base).host;
  }

  private headers(json = true): Record<string, string> {
    const h: Record<string, string> = {};
    if (json) h['content-type'] = 'application/json';
    if (this.cfg.apiKey) h.authorization = `Bearer ${this.cfg.apiKey}`;
    return h;
  }

  private remoteWithoutKey(): boolean {
    if (this.mock || this.cfg.apiKey) return false;
    return !/^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(this.host);
  }

  isConfigured(kind: 'vision' | 'text' | 'imageEdit' | 'imageGenerate'): boolean {
    if (this.remoteWithoutKey()) return false;
    if (kind === 'imageEdit') return Boolean(this.cfg.imageEditModel);
    if (kind === 'imageGenerate') return Boolean(this.cfg.imageModel);
    return true;
  }

  envHints(kind: 'imageEdit' | 'imageGenerate' | 'vision' | 'text'): string[] {
    if (kind === 'imageEdit') return ['AI_IMAGE_EDIT_MODEL (+ AI_BASE_URL/AI_API_KEY for an endpoint with /images/edits, e.g. OpenAI gpt-image-1)', 'or AI_IMAGE_EDIT_MODE=chat-modalities with an OpenRouter image model', 'or AI_PROVIDER=gemini-native + GEMINI_API_KEY + GEMINI_IMAGE_MODEL'];
    if (kind === 'imageGenerate') return ['AI_IMAGE_MODEL'];
    return ['AI_BASE_URL', 'AI_API_KEY', kind === 'vision' ? 'AI_VISION_MODEL' : 'AI_TEXT_MODEL'];
  }

  async chat(req: ChatRequest): Promise<{ text: string; model: string }> {
    if (this.remoteWithoutKey()) throw new AiError('not_configured', 'AI_API_KEY is not set for the configured AI endpoint.');
    const model = req.kind === 'vision' ? this.cfg.visionModel : this.cfg.textModel;
    const messages: unknown[] = [{ role: 'system', content: req.system }];
    for (const m of req.messages) {
      if (m.role === 'assistant') {
        messages.push({ role: 'assistant', content: m.text });
        continue;
      }
      const parts: unknown[] = [{ type: 'text', text: m.text }];
      for (const img of m.images ?? []) {
        if (img.label) parts.push({ type: 'text', text: `[${img.label}]` });
        parts.push({ type: 'image_url', image_url: { url: dataUrl(img.data, img.mime), detail: 'high' } });
      }
      messages.push({ role: 'user', content: parts.length === 1 ? m.text : parts });
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const body: Record<string, unknown> = { model, messages, temperature: req.temperature, stream: false, max_tokens: 6000 };
      if (this.mode === 'json_schema') body.response_format = { type: 'json_schema', json_schema: { name: req.schemaName, schema: req.jsonSchema, strict: false } };
      else if (this.mode === 'json_object') body.response_format = { type: 'json_object' };
      const res = await aiFetch(`${this.base}/chat/completions`, { method: 'POST', headers: this.headers(), body: JSON.stringify(body), signal: req.signal }, 'chat');
      if (!res.ok && this.mode !== 'none' && [400, 404, 415, 422].includes(res.status)) {
        const txt = (await res.clone().text().catch(() => '')).toLowerCase();
        if (/response_format|json_schema|json_object|schema|unsupported/.test(txt)) {
          this.mode = this.mode === 'json_schema' ? 'json_object' : 'none';
          continue;
        }
      }
      await raiseForStatus(res, 'chat');
      const json = (await res.json().catch(() => null)) as { choices?: { message?: { content?: unknown } }[]; model?: string } | null;
      const content = json?.choices?.[0]?.message?.content;
      const text = typeof content === 'string' ? content : Array.isArray(content) ? content.map((p: { text?: string }) => p.text ?? '').join('') : '';
      if (!text) throw new AiError('invalid_output', 'The AI returned an empty answer.');
      return { text, model: json?.model ?? model };
    }
    throw new AiError('unsupported', 'The AI endpoint rejected every structured-output mode.');
  }

  async imageEdit(req: ImageEditRequest, signal: AbortSignal): Promise<ImageResult> {
    if (!this.cfg.imageEditModel) throw new AiError('not_configured', 'Image editing is not configured.');
    if (this.cfg.imageEditMode === 'chat-modalities') return this.chatImage(req, signal);
    const form = new FormData();
    form.set('model', this.cfg.imageEditModel);
    form.set('prompt', req.prompt);
    form.set('n', '1');
    form.set('size', 'auto');
    const files = [req.base, ...(req.references ?? [])];
    // gpt-image-* accepts several input images as repeated image[] parts.
    for (const [i, f] of files.entries()) form.append('image[]', new Blob([new Uint8Array(f.data)], { type: f.mime }), `input-${i}.${f.mime.includes('png') ? 'png' : f.mime.includes('webp') ? 'webp' : 'jpg'}`);
    if (req.mask) form.set('mask', new Blob([new Uint8Array(req.mask.data)], { type: req.mask.mime }), 'mask.png');
    const res = await aiFetch(`${this.base}/images/edits`, { method: 'POST', headers: this.headers(false), body: form, signal }, 'image edit');
    await raiseForStatus(res, 'image edit');
    return this.readImages(await res.json(), signal);
  }

  async imageGenerate(req: { prompt: string }, signal: AbortSignal): Promise<ImageResult> {
    if (!this.cfg.imageModel) throw new AiError('not_configured', 'Image generation is not configured.');
    const res = await aiFetch(`${this.base}/images/generations`, { method: 'POST', headers: this.headers(), body: JSON.stringify({ model: this.cfg.imageModel, prompt: req.prompt, n: 1, size: '1024x1024' }), signal }, 'image generation');
    await raiseForStatus(res, 'image generation');
    return this.readImages(await res.json(), signal);
  }

  private async readImages(json: unknown, signal: AbortSignal): Promise<ImageResult> {
    const item = (json as { data?: { b64_json?: string; url?: string }[] })?.data?.[0];
    if (item?.b64_json) return { data: Buffer.from(item.b64_json, 'base64'), mime: 'image/png' };
    if (item?.url) {
      const du = parseDataUrl(item.url);
      if (du) return du;
      if (/^https:\/\//.test(item.url)) {
        const r = await aiFetch(item.url, { signal }, 'image download');
        await raiseForStatus(r, 'image download');
        return { data: Buffer.from(await r.arrayBuffer()), mime: r.headers.get('content-type') ?? 'image/png' };
      }
    }
    throw new AiError('invalid_output', 'The AI returned no image.');
  }

  /** OpenRouter-style image output through chat completions (modalities: ["image","text"]). */
  private async chatImage(req: ImageEditRequest, signal: AbortSignal): Promise<ImageResult> {
    const parts: unknown[] = [{ type: 'text', text: req.prompt }];
    for (const f of [req.base, ...(req.references ?? [])]) {
      if (f.label) parts.push({ type: 'text', text: `[${f.label}]` });
      parts.push({ type: 'image_url', image_url: { url: dataUrl(f.data, f.mime) } });
    }
    const body = { model: this.cfg.imageEditModel, modalities: ['image', 'text'], messages: [{ role: 'user', content: parts }] };
    const res = await aiFetch(`${this.base}/chat/completions`, { method: 'POST', headers: this.headers(), body: JSON.stringify(body), signal }, 'image edit');
    await raiseForStatus(res, 'image edit');
    const json = (await res.json()) as { choices?: { message?: { images?: { image_url?: { url?: string } }[]; content?: unknown } }[] };
    const url = json.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    const du = url ? parseDataUrl(url) : null;
    if (!du) throw new AiError('invalid_output', 'The AI answered without an image.');
    return du;
  }

  async probeImage(kind: 'imageEdit' | 'imageGenerate', signal: AbortSignal): Promise<{ ok: boolean; detail: string }> {
    const model = kind === 'imageEdit' ? this.cfg.imageEditModel : this.cfg.imageModel;
    if (!model) return { ok: false, detail: 'No model configured.' };
    const res = await aiFetch(`${this.base}/models`, { headers: this.headers(false), signal }, 'model list');
    if (res.status === 401 || res.status === 403) return { ok: false, detail: 'The provider rejected the API key.' };
    if (!res.ok) return { ok: true, detail: `Model "${model}" configured; the provider does not list models, so it was not verified live.` };
    const json = (await res.json().catch(() => null)) as { data?: { id?: string }[] } | null;
    const ids = (json?.data ?? []).map((m) => m.id);
    if (ids.length && !ids.includes(model) && !ids.includes('auto')) return { ok: false, detail: `Model "${model}" is not listed by the provider.` };
    return { ok: true, detail: `Model "${model}" is available at ${this.host}.` };
  }
}
