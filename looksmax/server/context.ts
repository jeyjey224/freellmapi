import type { Config } from './config.js';
import type { Db } from './db.js';
import type { AiCore } from './ai/gateway.js';
import type { BlobStore } from './photos/store.js';
import type { PhotoService } from './photos/service.js';
import type { JobRunner } from './jobs.js';
import type { RateLimiter } from './lib/ratelimit.js';

/** One limiter per kind of abuse, each with its own budget (see app.ts). */
export interface Limiters {
  login: RateLimiter;
  /** Per-account ceiling across all IPs, deliberately higher than the per-IP budget so one attacker cannot lock an account out. */
  loginEmail: RateLimiter;
  register: RateLimiter;
  /** Password re-entry for sensitive actions (password change, account deletion): strict, a stolen session must not be able to guess the password. */
  reauth: RateLimiter;
  /** Full data export zips every photo, so it gets a small budget. */
  export: RateLimiter;
  /** Real provider probes behind /api/status?deep=1 cost money. */
  status: RateLimiter;
  /** Everything else that is merely chatty (uploads). */
  account: RateLimiter;
}

export interface Ctx {
  cfg: Config;
  db: Db;
  blobs: BlobStore;
  ai: AiCore;
  photos: PhotoService;
  jobs: JobRunner;
  limiters: Limiters;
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
