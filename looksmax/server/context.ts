import type { Config } from './config.js';
import type { Db } from './db.js';
import type { AiCore } from './ai/gateway.js';
import type { BlobStore } from './photos/store.js';
import type { PhotoService } from './photos/service.js';
import type { JobRunner } from './jobs.js';
import type { RateLimiter } from './lib/ratelimit.js';

export interface Ctx {
  cfg: Config;
  db: Db;
  blobs: BlobStore;
  ai: AiCore;
  photos: PhotoService;
  jobs: JobRunner;
  limiters: { login: RateLimiter; register: RateLimiter; account: RateLimiter };
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string | null;
  locale: 'en' | 'de';
  adultAttestedAt: string | null;
  supportive: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionId?: string;
      csrf?: string;
    }
  }
}
