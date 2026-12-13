import express, { type Express } from 'express';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { AiCore } from './ai/gateway.js';
import type { Provider } from './ai/types.js';
import { csrfGuard, authenticate } from './auth/sessions.js';
import type { Config } from './config.js';
import type { Ctx } from './context.js';
import { migrate, openDb, type Db } from './db.js';
import { JobRunner } from './jobs.js';
import { errorMiddleware, HttpError } from './lib/http.js';
import { RateLimiter } from './lib/ratelimit.js';
import { PhotoService } from './photos/service.js';
import { BlobStore } from './photos/store.js';
import { accountRoutes } from './routes/account.js';
import { authRoutes } from './routes/auth.js';
import { consentRoutes } from './routes/consent.js';
import { jobRoutes } from './routes/jobs.js';
import { photoRoutes } from './routes/photos.js';
import { statusRoutes } from './routes/status.js';
import { featureRoutes } from './routes/index.js';

export interface BuiltApp {
  app: Express;
  ctx: Ctx;
  db: Db;
}

export function createApp(cfg: Config, opts: { db?: Db; provider?: Provider } = {}): BuiltApp {
  const db = opts.db ?? openDb(resolve(cfg.dataDir, 'chiaro.sqlite'));
  migrate(db);
  const clientDir = resolve(import.meta.dirname, cfg.isProd || existsSync(resolve(import.meta.dirname, '../../dist/client')) ? '../../dist/client' : '../dist/client');
  const candidates = [resolve(import.meta.dirname, '../dist/client'), resolve(import.meta.dirname, '../../dist/client'), resolve(import.meta.dirname, '../client/public'), resolve(import.meta.dirname, '../../client/public')];
  const blobs = new BlobStore(cfg.dataDir, cfg.masterKey, db);
  const ai = new AiCore(cfg.ai, db, candidates, opts.provider);
  const ctx: Ctx = {
    cfg,
    db,
    blobs,
    ai,
    photos: new PhotoService(db, blobs, cfg.limits),
    jobs: new JobRunner(db),
    limiters: {
      login: new RateLimiter(cfg.rate.authMax, cfg.rate.authWindowMs),
      loginEmail: new RateLimiter(cfg.rate.authMax * 5, cfg.rate.authWindowMs),
      register: new RateLimiter(cfg.rate.authMax, cfg.rate.authWindowMs),
      reauth: new RateLimiter(cfg.rate.authMax, cfg.rate.authWindowMs),
      export: new RateLimiter(6, 10 * 60_000),
      status: new RateLimiter(10, 10 * 60_000),
      account: new RateLimiter(120, 60_000),
    },
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', cfg.isProd ? 1 : false);
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'", "'wasm-unsafe-eval'"],
          'style-src': ["'self'", "'unsafe-inline'"],
          'img-src': ["'self'", 'data:', 'blob:'],
          'font-src': ["'self'"],
          'connect-src': ["'self'"],
          'worker-src': ["'self'", 'blob:'],
          'media-src': ["'self'", 'blob:'],
          'manifest-src': ["'self'"],
          'object-src': ["'none'"],
          'base-uri': ["'self'"],
          'form-action': ["'self'"],
          'frame-ancestors': ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'no-referrer' },
      strictTransportSecurity: cfg.isProd ? { maxAge: 15552000, includeSubDomains: true } : false,
    }),
  );
  app.use((_req, res, next) => {
    res.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, name: 'chiaro' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', authenticate(ctx), csrfGuard(ctx));
  app.use('/api/auth', authRoutes(ctx));
  app.use('/api/consent', consentRoutes(ctx));
  app.use('/api/photos', photoRoutes(ctx));
  app.use('/api/status', statusRoutes(ctx));
  app.use('/api/account', accountRoutes(ctx));
  app.use('/api/jobs', jobRoutes(ctx));
  app.use('/api', featureRoutes(ctx));
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'not_found', 'Unknown API route.')));

  const staticDir = [resolve(import.meta.dirname, '../dist/client'), resolve(import.meta.dirname, '../../dist/client')].find((d) => existsSync(resolve(d, 'index.html')));
  void clientDir;
  if (staticDir) {
    app.use(express.static(staticDir, { index: false, maxAge: '1h', setHeaders: (res, p) => { if (p.endsWith('.html') || p.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache'); } }));
    // `root` matters: with an absolute path, a dot-directory anywhere above the app (e.g. a .claude/worktrees checkout) makes send() answer 404.
    // Paths that look like files (a missing asset, /blobs/x.enc, ...) must 404 instead of answering 200 with the HTML shell.
    app.get(/^(?!\/api\/).*/, (req, res, next) => {
      if (/\.[a-z0-9]{1,8}$/i.test(req.path)) return next();
      res.sendFile('index.html', { root: staticDir });
    });
  } else {
    app.get('/', (_req, res) => res.type('text').send('Chiaro API is running. Build the client with `npm run build`, or run `npm run dev` and open the Vite URL.'));
  }
  app.use((_req, res) => { res.status(404).type('text').send('Not found'); });
  app.use(errorMiddleware((m, e) => console.error('[error]', m, e instanceof Error ? e.stack : e)));
  return { app, ctx, db };
}
