import { AiError } from '../types.js';

export async function aiFetch(url: string, init: RequestInit & { signal: AbortSignal }, what: string): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (init.signal.aborted || (e as Error).name === 'AbortError') throw new AiError('timeout', `The AI provider took too long to answer (${what}).`);
    const host = (() => { try { return new URL(url).host; } catch { return url; } })();
    throw new AiError('unavailable', `The AI provider at ${host} is not reachable.`, String((e as Error).message));
  }
}

export async function raiseForStatus(res: Response, what: string): Promise<void> {
  if (res.ok) return;
  const body = (await res.text().catch(() => '')).slice(0, 400);
  if (res.status === 401 || res.status === 403) throw new AiError('auth', `The AI provider rejected the API key (${what}).`, body);
  if (res.status === 429) throw new AiError('rate_limited', 'The AI provider is rate limiting requests. Try again shortly.', body);
  if (res.status === 404 || res.status === 501) throw new AiError('unsupported', `The AI provider does not support this operation (${what}).`, body);
  if (res.status >= 500) throw new AiError('unavailable', `The AI provider failed (${res.status}) during ${what}.`, body);
  throw new AiError('bad_request', `The AI provider rejected the request (${res.status}) during ${what}.`, body);
}

export const dataUrl = (b: Buffer, mime: string): string => `data:${mime};base64,${b.toString('base64')}`;

export function parseDataUrl(u: string): { data: Buffer; mime: string } | null {
  const m = /^data:([^;,]+);base64,(.+)$/s.exec(u);
  return m ? { mime: m[1]!, data: Buffer.from(m[2]!, 'base64') } : null;
}
