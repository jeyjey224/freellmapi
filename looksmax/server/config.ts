import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type AiProviderName = 'openai-compatible' | 'gemini-native' | 'mock';

export interface Config {
  isProd: boolean;
  port: number;
  dataDir: string;
  masterKey: Buffer;
  publicOrigin: string | null;
  secureCookies: boolean;
  ai: {
    provider: AiProviderName;
    baseUrl: string;
    apiKey: string;
    visionModel: string;
    textModel: string;
    imageModel: string;
    imageEditModel: string;
    imageEditMode: 'images-edits' | 'chat-modalities';
    geminiKey: string;
    geminiBase: string;
    geminiImageModel: string;
    geminiTextModel: string;
    mockUrl: string;
    timeoutMs: number;
    dailyBudget: number;
    ratePerMinute: number;
  };
  rate: { authMax: number; authWindowMs: number };
  /** Storage ceilings per account: a safety net against one account filling the disk, far above normal use. */
  limits: { maxPhotosPerUser: number; maxBytesPerUser: number };
}

function num(v: string | undefined, d: number): number {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : d;
}

function loadMasterKey(dataDir: string, isProd: boolean): Buffer {
  const raw = process.env.MASTER_KEY?.trim();
  if (raw) {
    // Accept 64 hex characters or a passphrase (stretched with scrypt; at least 24 characters in production).
    if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
    if (isProd && raw.length < 24) {
      throw new Error('MASTER_KEY is too short for production: use 64 hex characters (`openssl rand -hex 32`) or a passphrase of at least 24 characters. Refusing to start.');
    }
    return scryptSync(raw, 'chiaro-master-key-v1', 32);
  }
  if (isProd) {
    throw new Error('MASTER_KEY is required in production (32-byte hex, e.g. `openssl rand -hex 32`). Refusing to start.');
  }
  // Development convenience only: a random key persisted next to the data directory.
  const keyFile = resolve(dataDir, '.dev-master-key');
  mkdirSync(dataDir, { recursive: true });
  if (!existsSync(keyFile)) {
    writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600 });
    console.warn('[config] MASTER_KEY not set: generated a development key at', keyFile, '(never do this in production)');
  }
  return Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'hex');
}


export function loadConfig(): Config {
  const isProd = process.env.NODE_ENV === 'production';
  const dataDir = resolve(process.env.DATA_DIR ?? 'data');
  const provider = (process.env.AI_PROVIDER ?? 'openai-compatible') as AiProviderName;
  if (!['openai-compatible', 'gemini-native', 'mock'].includes(provider)) {
    throw new Error(`Unknown AI_PROVIDER "${provider}". Use openai-compatible, gemini-native or mock.`);
  }
  return {
    isProd,
    port: num(process.env.PORT, 4000),
    dataDir,
    masterKey: loadMasterKey(dataDir, isProd),
    publicOrigin: process.env.PUBLIC_ORIGIN?.replace(/\/$/, '') || null,
    secureCookies: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd,
    ai: {
      provider,
      baseUrl: (process.env.AI_BASE_URL ?? 'http://localhost:3001/v1').replace(/\/$/, ''),
      apiKey: process.env.AI_API_KEY ?? '',
      visionModel: process.env.AI_VISION_MODEL ?? 'auto',
      textModel: process.env.AI_TEXT_MODEL ?? 'auto',
      imageModel: process.env.AI_IMAGE_MODEL ?? (provider === 'mock' ? 'mock-image' : ''),
      imageEditModel: process.env.AI_IMAGE_EDIT_MODEL ?? (provider === 'mock' ? 'mock-image-edit' : ''),
      imageEditMode: process.env.AI_IMAGE_EDIT_MODE === 'chat-modalities' ? 'chat-modalities' : 'images-edits',
      geminiKey: process.env.GEMINI_API_KEY ?? '',
      geminiBase: (process.env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com').replace(/\/$/, ''),
      geminiImageModel: process.env.GEMINI_IMAGE_MODEL ?? '',
      geminiTextModel: process.env.GEMINI_TEXT_MODEL ?? 'gemini-2.5-flash',
      mockUrl: (process.env.MOCK_AI_URL ?? 'http://localhost:4141/v1').replace(/\/$/, ''),
      timeoutMs: num(process.env.AI_TIMEOUT_MS, 90_000),
      dailyBudget: num(process.env.AI_DAILY_BUDGET, 400),
      ratePerMinute: num(process.env.AI_RATE_PER_MINUTE, 40),
    },
    rate: { authMax: num(process.env.RATE_LIMIT_AUTH_MAX, 10), authWindowMs: num(process.env.RATE_LIMIT_AUTH_WINDOW_MS, 15 * 60_000) },
    limits: { maxPhotosPerUser: num(process.env.MAX_PHOTOS_PER_USER, 1500), maxBytesPerUser: num(process.env.MAX_STORAGE_MB_PER_USER, 2048) * 1024 * 1024 },
  };
}
