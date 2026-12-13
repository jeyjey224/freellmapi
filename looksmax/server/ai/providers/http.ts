import { AiError } from '../types.js';

export const isLocalHost = (host: string): boolean => /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host);

export async function aiFetch(url: string, init: RequestInit & { signal: AbortSignal }, what: string): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (init.signal.aborted || (e as Error).name === 'AbortError') throw new AiError('timeout', `The AI provider took too long to answer (${what}).`);
    const host = (() => { try { return new URL(url).host; } catch { return url; } })();
    // Nothing is listening on a local address: the default FreeLLMAPI gateway is simply not running. That is a missing setup, not an outage,
    // and the UI answers it with the guided "AI is not configured" card instead of a bare error.
    if (isLocalHost(host)) {
      throw new AiError('not_configured', `No AI provider is listening at ${host}. Start FreeLLMAPI (or another OpenAI-compatible server) there, or set AI_BASE_URL / AI_API_KEY in .env (see .env.example).`, String((e as Error).message));
    }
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
