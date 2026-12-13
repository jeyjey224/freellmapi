import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { fixtureFor } from './fixtures.js';
import { mockEdit, mockGenerate, state } from './images.js';
import { synth } from './synth.js';

/**
 * TEST-ONLY mock AI server. Speaks the OpenAI-compatible REST shapes (chat/completions with image_url parts,
 * images/generations, images/edits multipart, OpenRouter-style image modalities) and the Gemini generateContent
 * shape. Every answer is synthetic. Enabled in the app only with AI_PROVIDER=mock.
 */

function readBody(req: IncomingMessage, limit = 60 * 1024 * 1024): Promise<Buffer> {
  return new Promise((res, rej) => {
    const chunks: Buffer[] = [];
    let n = 0;
    req.on('data', (c: Buffer) => {
      n += c.length;
      if (n > limit) { rej(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => res(Buffer.concat(chunks)));
    req.on('error', rej);
  });
}

interface Part { name: string; filename?: string; data: Buffer }
function parseMultipart(body: Buffer, contentType: string): Part[] {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType);
  const boundary = Buffer.from(`--${m?.[1] ?? m?.[2] ?? ''}`);
  const parts: Part[] = [];
  let pos = body.indexOf(boundary);
  while (pos >= 0) {
    const next = body.indexOf(boundary, pos + boundary.length);
    if (next < 0) break;
    const seg = body.subarray(pos + boundary.length + 2, next - 2);
    const hdrEnd = seg.indexOf('\r\n\r\n');
    if (hdrEnd > 0) {
      const hdr = seg.subarray(0, hdrEnd).toString();
      const name = /name="([^"]*)"/.exec(hdr)?.[1] ?? '';
      const filename = /filename="([^"]*)"/.exec(hdr)?.[1];
      parts.push({ name, ...(filename ? { filename } : {}), data: seg.subarray(hdrEnd + 4) });
    }
    pos = next;
  }
  return parts;
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

function dataUrl(u: string): { data: Buffer; mime: string } | null {
  const m = /^data:([^;,]+);base64,(.+)$/s.exec(u);
  return m ? { mime: m[1]!, data: Buffer.from(m[2]!, 'base64') } : null;
}

async function answerStructured(system: string, prompt: string, images: { data: Buffer; mime: string }[], schemaNameIn: string | undefined, schema: Record<string, unknown> | undefined): Promise<unknown> {
  const schemaName = schemaNameIn ?? /Schema name: (\w+)/.exec(prompt)?.[1] ?? 'unknown';
  const de = /German \(Deutsch\)/.test(system);
  const fx = await fixtureFor({ schemaName, system, prompt, images, de });
  if (fx !== undefined) return fx;
  if (schemaName.startsWith('probe')) return { ok: true, colour: 'red' };
  return synth((schema ?? {}) as Parameters<typeof synth>[0]);
}

export function createMockServer(): Server {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      const p = url.pathname;
      if (p === '/health') return json(res, 200, { ok: true, mock: true });
      if (p === '/__mock/config' && req.method === 'POST') {
        Object.assign(state, JSON.parse((await readBody(req)).toString() || '{}'));
        return json(res, 200, state);
      }
      if (p === '/__mock/state') return json(res, 200, state);
      if (p === '/v1/models' || /^\/v1beta\/models\/[^:]+$/.test(p)) return json(res, 200, { object: 'list', name: p, data: [{ id: 'auto' }, { id: 'mock-vision' }, { id: 'mock-image' }, { id: 'mock-edit' }] });

      if (p === '/v1/chat/completions' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString()) as { messages: { role: string; content: unknown }[]; response_format?: { json_schema?: { name?: string; schema?: Record<string, unknown> } }; modalities?: string[] };
        state.chatCalls++;
        if (state.failChatTimes > 0) { state.failChatTimes--; return json(res, 503, { error: { message: 'mock: injected failure' } }); }
        const system = String(body.messages.find((m) => m.role === 'system')?.content ?? '');
        const users = body.messages.filter((m) => m.role === 'user');
        const parts = users.flatMap((m) => (Array.isArray(m.content) ? (m.content as { type: string; text?: string; image_url?: { url: string } }[]) : [{ type: 'text', text: String(m.content) }]));
        const text = parts.filter((x) => x.type === 'text').map((x) => x.text).join('\n');
        const images = parts.filter((x) => x.type === 'image_url').map((x) => dataUrl(x.image_url?.url ?? '')).filter((x): x is { data: Buffer; mime: string } => Boolean(x));
        if (body.modalities?.includes('image')) {
          const out = await mockEdit(images[0]?.data ?? (await mockGenerate('edit')), images.slice(1).map((i) => i.data), text);
          return json(res, 200, { model: 'mock-edit', choices: [{ message: { role: 'assistant', content: 'ok', images: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${out.toString('base64')}` } }] } }] });
        }
        const hasAssistant = body.messages.some((m) => m.role === 'assistant');
        if (state.garbageNext > 0 && !hasAssistant) { state.garbageNext--; return json(res, 200, { model: 'mock-vision', choices: [{ message: { role: 'assistant', content: 'Sure! Here is my analysis: {not json' } }] }); }
        const obj = await answerStructured(system, text, images, body.response_format?.json_schema?.name, body.response_format?.json_schema?.schema);
        return json(res, 200, { model: 'mock-vision', choices: [{ message: { role: 'assistant', content: JSON.stringify(obj) } }] });
      }

      if (p === '/v1/images/generations' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString()) as { prompt?: string };
        return json(res, 200, { data: [{ b64_json: (await mockGenerate(body.prompt ?? 'image')).toString('base64') }] });
      }

      if (p === '/v1/images/edits' && req.method === 'POST') {
        const parts = parseMultipart(await readBody(req), String(req.headers['content-type'] ?? ''));
        const prompt = parts.find((x) => x.name === 'prompt')?.data.toString() ?? '';
        const imgs = parts.filter((x) => x.name === 'image' || x.name === 'image[]').map((x) => x.data);
        if (!imgs[0]) return json(res, 400, { error: { message: 'image required' } });
        const out = await mockEdit(imgs[0], imgs.slice(1), prompt);
        return json(res, 200, { data: [{ b64_json: out.toString('base64') }] });
      }

      const g = /^\/v1beta\/models\/([^:]+):generateContent$/.exec(p);
      if (g && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString()) as { systemInstruction?: { parts: { text: string }[] }; contents: { parts: { text?: string; inline_data?: { mime_type: string; data: string } }[] }[]; generationConfig?: { responseModalities?: string[] } };
        const system = body.systemInstruction?.parts.map((x) => x.text).join('\n') ?? '';
        const parts = body.contents.flatMap((c) => c.parts);
        const text = parts.map((x) => x.text ?? '').join('\n');
        const images = parts.filter((x) => x.inline_data).map((x) => ({ data: Buffer.from(x.inline_data!.data, 'base64'), mime: x.inline_data!.mime_type }));
        if (body.generationConfig?.responseModalities?.includes('IMAGE')) {
          const out = images[0] ? await mockEdit(images[0].data, images.slice(1).map((i) => i.data), text) : await mockGenerate(text);
          return json(res, 200, { candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { mimeType: 'image/png', data: out.toString('base64') } }] } }] });
        }
        const obj = await answerStructured(system, text, images, undefined, undefined);
        return json(res, 200, { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
      }

      json(res, 404, { error: { message: `mock: no route ${req.method} ${p}` } });
    } catch (e) {
      json(res, 500, { error: { message: String((e as Error).message) } });
    }
  });
}
