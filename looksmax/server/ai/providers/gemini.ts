import type { Config } from '../../config.js';
import { AiError, type ChatRequest, type ImageEditRequest, type ImageResult, type Provider } from '../types.js';
import { aiFetch, raiseForStatus } from './http.js';

interface Part {
  text?: string;
  inline_data?: { mime_type: string; data: string };
}

/** Gemini native REST (`generateContent`) for text, vision and image output ("flash image" models). */
export class GeminiProvider implements Provider {
  readonly name = 'gemini-native' as const;
  readonly mock = false;
  readonly host: string;
  constructor(private cfg: Config['ai']) {
    this.host = new URL(cfg.geminiBase).host;
  }

  private url(model: string): string {
    return `${this.cfg.geminiBase}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  }
  private headers(): Record<string, string> {
    return { 'content-type': 'application/json', 'x-goog-api-key': this.cfg.geminiKey };
  }

  isConfigured(kind: 'vision' | 'text' | 'imageEdit' | 'imageGenerate'): boolean {
    if (!this.cfg.geminiKey) return false;
    return kind === 'imageEdit' || kind === 'imageGenerate' ? Boolean(this.cfg.geminiImageModel) : true;
  }
  envHints(kind: 'imageEdit' | 'imageGenerate' | 'vision' | 'text'): string[] {
    return kind === 'imageEdit' || kind === 'imageGenerate' ? ['GEMINI_API_KEY', 'GEMINI_IMAGE_MODEL (a Gemini "flash image" model id)'] : ['GEMINI_API_KEY', 'GEMINI_TEXT_MODEL'];
  }

  private imgPart(i: { data: Buffer; mime: string }): Part {
    return { inline_data: { mime_type: i.mime, data: i.data.toString('base64') } };
  }

  async chat(req: ChatRequest): Promise<{ text: string; model: string }> {
    if (!this.cfg.geminiKey) throw new AiError('not_configured', 'GEMINI_API_KEY is not set.');
    const model = this.cfg.geminiTextModel;
    const contents = req.messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text } as Part, ...(m.images ?? []).flatMap((i) => [...(i.label ? [{ text: `[${i.label}]` } as Part] : []), this.imgPart(i)])],
    }));
    const body = { systemInstruction: { parts: [{ text: req.system }] }, contents, generationConfig: { temperature: req.temperature, responseMimeType: 'application/json', maxOutputTokens: 8000 } };
    const res = await aiFetch(this.url(model), { method: 'POST', headers: this.headers(), body: JSON.stringify(body), signal: req.signal }, 'generateContent');
    await raiseForStatus(res, 'generateContent');
    const json = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
    const text = (json?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    if (!text) throw new AiError('invalid_output', 'Gemini returned an empty answer (it may have been blocked by a safety filter).');
    return { text, model };
  }

  private async generate(parts: Part[], signal: AbortSignal): Promise<ImageResult> {
    if (!this.cfg.geminiKey || !this.cfg.geminiImageModel) throw new AiError('not_configured', 'GEMINI_API_KEY and GEMINI_IMAGE_MODEL are required for image output.');
    const body = { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } };
    const res = await aiFetch(this.url(this.cfg.geminiImageModel), { method: 'POST', headers: this.headers(), body: JSON.stringify(body), signal }, 'image generateContent');
    await raiseForStatus(res, 'image generateContent');
    const json = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } }[] } }[] } | null;
    for (const p of json?.candidates?.[0]?.content?.parts ?? []) {
      const d = p.inlineData?.data ?? p.inline_data?.data;
      if (d) return { data: Buffer.from(d, 'base64'), mime: p.inlineData?.mimeType ?? p.inline_data?.mime_type ?? 'image/png' };
    }
    throw new AiError('invalid_output', 'Gemini answered without an image (the request may have been declined by its safety policy).');
  }

  async imageEdit(req: ImageEditRequest, signal: AbortSignal): Promise<ImageResult> {
    const parts: Part[] = [{ text: req.prompt }];
    for (const f of [req.base, ...(req.references ?? [])]) {
      if (f.label) parts.push({ text: `[${f.label}]` });
      parts.push(this.imgPart(f));
    }
    if (req.mask) parts.push({ text: '[mask: white = region that may change]' }, this.imgPart(req.mask));
    return this.generate(parts, signal);
  }

  imageGenerate(req: { prompt: string }, signal: AbortSignal): Promise<ImageResult> {
    return this.generate([{ text: req.prompt }], signal);
  }

  async probeImage(_kind: 'imageEdit' | 'imageGenerate', signal: AbortSignal): Promise<{ ok: boolean; detail: string }> {
    const model = this.cfg.geminiImageModel;
    if (!this.cfg.geminiKey || !model) return { ok: false, detail: 'GEMINI_API_KEY / GEMINI_IMAGE_MODEL missing.' };
    const res = await aiFetch(`${this.cfg.geminiBase}/v1beta/models/${encodeURIComponent(model)}`, { headers: this.headers(), signal }, 'model lookup');
    if (res.status === 400 || res.status === 401 || res.status === 403) return { ok: false, detail: 'Gemini rejected the API key.' };
    if (res.status === 404) return { ok: false, detail: `Gemini does not know the model "${model}".` };
    return { ok: res.ok, detail: res.ok ? `Model "${model}" exists for this key.` : `Unexpected status ${res.status}.` };
  }
}
