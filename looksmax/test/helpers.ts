import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp, type BuiltApp } from '../server/app.js';
import { loadConfig, type Config } from '../server/config.js';
import { createMockServer } from './mock-ai/server.js';
import { state as mockState } from './mock-ai/images.js';

export interface Harness extends BuiltApp {
  base: string;
  mockBase: string;
  close(): Promise<void>;
  dir: string;
}

export async function startHarness(over: Partial<Config['ai']> & { provider?: Config['ai']['provider'] } = {}, extraEnv: Record<string, string> = {}): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), 'chiaro-test-'));
  const mock: Server = createMockServer();
  await new Promise<void>((r) => mock.listen(0, r));
  const mockBase = `http://localhost:${(mock.address() as AddressInfo).port}`;
  Object.assign(mockState, { tryonDrift: 'none', driftCalls: 0, editCalls: 0, chatCalls: 0, failChatTimes: 0, garbageNext: 0 });
  const saved: Record<string, string | undefined> = {};
  const env = { DATA_DIR: dir, MASTER_KEY: 'test-master-key-test-master-key-1234567890', AI_PROVIDER: 'mock', MOCK_AI_URL: `${mockBase}/v1`, RATE_LIMIT_AUTH_MAX: '50', ...extraEnv };
  for (const [k, v] of Object.entries(env)) { saved[k] = process.env[k]; process.env[k] = v; }
  const cfg = loadConfig();
  Object.assign(cfg.ai, over, { timeoutMs: 20_000 });
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  const built = createApp(cfg);
  const server = await new Promise<Server>((r) => { const s = built.app.listen(0, () => r(s)); });
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  return {
    ...built,
    base,
    mockBase,
    dir,
    async close() {
      await new Promise((r) => server.close(r));
      await new Promise((r) => mock.close(r));
      built.db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Minimal cookie-jar API client for integration tests. */
export class Api {
  cookie = '';
  csrf = '';
  constructor(public base: string) {}
  async req(method: string, path: string, body?: unknown, extra: { form?: FormData; headers?: Record<string, string>; raw?: boolean } = {}): Promise<{ status: number; json: any; res: Response; buf?: Buffer }> {
    const headers: Record<string, string> = { ...(extra.headers ?? {}) };
    if (this.cookie) headers.cookie = this.cookie;
    if (this.csrf) headers['x-csrf-token'] = this.csrf;
    let payload: string | FormData | undefined;
    if (extra.form) payload = extra.form;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(this.base + path, { method, headers, body: payload });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) { const kv = c.split(';')[0]!; if (kv.startsWith('chiaro_session=')) this.cookie = kv.endsWith('=') ? '' : kv; }
    if (extra.raw) return { status: res.status, json: null, res, buf: Buffer.from(await res.arrayBuffer()) };
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    if (json?.csrfToken) this.csrf = json.csrfToken;
    return { status: res.status, json, res };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b?: unknown) => this.req('POST', p, b ?? {});
  put = (p: string, b?: unknown) => this.req('PUT', p, b ?? {});
  patch = (p: string, b?: unknown) => this.req('PATCH', p, b ?? {});
  del = (p: string) => this.req('DELETE', p);

  async register(email = `u${Math.random().toString(36).slice(2, 8)}@example.com`, password = 'correct horse battery', locale: 'en' | 'de' = 'en') {
    const r = await this.post('/api/auth/register', { email, password, adult: true, locale });
    if (r.status !== 201) throw new Error(`register failed ${r.status} ${JSON.stringify(r.json)}`);
    return { email, password };
  }
  async consentAll() {
    return this.put('/api/consent', { biometric: true, ai_transfer: true, progress_retention: true });
  }
  async upload(file: Buffer, fields: Record<string, string>, name = 'photo.jpg', mime = 'image/jpeg') {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    form.set('file', new Blob([new Uint8Array(file)], { type: mime }), name);
    return this.req('POST', '/api/photos', undefined, { form });
  }
  async waitJob(id: string, timeoutMs = 60_000): Promise<any> {
    const t0 = Date.now();
    for (;;) {
      const r = await this.get(`/api/jobs/${id}`);
      if (r.json.status !== 'running') return r.json;
      if (Date.now() - t0 > timeoutMs) throw new Error('job timeout');
      await new Promise((r2) => setTimeout(r2, 150));
    }
  }
}
